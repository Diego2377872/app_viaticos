/** Pendientes de cobro: viáticos sin cobrar o sin rendir, de todos los años, del más atrasado al más nuevo. */
import { getState, subscribe } from '../core/store.js';
import { CONFIG } from '../config.js';
import * as actions from '../core/actions.js';
import { openDetail } from '../core/recordFlows.js';
import { puedeEditar } from '../core/sesion.js';
import { createTabs } from '../components/tabs.js';
import { escapeHtml as esc } from '../utils/dom.js';
import { fmtNumber, fmtMoney, fmtPeriod } from '../utils/format.js';
import { viaticoBadge, estadoBadge } from '../utils/palette.js';
import { diasDesde, demorado, SIGUIENTE } from '../utils/seguimiento.js';

const POR_PAGINA = 50;

export function mount(section) {
  section.innerHTML = `
    <div class="view-head"><div><h1 class="view-title">Pendientes de cobro</h1>
      <p class="view-sub">Viáticos sin cobrar o sin rendir, de todos los años. En rojo, los que llevan más de ${CONFIG.DIAS_ALERTA} días.</p></div></div>
    <div data-kpis></div>
    <div class="scope-bar"><div data-tabs></div></div>
    <div data-lista></div>`;
  let filtro = 'cobrar';
  let limite = POR_PAGINA;
  const lista = section.querySelector('[data-lista]');
  const tabs = createTabs(section.querySelector('[data-tabs]'), [
    { id: 'cobrar', label: 'Por cobrar', badge: '…' }, { id: 'demorados', label: 'Demorados', badge: '…' },
    { id: 'Pendiente', label: 'Sin solicitar', badge: '…' }, { id: 'Solicitado', label: 'Solicitados', badge: '…' },
    { id: 'Aprobado', label: 'Aprobados', badge: '…' }, { id: 'Cobrado', label: 'Por rendir', badge: '…' },
  ], { active: filtro, onChange: (id) => { filtro = id; limite = POR_PAGINA; render(); } });
  const F = {
    cobrar: (r) => r.estado_viatico !== 'Cobrado', demorados: demorado,
    ...Object.fromEntries(['Pendiente', 'Solicitado', 'Aprobado', 'Cobrado'].map((e) => [e, (r) => r.estado_viatico === e])),
  };

  function render() {
    const { rows, loading, error } = getState().seguimiento;
    Object.keys(F).forEach((k) => tabs.setBadge(k, loading ? '…' : fmtNumber(rows.filter(F[k]).length)));
    const porCobrar = rows.filter(F.cobrar);
    const suma = (a) => a.reduce((t, r) => t + (Number(r.monto) || 0), 0);
    const tarde = porCobrar.filter(demorado);
    const kpi = (tono, icono, t, v, sub) => `<div class="kpi tone-${tono}"><div class="kpi-icon"><i class="fa-solid ${icono}" aria-hidden="true"></i></div>
      <div class="kpi-body"><span class="kpi-label">${t}</span><span class="kpi-value">${loading ? '…' : esc(v)}</span><span class="kpi-sub">${loading ? '' : esc(sub)}</span></div></div>`;
    section.querySelector('[data-kpis]').innerHTML = `<div class="kpi-grid kpi-compact">
      ${kpi('warning', 'fa-hourglass-half', 'Total por cobrar', fmtMoney(suma(porCobrar)), `${fmtNumber(porCobrar.length)} viaje(s)`)}
      ${kpi('danger', 'fa-triangle-exclamation', `Con más de ${CONFIG.DIAS_ALERTA} días`, fmtMoney(suma(tarde)), `${fmtNumber(tarde.length)} viaje(s)`)}
      ${kpi('success', 'fa-file-signature', 'Cobrados por rendir', fmtMoney(suma(rows.filter(F.Cobrado))), `${fmtNumber(rows.filter(F.Cobrado).length)} viaje(s)`)}</div>`;
    if (error) { lista.innerHTML = `<div class="card state-box error"><i class="fa-solid fa-triangle-exclamation"></i><h4>No se pudieron cargar los pendientes</h4><p>${esc(error)}</p></div>`; return; }
    if (loading) { lista.innerHTML = '<div class="view-loading"><span class="skeleton-bar w-80"></span><span class="skeleton-bar w-60"></span></div>'; return; }
    const ver = rows.filter(F[filtro]);
    if (!ver.length) { lista.innerHTML = '<div class="card state-box"><i class="fa-solid fa-circle-check"></i><h4>Nada pendiente aquí</h4></div>'; return; }
    lista.innerHTML = `<div class="card card-flush">${ver.slice(0, limite).map((r) => {
      const sig = SIGUIENTE[r.estado_viatico];
      return `<article class="seg-item ${demorado(r) ? 'tarde' : ''}" data-id="${esc(r.id)}">
        <button type="button" class="seg-main" data-ver><span class="seg-fecha mono">${esc(fmtPeriod(r.fecha_desde, r.fecha_hasta))}</span>
          <strong>${esc(r.actividad || 'Sin descripción')}</strong><span class="muted">${esc(r.lugar || '—')}${r.numero_expediente ? ` · Exp. ${esc(r.numero_expediente)}` : ''}</span></button>
        <div class="seg-estado">${viaticoBadge(r.estado_viatico, esc)}${r.permiso ? estadoBadge(r.permiso, esc) : ''}</div>
        <div class="seg-monto"><strong class="mono">${esc(fmtMoney(r.monto))}</strong><span class="seg-dias">${esc(fmtNumber(diasDesde(r)))} días</span></div>
        ${puedeEditar() ? `<button type="button" class="btn btn-ghost btn-sm" data-avanzar="${sig}">Marcar ${sig.toLowerCase()}</button>` : ''}</article>`;
    }).join('')}</div>${ver.length > limite ? `<button type="button" class="btn btn-ghost seg-mas" data-mas>Mostrar más (${fmtNumber(ver.length - limite)})</button>` : ''}`;
  }

  lista.addEventListener('click', async (e) => {
    if (e.target.closest('[data-mas]')) { limite += POR_PAGINA; render(); return; }
    const id = e.target.closest('[data-id]')?.dataset.id;
    const r = getState().seguimiento.rows.find((x) => String(x.id) === id);
    if (!r) return;
    const av = e.target.closest('[data-avanzar]');
    if (av) { av.disabled = true; await actions.cambiarEtapa(r, av.dataset.avanzar); return; }
    if (e.target.closest('[data-ver]')) openDetail(r);
  });
  render();
  subscribe((s, p) => { if (s.seguimiento !== p.seguimiento) render(); });
}
