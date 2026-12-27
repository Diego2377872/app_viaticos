/**
 * Formulario de alta/edición en panel lateral.
 * Corrige el defecto de la versión anterior: al editar, las evidencias existentes se CONSERVAN
 * (antes se sobrescribían con un arreglo vacío si no se subían fotos nuevas).
 */
import { openDrawer } from './drawer.js';
import { confirmDialog } from './modal.js';
import { toast } from './toast.js';
import { getState } from '../core/store.js';
import * as actions from '../core/actions.js';
import { CONFIG, ESTADOS_VIATICO } from '../config.js';
import { openModal } from './modal.js';
import { etiqueta, valor } from './recordDetail.js';
import { prepararFoto, nombreFoto, urlFoto } from '../utils/imagenes.js';
import { escapeHtml as esc, el, safeUrl } from '../utils/dom.js';
import { todayISO, fmtNumber, fmtDate, fmtPeriod } from '../utils/format.js';
import { validateRecord } from '../utils/validation.js';

const F = (name, label, { type = 'text', value = '', required = false, full = false, attrs = '', list = '' } = {}) => `
  <div class="ffield ${full ? 'full' : ''}">
    <label for="f-${name}">${label}${required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>
    <input id="f-${name}" name="${name}" type="${type}" value="${esc(value ?? '')}" ${required ? 'required aria-required="true"' : ''} ${list ? `list="${list}"` : ''} ${attrs}>
    <small class="ferr" data-err="${name}" role="alert"></small>
  </div>`;

