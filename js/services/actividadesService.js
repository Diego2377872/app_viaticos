/**
 * Capa de acceso a datos (Supabase / PostgREST).
 * - Paginación, ordenamiento y filtrado del lado del servidor.
 * - Lectura por lotes para superar el límite de 1000 filas por solicitud.
 * - Caché en memoria con TTL, invalidada por escrituras y eventos Realtime.
 * - Errores normalizados a mensajes comprensibles.
 */
import { CONFIG, ANIO_ACTUAL } from '../config.js';
import { applyFilters, defaultQuery } from './queryModel.js';
import { computeSummary } from '../utils/stats.js';
import { rutaDe, faltanEnlace, guardarEnlace } from '../utils/imagenes.js';

const SUMMARY_COLUMNS = 'fecha_desde,km_recorrido,monto,viatico,permiso,lugar';

export function normalizeError(err) {
  const raw = (err && (err.message || err.error_description || err.details)) || String(err || 'Error desconocido');
  const m = raw.toLowerCase();
  let message = raw;
  if (m.includes('failed to fetch') || m.includes('networkerror') || m.includes('network request failed') || m.includes('load failed')) {
    message = 'No se pudo conectar con el servidor. Verifique su conexión a internet.';
  } else if (m.includes('invalid api key') || m.includes('jwt') || err?.status === 401) {
    message = 'Credenciales de acceso inválidas o expiradas.';
  } else if (m.includes('row-level security') || m.includes('permission denied') || err?.code === '42501') {
    message = 'Operación rechazada por la política de seguridad de la base de datos.';
  } else if (err?.code === 'PGRST116') {
    message = 'El registro no existe o no tiene permisos para modificarlo.';
  } else if (err?.code === '57014' || m.includes('timeout')) {
    message = 'La consulta tardó demasiado. Pruebe con filtros más específicos.';
  } else if (['42703', '42P01', 'PGRST202', 'PGRST204', 'PGRST205'].includes(err?.code)) {
    message = 'La base de datos no está actualizada: ejecute supabase/01_preparar.sql.';
  } else if (err?.code === '23514' && m.includes('check constraint')) {
    message = 'Los datos no cumplen una validación de la base de datos.';
  }
  const e = new Error(message);
  e.cause = err;
  e.red = message.startsWith('No se pudo conectar');
  return e;
}

