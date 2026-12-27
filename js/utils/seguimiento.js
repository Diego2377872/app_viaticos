/** Reglas del seguimiento de viáticos. */
import { CONFIG } from '../config.js';
import { todayISO } from './format.js';

export const SIGUIENTE = { Pendiente: 'Solicitado', Solicitado: 'Aprobado', Aprobado: 'Cobrado', Cobrado: 'Rendido' };

/** Días desde que terminó el viaje (o desde el cobro, si falta rendir). */
export function diasDesde(r) {
  const base = r.estado_viatico === 'Cobrado' ? (r.fecha_cobro > r.fecha_hasta ? r.fecha_cobro : r.fecha_hasta) : r.fecha_hasta || r.fecha_desde;
  if (!base) return 0;
  return Math.max(0, Math.round((Date.parse(todayISO()) - Date.parse(String(base).slice(0, 10))) / 86400000));
}
export const demorado = (r) => diasDesde(r) > CONFIG.DIAS_ALERTA;
