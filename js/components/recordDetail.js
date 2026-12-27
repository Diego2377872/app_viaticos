/** Ventana modal de detalle con pestañas: General · Kilometraje y viático · Evidencias · Metadatos. */
import { openModal } from './modal.js';
import { createTabs } from './tabs.js';
import { toast } from './toast.js';
import { ANIO_ACTUAL, COLUMNS } from '../config.js';
import { getService } from '../core/actions.js';
import { puedeEditar } from '../core/sesion.js';
import { urlFoto } from '../utils/imagenes.js';
import { escapeHtml as esc, el, safeUrl, copyText } from '../utils/dom.js';
import { fmtNumber, fmtMoney, fmtPeriod, fmtDateTime, fmtDate } from '../utils/format.js';
import { estadoBadge, viaticoBadge } from '../utils/palette.js';

const dash = (v) => (v == null || v === '' ? '<span class="muted">—</span>' : esc(v));

export function openRecordDetail(r, { initialTab = 'general', onEdit, onDelete, onDuplicate, onPdf } = {}) {
  const imgs = Array.isArray(r.imagenes) ? r.imagenes : [];
  const editable = puedeEditar() && !r.eliminado_en;
  const year = Number(String(r.fecha_desde || '').slice(0, 4));
  const body = el(`<div class="rdetail">
    <div class="rd-hero">
      <div class="rd-period mono"><i class="fa-regular fa-calendar"></i> ${esc(fmtPeriod(r.fecha_desde, r.fecha_hasta))}</div>
      <h3>${esc(r.actividad || 'Sin descripción')}</h3>
      <div class="rd-tags">
        ${r.permiso ? estadoBadge(r.permiso, esc) : ''}
        ${viaticoBadge(r.estado_viatico, esc, 'Viático: ')}
        <span class="tag"><i class="fa-solid fa-location-dot"></i> ${esc(r.lugar || '—')}</span>
        <span class="tag"><i class="fa-solid ${year === ANIO_ACTUAL ? 'fa-calendar-check' : 'fa-box-archive'}"></i> ${year === ANIO_ACTUAL ? 'Año activo' : 'Archivo histórico'}</span>
      </div>
    </div>
    <div data-tabs></div>
    <div class="rd-panels">
      <div data-panel="general">
        <dl class="kv">
          <div><dt>Lugar / Institución</dt><dd>${dash(r.lugar)}</dd></div>
          <div><dt>N° Cuaderno</dt><dd class="mono">${dash(r.numero_cuaderno)}</dd></div>
          <div><dt>N° Expediente</dt><dd class="mono">${dash(r.numero_expediente)}</dd></div>
          <div><dt>Estado del expediente</dt><dd>${estadoBadge(r.permiso, esc)}</dd></div>
          <div class="full"><dt>Descripción de la actividad</dt><dd class="prewrap">${dash(r.actividad)}</dd></div>
          <div class="full"><dt>Observaciones</dt><dd class="prewrap">${dash(r.observaciones)}</dd></div>
        </dl>
      </div>
      <div data-panel="km" hidden>
        <div class="metric-grid">
          <div class="metric"><span>Km inicial</span><strong>${fmtNumber(r.km_inicial)}</strong></div>
          <div class="metric"><span>Km final</span><strong>${fmtNumber(r.km_final)}</strong></div>
          <div class="metric accent"><span>Km recorridos</span><strong>${fmtNumber(r.km_recorrido)} km</strong></div>
          <div class="metric"><span>Viático</span><strong>${esc(r.estado_viatico || '—')}</strong></div>
          <div class="metric"><span>Monto</span><strong>${fmtMoney(r.monto)}</strong></div>
        </div>
        <dl class="kv">${[['Solicitado', r.fecha_solicitud], ['Aprobado', r.fecha_aprobacion], ['Cobrado', r.fecha_cobro], ['Rendido', r.fecha_rendicion]].map(([n, f]) => `<div><dt>${n} el</dt><dd class="mono">${f ? fmtDate(f) : '—'}</dd></div>`).join('')}</dl>
      </div>
      <div data-panel="evid" hidden>
        ${imgs.length ? `<div class="gallery">${imgs.map((u, i) => `<a href="${esc(safeUrl(urlFoto(u)))}" target="_blank" rel="noopener" title="Abrir evidencia ${i + 1} en una pestaña nueva"><img src="${esc(safeUrl(urlFoto(u)))}" alt="Evidencia ${i + 1}" loading="lazy"></a>`).join('')}</div>`
          : '<div class="state-box"><i class="fa-regular fa-image"></i><h4>Sin evidencias</h4><p>Este registro no tiene imágenes adjuntas.</p></div>'}
      </div>
      <div data-panel="hist" hidden></div>
      <div data-panel="meta" hidden>
        <dl class="kv">
          <div class="full"><dt>Identificador (UUID)</dt><dd class="mono id-row"><span>${esc(r.id)}</span><button type="button" class="icon-btn sm" data-copy-id title="Copiar ID" aria-label="Copiar ID"><i class="fa-regular fa-copy"></i></button></dd></div>
          <div><dt>Creado</dt><dd class="mono">${esc(fmtDateTime(r.created_at))}</dd></div>
          <div><dt>Fecha desde (ISO)</dt><dd class="mono">${dash(r.fecha_desde)}</dd></div>
          <div><dt>Fecha hasta (ISO)</dt><dd class="mono">${dash(r.fecha_hasta)}</dd></div>
          <div><dt>Evidencias</dt><dd class="mono">${imgs.length}</dd></div>
        </dl>
        <details class="raw"><summary>Ver registro completo (JSON)</summary><pre class="json">${esc(JSON.stringify(r, null, 2))}</pre></details>
      </div>
    </div>
  </div>`);

  const hist = body.querySelector('[data-panel="hist"]');
  const show = (id) => { if (id === 'hist' && !hist.innerHTML) cargarHistorial(hist, r.id); mostrar(id); };
  const mostrar = (id) => body.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== id; });
  createTabs(body.querySelector('[data-tabs]'), [
    { id: 'general', label: 'General', icon: 'fa-circle-info' },
    { id: 'km', label: 'Kilometraje y viático', icon: 'fa-gauge' },
    { id: 'evid', label: 'Evidencias', icon: 'fa-images', badge: String(imgs.length) },
    { id: 'hist', label: 'Historial', icon: 'fa-clock-rotate-left' },
    { id: 'meta', label: 'Metadatos', icon: 'fa-code' },
  ], { active: initialTab, onChange: show, variant: 'line' });
  show(initialTab);
  body.querySelector('[data-copy-id]').addEventListener('click', async () => toast((await copyText(r.id)) ? 'ID copiado' : 'No se pudo copiar', 'info', { timeout: 2000 }));

  openModal({
    title: 'Detalle del registro',
    size: 'lg',
    body,
    footer: [
      ...(editable ? [{ label: 'Eliminar', variant: 'btn-danger-ghost', icon: 'fa-trash', align: 'left', onClick: async (m) => { if (await onDelete?.(r)) m.close(); } }] : []),
      { label: 'PDF', variant: 'btn-ghost', icon: 'fa-file-pdf', onClick: () => onPdf?.(r) },
      ...(editable ? [{ label: 'Duplicar', variant: 'btn-ghost', icon: 'fa-copy', onClick: (m) => { m.close(); onDuplicate?.(r); } },
        { label: 'Editar', variant: 'btn-primary', icon: 'fa-pen', onClick: (m) => { m.close(); onEdit?.(r); } }] : []),
    ],
  });
}