export function createSupabaseService(client) {
  const T = CONFIG.TABLE;
  const cache = new Map();

  async function cached(key, ttl, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.v;
    const v = await fn();
    cache.set(key, { t: Date.now(), v });
    return v;
  }

  const ordered = (b, q) => {
    const s = q.sort || { field: 'fecha_desde', dir: 'desc' };
    return b.order(s.field, { ascending: s.dir === 'asc', nullsFirst: false }).order('id', { ascending: true });
  };

  async function fetchAll(q, columns = '*', maxRows = Infinity) {
    const out = [];
    const size = CONFIG.BATCH_SIZE;
    for (let from = 0; from < maxRows; from += size) {
      const to = Math.min(from + size, maxRows) - 1;
      let b = client.from(T).select(columns);
      b = ordered(applyFilters(b, q), q).range(from, to);
      const { data, error } = await b;
      if (error) throw normalizeError(error);
      out.push(...(data || []));
      if (!data || data.length < to - from + 1) break;
    }
    return out;
  }

  const uniqSorted = (arr) => [...new Set(arr.map((v) => String(v || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));

  /** Pide enlaces temporales para las fotos de estas filas (las fotos no son públicas). */
  async function firmar(rows) {
    const us = faltanEnlace(rows.flatMap((r) => r.imagenes || []));
    for (let i = 0; i < us.length; i += 200) {
      const lote = us.slice(i, i + 200);
      const { data, error } = await client.storage.from(CONFIG.BUCKET).createSignedUrls(lote.map(rutaDe), CONFIG.ENLACE_FOTO_SEG);
      if (error) { console.warn('[fotos]', error); return; }
      data.forEach((d, k) => { if (d.signedUrl) guardarEnlace(lote[k], d.signedUrl, CONFIG.ENLACE_FOTO_SEG); });
    }
  }

  /** Trae todas las filas de una consulta simple, de a BATCH_SIZE. */
  async function todas(armar) {
    const out = [];
    for (let from = 0; ; from += CONFIG.BATCH_SIZE) {
      const { data, error } = await armar().order('id').range(from, from + CONFIG.BATCH_SIZE - 1);
      if (error) throw normalizeError(error);
      out.push(...data);
      if (data.length < CONFIG.BATCH_SIZE) return out;
    }
  }

  return {
    mode: 'supabase',
    firmar,

    async list(q) {
      return cached(`list:${JSON.stringify(q)}`, CONFIG.CACHE_TTL_MS, async () => {
        const from = (q.page - 1) * q.pageSize;
        let b = client.from(T).select('*', { count: CONFIG.COUNT_MODE });
        b = ordered(applyFilters(b, q), q).range(from, from + q.pageSize - 1);
        const { data, error, count } = await b;
        if (error) throw normalizeError(error);
        await firmar(data || []).catch((e) => console.warn('[fotos]', e));
        return { rows: data || [], total: count ?? (data || []).length };
      });
    },

    async count(q) {
      return cached(`count:${JSON.stringify(q)}`, CONFIG.CACHE_TTL_MS, async () => {
        const b = applyFilters(client.from(T).select('id', { count: CONFIG.COUNT_MODE, head: true }), q);
        const { count, error } = await b;
        if (error) throw normalizeError(error);
        return count || 0;
      });
    },

    fetchAll: (q) => fetchAll(q),

    async summary(q) {
      const key = `sum:${JSON.stringify({ ...q, page: 0, pageSize: 0, sort: null })}`;
      return cached(key, CONFIG.CACHE_TTL_MS, async () => {
        const rows = await fetchAll({ ...q, sort: { field: 'fecha_desde', dir: 'asc' } }, SUMMARY_COLUMNS);
        return computeSummary(rows, q);
      });
    },

    async distinct() {
      return cached('distinct', CONFIG.DISTINCT_TTL_MS, async () => {
        const all = { ...defaultQuery(1), scope: 'todos' };
        const rows = await fetchAll(all, 'permiso,lugar', CONFIG.DISTINCT_MAX_ROWS);
        const { data, error } = await client.from(T).select('fecha_desde')
          .is('eliminado_en', null).not('fecha_desde', 'is', null).order('fecha_desde', { ascending: true }).limit(1);
        if (error) throw normalizeError(error);
        const minYear = data?.[0]?.fecha_desde ? Number(String(data[0].fecha_desde).slice(0, 4)) : ANIO_ACTUAL - 1;
        const years = [];
        for (let y = ANIO_ACTUAL - 1; y >= Math.min(minYear, ANIO_ACTUAL - 1); y -= 1) years.push(y);
        return { permisos: uniqSorted(rows.map((r) => r.permiso)), lugares: uniqSorted(rows.map((r) => r.lugar)), years };
      });
    },

    async create(payload) {
      const { data, error } = await client.from(T).insert([payload]).select().single();
      if (error?.code === '23505' && payload.cliente_id) {
        // Ya había llegado (se cortó la conexión antes de recibir la respuesta): no se duplica.
        const r = await client.from(T).select('*').eq('cliente_id', payload.cliente_id).single();
        if (r.error) throw normalizeError(r.error);
        return r.data;
      }
      if (error) throw normalizeError(error);
      cache.clear();
      return data;
    },

    /** version: la que se tenía al abrir el registro. Si otra persona lo cambió, avisa en vez de pisarlo. */
    async update(id, payload, version) {
      let b = client.from(T).update(payload).eq('id', id);
      if (version != null) b = b.eq('version', version);
      const { data, error } = await b.select();
      if (error) throw normalizeError(error);
      cache.clear();
      if (data.length) return data[0];
      const { data: actual, error: e2 } = await client.from(T).select('*').eq('id', id).maybeSingle();
      if (e2) throw normalizeError(e2);
      if (!actual) throw new Error('El registro ya no existe.');
      if (actual.eliminado_en) throw new Error('El registro fue enviado a la papelera por otra persona.');
      if (version == null || actual.version === version) throw new Error('No tiene permiso para modificar registros.');
      const err = new Error('Otra persona modificó este registro mientras usted lo editaba.');
      err.actual = actual;
      throw err;
    },

    /** Envía a la papelera (si=true) o restaura (si=false). Devuelve cuántos cambió. */
    async papelera(ids, si) {
      let b = client.from(T).update({ eliminado_en: si ? new Date().toISOString() : null }).in('id', ids);
      b = si ? b.is('eliminado_en', null) : b.not('eliminado_en', 'is', null);
      const { data, error } = await b.select('id');
      if (error) throw normalizeError(error);
      cache.clear();
      return data.length;
    },

    listarPapelera: () => todas(() => client.from(T).select('*').not('eliminado_en', 'is', null).order('eliminado_en', { ascending: false })),

    async borrarDefinitivo(r) {
      const { data, error } = await client.from(T).delete().eq('id', r.id).not('eliminado_en', 'is', null).select('id');
      if (error) throw normalizeError(error);
      if (!data.length) throw new Error('Solo un administrador puede borrar definitivamente.');
      cache.clear();
      const rutas = (r.imagenes || []).map(rutaDe).filter(Boolean);
      if (rutas.length) await client.storage.from(CONFIG.BUCKET).remove(rutas);
    },

    /** Viáticos sin cobrar de todos los años + cobrados desde la v4 que faltan rendir. */
    seguimiento: () => todas(() => client.from(T).select('*').is('eliminado_en', null)
      .or('estado_viatico.in.(Pendiente,Solicitado,Aprobado),and(estado_viatico.eq.Cobrado,fecha_cobro.not.is.null)').order('fecha_hasta')),

    async ultimoKm() {
      const { data, error } = await client.from(T).select('km_final,fecha_hasta').is('eliminado_en', null).gt('km_final', 0)
        .order('fecha_hasta', { ascending: false }).order('km_final', { ascending: false }).limit(1);
      if (error) throw normalizeError(error);
      return data[0] || null;
    },

    async historial(id) {
      const { data, error } = await client.from('historial').select('*').eq('registro_id', String(id)).order('id', { ascending: false }).limit(200);
      if (error) throw normalizeError(error);
      return data;
    },

    async usuarios() {
      const { data, error } = await client.from('perfiles').select('*').order('correo');
      if (error) throw normalizeError(error);
      return data;
    },
    async guardarUsuario(id, cambios) {
      const { data, error } = await client.from('perfiles').update(cambios).eq('id', id).select();
      if (error) throw normalizeError(error);
      if (!data.length) throw new Error('No tiene permiso para modificar usuarios.');
      return data[0];
    },

    /** fotos: [{ file, name }]. Falla completa si una no sube: nunca se guarda un registro con fotos perdidas. */
    async uploadImages(fotos) {
      const bucket = client.storage.from(CONFIG.BUCKET);
      const urls = [];
      for (const { file, name } of fotos) {
        const { error } = await bucket.upload(name, file, { contentType: file.type });
        const repetida = error && (String(error.statusCode) === '409' || /exists|duplicate/i.test(error.message));
        if (error && !repetida) { const e = normalizeError(error); e.message = `No se pudo subir la foto. ${e.message}`; throw e; }
        urls.push(bucket.getPublicUrl(name).data.publicUrl);
      }
      return urls;
    },

    subscribe(onChange, onStatus) {
      const ch = client
        .channel(`actividades1-rt-${Math.random().toString(36).slice(2, 8)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: T }, (payload) => {
          cache.clear();
          onChange(payload);
        })
        .subscribe((status) => onStatus(status));
      return () => client.removeChannel(ch);
    },

    invalidate() { cache.clear(); },
  };
}
