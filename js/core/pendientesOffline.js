/**
 * Cola de registros cargados sin conexión (IndexedDB: admite fotos).
 * Cada registro lleva un cliente_id: si llega dos veces a la base, la segunda se ignora.
 */
import { STORAGE_KEYS } from '../config.js';

const DB = 'viajes-ugr';
const TABLA = 'pendientes';
let abierta;

function abrir() {
  abierta ||= new Promise((ok, mal) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA, { keyPath: 'cliente_id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { abierta = null; mal(new Error('Este navegador no permite guardar registros sin conexión.')); };
  });
  return abierta;
}
async function op(modo, fn) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const tx = db.transaction(TABLA, modo);
    const r = fn(tx.objectStore(TABLA));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => mal(new Error('No se pudo guardar en este dispositivo (¿sin espacio?).'));
  });
}

export const agregar = (item) => op('readwrite', (t) => t.put(item));
export const quitar = (id) => op('readwrite', (t) => t.delete(id));
export async function listar(usuario) {
  const todos = await op('readonly', (t) => t.getAll());
  return todos.filter((i) => !i.usuario || i.usuario === usuario).sort((a, b) => (a.guardado < b.guardado ? -1 : 1));
}

/** Pasa a la cola nueva lo que haya quedado de la versión anterior (localStorage). */
export async function migrarAnteriores() {
  let viejos;
  try { viejos = JSON.parse(localStorage.getItem(STORAGE_KEYS.PENDING) || '[]'); } catch { return; }
  if (!Array.isArray(viejos) || !viejos.length) return;
  for (const v of viejos) {
    if (!v?.datos) continue;
    v.cliente_id ||= crypto.randomUUID();
    localStorage.setItem(STORAGE_KEYS.PENDING, JSON.stringify(viejos)); // mismo id si se interrumpe
    await agregar({ cliente_id: v.cliente_id, usuario: null, guardado: v.queuedAt || new Date().toISOString(), datos: v.datos, fotos: [] });
  }
  localStorage.removeItem(STORAGE_KEYS.PENDING);
}