const ACCION = { crear: 'Creó el registro', editar: 'Modificó', papelera: 'Envió a la papelera', restaurar: 'Restauró', borrar: 'Borró definitivamente' };
const ETIQUETA = { ...Object.fromEntries(COLUMNS.map((c) => [c.key, c.label])), fecha_desde: 'Fecha desde', fecha_hasta: 'Fecha hasta', viatico: 'Viático cobrado', estado_viatico: 'Etapa del viático',
  fecha_solicitud: 'Solicitado el', fecha_aprobacion: 'Aprobado el', fecha_cobro: 'Cobrado el', fecha_rendicion: 'Rendido el', imagenes: 'Fotos' };
export const etiqueta = (k) => ETIQUETA[k] || k;
export const valor = (k, v) => (v == null || v === '' ? 'vacío' : k === 'imagenes' ? `${v.length} foto(s)` : k === 'monto' ? fmtMoney(v) : /^fecha_/.test(k) ? fmtDate(v) : String(v));

async function cargarHistorial(el2, id) {
  el2.innerHTML = '<span class="skeleton-bar w-60"></span>';
  try {
    const hs = await getService().historial(id);
    el2.innerHTML = hs.length ? `<ol class="historial">${hs.map((h) => {
      const cs = h.accion === 'editar' ? Object.entries(h.cambios || {}) : [];
      return `<li><div><strong>${esc(ACCION[h.accion] || h.accion)}</strong> · ${esc(h.usuario)} <span class="muted mono">${esc(fmtDateTime(h.cuando))}</span></div>
        ${cs.map(([k, [a, b]]) => `<small>${esc(etiqueta(k))}: <del>${esc(valor(k, a))}</del> <i class="fa-solid fa-arrow-right" aria-label="cambió a"></i> <ins>${esc(valor(k, b))}</ins></small>`).join('')}</li>`;
    }).join('')}</ol>` : '<div class="state-box"><i class="fa-solid fa-clock-rotate-left"></i><h4>Sin cambios registrados</h4><p>El historial guarda los cambios hechos desde la versión 4.</p></div>';
  } catch (e) { el2.innerHTML = `<p class="inline-error">${esc(e.message)}</p>`; }
}
