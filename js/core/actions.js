/**
 * Capa de lógica de negocio / orquestación.
 * Conecta el estado (store) con la fuente de datos (service). La UI solo llama a estas
 * funciones: no accede directamente a Supabase.
 */
import { getState, setState, subscribe } from './store.js';
import { ANIO_ACTUAL, CONFIG } from '../config.js';
import { EMPTY_FILTERS, savableQuery, normalizeQuery, describeFilters, scopeLabel } from '../services/queryModel.js';
import { exportCSV, exportXLSX } from '../utils/exporters.js';
import { todayISO } from '../utils/format.js';
import { toast } from '../components/toast.js';
import { confirmDialog } from '../components/modal.js';
import * as cola from './pendientesOffline.js';

let service = null;
let tableReq = 0;
let summaryReq = 0;
let countReq = 0;
let segReq = 0;
let lastLocalWrite = 0;
let tTimer, sTimer, rtTimer;

const summaryKey = (q) => JSON.stringify({
  scope: q.scope, archivoAnio: q.archivoAnio, search: q.search, filters: q.filters, columnFilters: q.columnFilters,
});

export const getService = () => service;

export function initActions(svc) {
  service = svc;
  // Reacciona a cambios de consulta: la tabla siempre; KPIs/gráficos solo si cambian los criterios.
  subscribe((s, p) => {
    if (s.query === p.query || JSON.stringify(s.query) === JSON.stringify(p.query)) return;
    clearTimeout(tTimer);
    tTimer = setTimeout(loadTable, 80);
    if (summaryKey(s.query) !== summaryKey(p.query)) {
      clearTimeout(sTimer);
      sTimer = setTimeout(loadSummary, 150);
      if (s.selection.size) setState({ selection: new Map() });
    }
  });
}

/* ------------------------------ Cargas ------------------------------ */

export async function loadTable() {
  const id = ++tableReq;
  const q = getState().query;
  const t0 = performance.now();
  setState((s) => ({ table: { ...s.table, loading: true, error: null } }));
  try {
    const { rows, total } = await service.list(q);
    if (id !== tableReq) return; // respuesta obsoleta: hubo una consulta más reciente
    const maxPage = Math.max(1, Math.ceil(total / q.pageSize));
    if (q.page > maxPage && total > 0) { setState((s) => ({ query: { ...s.query, page: maxPage } })); return; }
    setState({ table: { rows, total, loading: false, error: null, lastMs: Math.round(performance.now() - t0), loadedAt: new Date() } });
  } catch (e) {
    if (id !== tableReq) return;
    setState((s) => ({ table: { ...s.table, loading: false, error: e.message } }));
  }
}

export async function loadSummary() {
  const id = ++summaryReq;
  const q = getState().query;
  setState((s) => ({ summary: { ...s.summary, loading: true, error: null } }));
  try {
    const data = await service.summary(q);
    if (id !== summaryReq) return;
    setState({ summary: { data, loading: false, error: null } });
  } catch (e) {
    if (id !== summaryReq) return;
    setState((s) => ({ summary: { ...s.summary, loading: false, error: e.message } }));
  }
}

export async function loadScopeCounts() {
  const id = ++countReq;
  const base = { ...getState().query, archivoAnio: '', search: '', filters: { ...EMPTY_FILTERS }, columnFilters: {} };
  try {
    const [actual, archivo] = await Promise.all([
      service.count({ ...base, scope: 'actual' }),
      service.count({ ...base, scope: 'archivo' }),
    ]);
    if (id === countReq) setState({ scopeCounts: { actual, archivo } });
  } catch (e) { console.warn('[conteos]', e); }
}

export async function loadDistinct() {
  try { setState({ distinct: await service.distinct() }); } catch (e) { console.warn('[valores distintos]', e); }
}

export function refreshAll() {
  service.invalidate();
  loadTable(); loadSummary(); loadScopeCounts(); loadDistinct(); loadSeguimiento();
  document.dispatchEvent(new CustomEvent('app:datos'));
}

export function startRealtime() {
  return service.subscribe((payload) => {
    clearTimeout(rtTimer);
    rtTimer = setTimeout(refreshAll, 350);
    if (Date.now() - lastLocalWrite > 4000) {
      const map = { INSERT: 'Se agregó un registro', UPDATE: 'Se actualizó un registro', DELETE: 'Se eliminó un registro' };
      toast(`${map[payload.eventType] || 'Datos actualizados'} desde otro dispositivo`, 'info');
    }
  }, (status) => setState({ connection: status }));
}

