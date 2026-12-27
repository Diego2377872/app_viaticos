/**
 * Fotos: enlaces temporales (el almacenamiento es privado) y compresión en el navegador.
 * En la base se guarda siempre la dirección original; el enlace firmado se obtiene al mostrarla.
 */
import { CONFIG } from '../config.js';

const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const enlaces = new Map(); // dirección original -> { url, vence }

/** Ruta dentro del bucket a partir de la dirección guardada (null si no es del bucket). */
export function rutaDe(u) {
  const m = String(u).split('?')[0].match(new RegExp(`/storage/v1/object/(?:public/|sign/)?${CONFIG.BUCKET}/(.+)$`));
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}
export const urlFoto = (u) => enlaces.get(u)?.url || u;
export function guardarEnlace(u, url, segundos) { enlaces.set(u, { url, vence: Date.now() + segundos * 1000 }); }
/** Enlaces a los que les queda menos de una hora (o que nunca se pidieron). */
export const faltanEnlace = (us) => [...new Set(us)].filter((u) => rutaDe(u) && !((enlaces.get(u)?.vence || 0) > Date.now() + 3600e3));

/** Devuelve el archivo listo para subir; solo reduce las fotos pesadas o de formato no admitido. */
export async function prepararFoto(file) {
  const max = CONFIG.MAX_IMAGE_MB * 1024 * 1024;
  if (!String(file.type).startsWith('image/') || file.type === 'image/svg+xml') throw new Error(`“${file.name}” no es una foto admitida`);
  if (TIPOS.includes(file.type) && file.size <= max) return file;
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`No se pudo leer “${file.name}”. Conviértala a JPG e intente de nuevo.`); }
  for (const [lado, calidad] of [[2000, 0.85], [1600, 0.78], [1200, 0.7]]) {
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', calidad));
    if (blob && blob.size <= max) { bmp.close(); return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' }); }
  }
  bmp.close();
  throw new Error(`No se pudo reducir “${file.name}” a menos de ${CONFIG.MAX_IMAGE_MB} MB`);
}

/** Nombre único y definitivo: si se reintenta la subida, no se crean copias. */
export const nombreFoto = (file) => `${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, '_').slice(-60)}`;
