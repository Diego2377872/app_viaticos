/** Selecciona la fuente de datos: Supabase (producción) o simulador (?demo=N). Carga diferida. */
import { CONFIG, STORAGE_KEYS } from '../config.js';
import { loadScript } from '../utils/loadScript.js';
import { iniciarSesion } from '../core/sesion.js';

export async function createDataSource() {
  const params = new URLSearchParams(location.search);
  const demo = params.get('demo');
  if (demo !== null) {
    const n = Math.min(Math.max(parseInt(demo, 10) || 5000, 10), CONFIG.DEMO_MAX_ROWS);
    const { createMockService } = await import('./mockService.js');
    return { service: createMockService(n), perfil: { id: 'demo', correo: 'demo', nombre: 'Demostración', rol: 'admin', activo: true } };
  }
  await loadScript(CONFIG.SUPABASE_JS_URL);
  const client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit', storageKey: STORAGE_KEYS.AUTH },
  });
  const perfil = await iniciarSesion(client);
  const { createSupabaseService } = await import('./actividadesService.js');
  return { service: createSupabaseService(client), perfil };
}