export function openRecordForm({ record = null, base = null } = {}) {
  const isEdit = !!record;
  const r = record || (base ? { actividad: base.actividad, lugar: base.lugar, numero_cuaderno: base.numero_cuaderno, monto: base.monto, estado_viatico: base.monto > 0 ? 'Pendiente' : 'No corresponde' } : {});
  const cliente_id = crypto.randomUUID();
  let version = record?.version;
  const { permisos = [], lugares = [] } = getState().distinct || {};
  const existing = Array.isArray(r.imagenes) ? [...r.imagenes] : [];
  const newFiles = [];
  let dirty = false;
  let saving = false;
  let preparando = 0;

  const form = el(`<form class="rform" novalidate autocomplete="off">
    <section class="fsec"><h4><span class="step-num">01</span> Período del viaje</h4><div class="fgrid">
      ${F('fecha_desde', 'Fecha desde', { type: 'date', value: r.fecha_desde || todayISO(), required: true })}
      ${F('fecha_hasta', 'Fecha hasta', { type: 'date', value: r.fecha_hasta || r.fecha_desde || todayISO(), required: true })}
    </div></section>

    <section class="fsec"><h4><span class="step-num">02</span> Actividad</h4><div class="fgrid">
      <div class="ffield full">
        <label for="f-actividad">Descripción de la actividad <span class="req" aria-hidden="true">*</span></label>
        <textarea id="f-actividad" name="actividad" rows="3" maxlength="2000" required aria-required="true" placeholder="Describa detalladamente las tareas realizadas…">${esc(r.actividad || '')}</textarea>
        <small class="ferr" data-err="actividad" role="alert"></small>
      </div>
      ${F('lugar', 'Lugar / Institución', { value: r.lugar, required: true, full: true, list: 'dl-form-lugares', attrs: 'maxlength="200" placeholder="Ej. Oficina DEAG"' })}
    </div></section>

    <section class="fsec"><h4><span class="step-num">03</span> Expediente</h4><div class="fgrid">
      ${F('numero_cuaderno', 'N° Cuaderno', { value: r.numero_cuaderno, attrs: 'maxlength="60" placeholder="Ej. CU-2026-01"' })}
      ${F('numero_expediente', 'N° Expediente', { value: r.numero_expediente, attrs: 'maxlength="60" placeholder="Ej. EXP-2026-001"' })}
      ${F('permiso', 'Estado del expediente', { value: r.permiso, full: true, list: 'dl-form-estados', attrs: 'maxlength="120" placeholder="Seleccione o escriba el estado…"' })}
    </div></section>

    <section class="fsec"><h4><span class="step-num">04</span> Kilometraje</h4><div class="fgrid fgrid-3">
      ${F('km_inicial', 'Km inicial', { type: 'number', value: r.km_inicial ?? '', attrs: 'min="0" step="1" inputmode="numeric" placeholder="0"' })}
      ${F('km_final', 'Km final', { type: 'number', value: r.km_final ?? '', attrs: 'min="0" step="1" inputmode="numeric" placeholder="0"' })}
      <div class="ffield"><label for="f-km_total">Total recorrido</label>
        <output id="f-km_total" class="readonly mono" data-kmtotal>${fmtNumber(r.km_recorrido || 0)} km</output></div>
    </div>
    <button type="button" class="btn btn-link btn-sm" data-ultimokm hidden></button></section>

    <section class="fsec"><h4><span class="step-num">05</span> Viático</h4><div class="fgrid">
      <div class="ffield"><label for="f-estado_viatico">Etapa del viático</label>
        <select id="f-estado_viatico" name="estado_viatico">${ESTADOS_VIATICO.map((v) => `<option ${v === (r.estado_viatico || 'Pendiente') ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <small class="ferr" data-err="estado_viatico" role="alert"></small></div>
      ${F('monto', 'Monto (Gs)', { type: 'number', value: r.monto ?? '', attrs: 'min="0" step="1" inputmode="numeric" placeholder="0"' })}
    </div></section>

    <section class="fsec"><h4><span class="step-num">06</span> Observaciones</h4>
      <div class="ffield full"><textarea id="f-observaciones" name="observaciones" rows="2" maxlength="2000" placeholder="Notas internas…" aria-label="Observaciones">${esc(r.observaciones || '')}</textarea></div>
    </section>

    <section class="fsec"><h4><span class="step-num">07</span> Evidencias fotográficas</h4>
      <label class="dropzone" data-drop>
        <i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i>
        <strong>Arrastre imágenes aquí o haga clic para seleccionar</strong>
        <small>Máximo ${CONFIG.MAX_IMAGES} imágenes por registro · las fotos pesadas se reducen solas</small>
        <input type="file" accept="image/*" multiple data-file>
      </label>
      <small class="ferr" data-err="imagenes" role="alert"></small>
      <div class="previews" data-previews></div>
      ${isEdit ? '<p class="hint"><i class="fa-solid fa-circle-info"></i> Quitar una imagen la desvincula del registro; el archivo no se borra del almacenamiento.</p>' : ''}
    </section>

    <datalist id="dl-form-lugares">${lugares.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
    <datalist id="dl-form-estados">${permisos.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
  </form>`);

  const footer = el(`<div class="drawer-actions">
    <span class="hint"><span class="req">*</span> obligatorio</span>
    <button type="button" class="btn btn-ghost" data-cancel>Cancelar</button>
    <button type="button" class="btn btn-primary" data-save><i class="fa-solid fa-floppy-disk"></i><span>${isEdit ? 'Guardar cambios' : 'Guardar registro'}</span></button>
  </div>`);

  const drawer = openDrawer({
    title: isEdit ? 'Editar registro' : base ? 'Duplicar viaje' : 'Nuevo registro',
    subtitle: isEdit ? fmtPeriod(r.fecha_desde, r.fecha_hasta) : base ? 'Revise las fechas, el kilometraje y el expediente' : 'Complete los datos del viaje',
    body: form,
    footer,
    width: 640,
    beforeClose: async () => {
      if (saving) return false;
      if (!dirty) return true;
      return confirmDialog({ title: 'Descartar cambios', message: 'Hay cambios sin guardar. ¿Desea cerrar el formulario y descartarlos?', confirmLabel: 'Descartar', danger: true });
    },
    onClose: () => newFiles.forEach((f) => URL.revokeObjectURL(f.url)),
  });

  const prevEl = form.querySelector('[data-previews]');
  const drop = form.querySelector('[data-drop]');
  const fileInput = form.querySelector('[data-file]');
  const val = (n) => (form.elements[n]?.value ?? '').trim();
  const int = (n) => { const x = parseInt(val(n), 10); return Number.isFinite(x) ? x : 0; };

  function updateKm() {
    const ini = int('km_inicial');
    const fin = int('km_final');
    form.querySelector('[data-kmtotal]').textContent = `${fmtNumber(fin >= ini ? fin - ini : 0)} km`;
  }

  function renderPreviews() {
    prevEl.innerHTML = existing.map((u, i) => `
      <div class="preview"><a href="${esc(safeUrl(urlFoto(u)))}" target="_blank" rel="noopener"><img src="${esc(safeUrl(urlFoto(u)))}" alt="Evidencia ${i + 1}" loading="lazy"></a>
        <button type="button" data-rm-existing="${i}" aria-label="Quitar imagen ${i + 1}"><i class="fa-solid fa-xmark"></i></button></div>`).join('')
      + newFiles.map((f, i) => `
      <div class="preview"><img src="${f.url}" alt="${esc(f.file.name)}"><span class="tagnew">NUEVA</span>
        <button type="button" data-rm-new="${i}" aria-label="Quitar ${esc(f.file.name)}"><i class="fa-solid fa-xmark"></i></button></div>`).join('');
    drop.classList.toggle('disabled', existing.length + newFiles.length >= CONFIG.MAX_IMAGES);
  }

  async function addFiles(list) {
    const errEl = form.querySelector('[data-err="imagenes"]');
    errEl.textContent = '';
    for (const file of list) {
      if (existing.length + newFiles.length >= CONFIG.MAX_IMAGES) { errEl.textContent = `Máximo ${CONFIG.MAX_IMAGES} imágenes por registro`; break; }
      preparando += 1;
      try {
        const lista = await prepararFoto(file);
        if (existing.length + newFiles.length < CONFIG.MAX_IMAGES) newFiles.push({ file: lista, name: nombreFoto(lista), url: URL.createObjectURL(lista) });
        dirty = true;
      } catch (e) { errEl.textContent = e.message; } finally { preparando -= 1; }
    }
    renderPreviews();
  }

  function showErrors(errors) {
    form.querySelectorAll('.ffield.has-error').forEach((f) => f.classList.remove('has-error'));
    form.querySelectorAll('[data-err]').forEach((e) => { e.textContent = ''; });
    Object.entries(errors).forEach(([k, msg]) => {
      const e = form.querySelector(`[data-err="${k}"]`);
      if (e) { e.textContent = msg; e.closest('.ffield')?.classList.add('has-error'); }
    });
    const first = form.querySelector('.has-error input, .has-error textarea, .has-error select');
    first?.focus();
  }

  form.addEventListener('input', (e) => {
    dirty = true;
    const f = e.target.closest('.ffield');
    if (f?.classList.contains('has-error')) { f.classList.remove('has-error'); f.querySelector('.ferr').textContent = ''; }
    if (e.target.name === 'km_inicial' || e.target.name === 'km_final') updateKm();
  });
  form.addEventListener('change', (e) => {
    if (e.target.name === 'fecha_desde') {
      const hasta = form.elements.fecha_hasta;
      hasta.min = e.target.value;
      if (hasta.value && hasta.value < e.target.value) hasta.value = e.target.value;
    }
  });
  form.elements.fecha_hasta.min = form.elements.fecha_desde.value;
  fileInput.addEventListener('change', () => { addFiles([...fileInput.files]); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', (e) => addFiles([...(e.dataTransfer?.files || [])]));
  prevEl.addEventListener('click', (e) => {
    const ex = e.target.closest('[data-rm-existing]');
    const nw = e.target.closest('[data-rm-new]');
    if (ex) { existing.splice(Number(ex.dataset.rmExisting), 1); dirty = true; renderPreviews(); }
    if (nw) { const [f] = newFiles.splice(Number(nw.dataset.rmNew), 1); URL.revokeObjectURL(f.url); renderPreviews(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  form.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submit(); } });
  footer.querySelector('[data-cancel]').addEventListener('click', () => drawer.close());
  footer.querySelector('[data-save]').addEventListener('click', () => submit());

  async function submit() {
    if (saving) return;
    if (preparando) { toast('Espere un momento: se están preparando las fotos', 'info'); return; }
    const ini = int('km_inicial');
    const fin = int('km_final');
    const montoRaw = parseFloat(val('monto')) || 0;
    const payload = {
      fecha_desde: val('fecha_desde'), fecha_hasta: val('fecha_hasta'),
      actividad: val('actividad'), lugar: val('lugar'), permiso: val('permiso'),
      numero_cuaderno: val('numero_cuaderno'), numero_expediente: val('numero_expediente'),
      km_inicial: ini, km_final: fin, km_recorrido: fin >= ini ? fin - ini : 0,
      estado_viatico: val('estado_viatico'), monto: Math.max(0, Math.round(montoRaw)),
      observaciones: val('observaciones'),
    };
    payload.viatico = ['Cobrado', 'Rendido'].includes(payload.estado_viatico) ? 'Sí' : 'No';
    const errors = validateRecord(payload, { existingImages: existing.length, newFiles: newFiles.map((f) => f.file), montoRaw });
    if (Object.keys(errors).length) { showErrors(errors); toast('Revise los campos marcados', 'warning'); return; }

    const btn = footer.querySelector('[data-save]');
    saving = true;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Guardando…</span>';
    try {
      payload.imagenes = [...existing];
      if (!isEdit) payload.cliente_id = cliente_id;
      const result = await actions.saveRecord(isEdit ? { ...r, version } : null, payload, newFiles.map(({ file, name }) => ({ file, name })));
      if (result?.queued) toast('Sin conexión: el registro se guardó en este dispositivo y se sincronizará al reconectar', 'warning', { timeout: 7000 });
      else toast(isEdit ? 'Registro actualizado' : 'Registro creado', 'success');
      dirty = false;
      saving = false;
      drawer.close(true);
    } catch (err) {
      saving = false;
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-floppy-disk"></i><span>${isEdit ? 'Guardar cambios' : 'Guardar registro'}</span>`;
      if (err.actual) resolverConflicto(err.actual, payload);
      else toast(err.message, 'error');
    }
  }

  /** Otra persona guardó antes: se muestran las diferencias y decide el usuario. */
  function resolverConflicto(actual, mio) {
    const ajenos = Object.keys(mio).filter((k) => JSON.stringify(actual[k] ?? '') !== JSON.stringify(r[k] ?? ''));
    openModal({
      title: 'Este registro cambió mientras lo editaba', size: 'md',
      body: `<p>Otra persona guardó estos cambios:</p><ul class="conflicto">${ajenos.map((k) => `<li><strong>${esc(etiqueta(k))}:</strong> ${esc(valor(k, actual[k]))} <span class="muted">(usted tiene: ${esc(valor(k, mio[k]))})</span></li>`).join('') || '<li>Datos internos</li>'}</ul>
        <p class="muted">Si guarda lo suyo, reemplazará esos valores. El historial conserva ambos.</p>`,
      footer: [
        { label: 'Seguir editando', variant: 'btn-ghost', onClick: (m) => m.close() },
        { label: 'Descartar lo mío', variant: 'btn-ghost', onClick: (m) => { m.close(); drawer.close(true); actions.refreshAll(); } },
        { label: 'Guardar lo mío', variant: 'btn-danger', onClick: (m) => { m.close(); version = actual.version; submit(); } },
      ],
    });
  }

  // Último kilometraje cargado: se ofrece, no se impone (puede ser otro vehículo).
  if (!isEdit && navigator.onLine) {
    actions.getService().ultimoKm().then((u) => {
      if (!u) return;
      const b = form.querySelector('[data-ultimokm]');
      b.textContent = `Usar el último km registrado: ${fmtNumber(u.km_final)} (${fmtDate(u.fecha_hasta)})`;
      b.hidden = false;
      b.addEventListener('click', () => { form.elements.km_inicial.value = u.km_final; dirty = true; updateKm(); });
    }).catch(() => {});
  }

  renderPreviews();
  updateKm();
}
