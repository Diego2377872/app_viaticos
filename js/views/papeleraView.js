/** Papelera: registros eliminados, con opción de restaurar (y de borrar definitivamente para el administrador). */
import { getService, restaurar, borrarDefinitivo } from '../core/actions.js';
import { puedeEditar, esAdmin } from '../core/sesion.js';
import { openDetail } from '../core/recordFlows.js';
import { escapeHtml as esc } from '../utils/dom.js';
import { fmtPeriod, fmtDateTime, fmtMoney } from '../utils/format.js';

export function mount(section) {
  section.innerHTML = `<div class="view-head"><div><h1 class="view-title">Papelera</h1>
    <p class="view-sub">Los registros eliminados quedan aquí hasta que se restauren o un administrador los borre definitivamente.</p></div></div><div data-lista></div>`;
  const lista = section.querySelector('[data-lista]');
  let rows = [];
  let pedido = 0;
  async function cargar() {
    const n = ++pedido;
    try {
      const r = await getService().listarPapelera();
      if (n !== pedido) return;
      rows = r;
      lista.innerHTML = !rows.length ? '<div class="card state-box"><i class="fa-regular fa-trash-can"></i><h4>La papelera está vacía</h4></div>'
        : `<div class="card card-flush">${rows.map((x) => `<article class="seg-item" data-id="${esc(x.id)}">
          <button type="button" class="seg-main" data-ver><span class="seg-fecha mono">${esc(fmtPeriod(x.fecha_desde, x.fecha_hasta))}</span><strong>${esc(x.actividad || 'Sin descripción')}</strong>
            <span class="muted">${esc(x.lugar || '—')} · ${esc(fmtMoney(x.monto))} · eliminado el ${esc(fmtDateTime(x.eliminado_en))}</span></button>
          ${puedeEditar() ? '<button type="button" class="btn btn-ghost btn-sm" data-res><i class="fa-solid fa-rotate-left"></i> Restaurar</button>' : ''}
          ${esAdmin() ? '<button type="button" class="btn btn-danger-ghost btn-sm" data-bor>Borrar</button>' : ''}</article>`).join('')}</div>`;
    } catch (e) {
      if (n === pedido) lista.innerHTML = `<div class="card state-box error"><i class="fa-solid fa-triangle-exclamation"></i><h4>No se pudo abrir la papelera</h4><p>${esc(e.message)}</p></div>`;
    }
  }
  lista.addEventListener('click', (e) => {
    const r = rows.find((x) => String(x.id) === e.target.closest('[data-id]')?.dataset.id);
    if (!r) return;
    if (e.target.closest('[data-res]')) restaurar(r.id);
    else if (e.target.closest('[data-bor]')) borrarDefinitivo(r);
    else if (e.target.closest('[data-ver]')) openDetail(r);
  });
  document.addEventListener('app:datos', () => { if (!section.hidden) cargar(); });
  return { onShow: cargar };
}