/* ------------------------------ Escrituras ------------------------------ */

const usuario = () => getState().perfil?.id;

export async function contarPendientes() {
  try { setState({ pendingCount: service.mode === 'supabase' ? (await cola.listar(usuario())).length : 0 }); } catch (e) { console.warn('[cola]', e); }
}

/** Guarda en el dispositivo un registro nuevo (con sus fotos) para enviarlo al reconectar. */
async function encolar(payload, fotos) {
  await cola.agregar({ cliente_id: payload.cliente_id, usuario: usuario(), guardado: new Date().toISOString(), datos: payload, fotos });
  await contarPendientes();
  return { queued: true };
}

/** fotos nuevas: [{ file, name }]; payload.imagenes: las que ya tenía. */
export async function saveRecord(record, payload, fotos = []) {
  const nuevo = !record;
  const real = service.mode === 'supabase';
  if (nuevo && !navigator.onLine && real) return encolar(payload, fotos);
  lastLocalWrite = Date.now();
  let rec;
  try {
    const urls = fotos.length ? await service.uploadImages(fotos) : [];
    const datos = { ...payload, imagenes: [...(payload.imagenes || []), ...urls] };
    rec = nuevo ? await service.create(datos) : await service.update(record.id, datos, record.version);
  } catch (e) {
    if (nuevo && e.red && real) return encolar(payload, fotos);
    throw e;
  }
  lastLocalWrite = Date.now();
  refreshAll();
  return rec;
}

/** Cambia solo la etapa del viático. */
export async function cambiarEtapa(r, estado_viatico) {
  try {
    lastLocalWrite = Date.now();
    await service.update(r.id, { estado_viatico }, r.version);
    lastLocalWrite = Date.now();
    toast(`Viático marcado como “${estado_viatico}”`, 'success');
  } catch (e) { toast(e.actual ? 'Otra persona modificó este registro; se actualizó la lista.' : e.message, 'error'); }
  refreshAll();
}

let sincronizando = null;
/** Envía la cola. Una sola sincronización a la vez, también entre pestañas. */
export function syncPending() {
  if (service.mode !== 'supabase' || !navigator.onLine) return Promise.resolve();
  sincronizando ||= (navigator.locks
    ? navigator.locks.request('viajes-ugr-sync', enviarCola)
    : enviarCola()).catch((e) => console.warn('[sincronización]', e)).finally(() => { sincronizando = null; });
  return sincronizando;
}

async function enviarCola() {
  await cola.migrarAnteriores();
  let ok = 0;
  let mal = null;
  for (const item of await cola.listar(usuario())) {
    try {
      lastLocalWrite = Date.now();
      const urls = item.fotos?.length ? await service.uploadImages(item.fotos) : [];
      await service.create({ ...item.datos, cliente_id: item.cliente_id, imagenes: [...(item.datos.imagenes || []), ...urls] });
      await cola.quitar(item.cliente_id);
      ok += 1;
    } catch (e) {
      mal = e;
      if (e.red) break;
    }
  }
  await contarPendientes();
  if (ok) { toast(`${ok} registro(s) guardado(s) sin conexión se sincronizaron`, 'success'); refreshAll(); }
  if (mal && !mal.red) toast(`Hay registros que no se pudieron enviar: ${mal.message}`, 'warning', { timeout: 9000 });
}

export async function deleteRecords(ids) {
  if (!ids.length) return false;
  const many = ids.length > 1;
  const ok = await confirmDialog({
    title: many ? `Enviar ${ids.length} registros a la papelera` : 'Enviar a la papelera',
    message: 'Podrá restaurarlo cuando quiera desde la Papelera.',
    confirmLabel: 'Enviar a la papelera', danger: true,
  });
  if (!ok) return false;
  try {
    lastLocalWrite = Date.now();
    let n = 0;
    for (let i = 0; i < ids.length; i += 100) n += await service.papelera(ids.slice(i, i + 100), true);
    if (!n) throw new Error('No se modificó ningún registro (revise sus permisos).');
    toast(`${n} registro(s) en la papelera`, 'success');
    lastLocalWrite = Date.now();
    const sel = new Map(getState().selection);
    ids.forEach((i) => sel.delete(i));
    setState({ selection: sel });
    refreshAll();
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

export async function restaurar(id) {
  try {
    lastLocalWrite = Date.now();
    if (!(await service.papelera([id], false))) throw new Error('No tiene permiso para restaurar.');
    toast('Registro restaurado', 'success');
  } catch (e) { toast(e.message, 'error'); }
  refreshAll();
}

export async function borrarDefinitivo(r) {
  if (!(await confirmDialog({ title: 'Borrar definitivamente', message: 'Se borrarán el registro y sus fotos. Esta acción no se puede deshacer.', confirmLabel: 'Borrar para siempre', danger: true }))) return;
  try { lastLocalWrite = Date.now(); await service.borrarDefinitivo(r); toast('Registro borrado', 'success'); } catch (e) { toast(e.message, 'error'); }
  refreshAll();
}

export async function loadSeguimiento() {
  const id = ++segReq;
  try {
    const rows = await service.seguimiento();
    if (id === segReq) setState({ seguimiento: { rows, loading: false, error: null } });
  } catch (e) { if (id === segReq) setState((s) => ({ seguimiento: { ...s.seguimiento, loading: false, error: e.message } })); }
}

/* ------------------------------ Exportación ------------------------------ */

export async function exportData(format, { selectedOnly = false } = {}) {
  const s = getState();
  try {
    let rows;
    if (selectedOnly) rows = [...s.selection.values()];
    else {
      toast('Preparando exportación de los resultados filtrados…', 'info', { timeout: 2500 });
      rows = await service.fetchAll(s.query);
    }
    if (!rows.length) { toast('No hay datos para exportar con los criterios actuales', 'warning'); return; }
    const q = s.query;
    const scope = q.scope === 'actual' ? `Anio_${ANIO_ACTUAL}` : `Archivo_${q.archivoAnio || 'todos'}`;
    const name = `Viajes_UGR_${scope}${selectedOnly ? '_seleccion' : ''}_${todayISO()}`;
    if (format === 'pdf') {
      if (rows.length > CONFIG.PDF_MAX_FILAS) { toast(`Son ${rows.length} registros. Filtre por mes o por año para el PDF (máximo ${CONFIG.PDF_MAX_FILAS}).`, 'warning', { timeout: 7000 }); return; }
      const { informeListado } = await import('../utils/pdf.js');
      await informeListado(rows, { titulo: selectedOnly ? 'Registros seleccionados' : [scopeLabel(q), ...describeFilters(q).map((c) => c.label)].join(' · '), nombre: s.perfil?.nombre, archivo: `${name}.pdf` });
    } else if (format === 'csv') exportCSV(rows, `${name}.csv`);
    else await exportXLSX(rows, `${name}.xlsx`);
    toast(`${rows.length} registro(s) exportado(s) a ${{ csv: 'CSV', xlsx: 'Excel', pdf: 'PDF' }[format]}`, 'success');
  } catch (e) {
    toast(`Error al exportar: ${e.message}`, 'error');
  }
}

/* ------------------------------ Filtros ------------------------------ */

/** Informe PDF de un viaje, con sus fotos. */
export async function pdfViaje(r) {
  try {
    toast('Preparando PDF…', 'info', { timeout: 2000 });
    await service.firmar([r]);
    const { informeViaje } = await import('../utils/pdf.js');
    await informeViaje(r, getState().perfil?.nombre);
  } catch (e) { toast(`No se pudo crear el PDF: ${e.message}`, 'error'); }
}

export function clearAllFilters() {
  setState((s) => ({ query: { ...s.query, search: '', filters: { ...EMPTY_FILTERS }, columnFilters: {}, page: 1 } }));
}

export function saveCurrentFilter(name) {
  const s = getState();
  const list = (s.prefs.savedFilters || []).filter((f) => f.name !== name);
  list.unshift({ name, query: savableQuery(s.query), createdAt: new Date().toISOString() });
  setState({ prefs: { ...s.prefs, savedFilters: list.slice(0, 30) } });
  toast(`Filtro “${name}” guardado`, 'success');
}

export function applySavedFilter(f) {
  setState((s) => ({ query: normalizeQuery({ ...f.query, pageSize: s.query.pageSize }, s.query.pageSize) }));
  toast(`Filtro “${f.name}” aplicado`, 'info', { timeout: 2500 });
}

export function deleteSavedFilter(name) {
  setState((s) => ({ prefs: { ...s.prefs, savedFilters: (s.prefs.savedFilters || []).filter((f) => f.name !== name) } }));
}
