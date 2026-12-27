/** Inicio de sesión, recuperación de contraseña y rol del usuario (la base de datos es quien aplica los permisos). */
import { CONFIG, STORAGE_KEYS } from '../config.js';
import { escapeHtml as esc } from '../utils/dom.js';
import { getState } from './store.js';

let client = null;
let saliendo = false;
// Se lee antes de crear el cliente, que limpia la dirección al procesar el enlace.
const enlace = new URLSearchParams(location.hash.replace(/^#\/?/, ''));

export const puedeEditar = () => ['admin', 'editor'].includes(getState().perfil?.rol);
export const esAdmin = () => getState().perfil?.rol === 'admin';
export const ROLES = { admin: 'Administrador', editor: 'Editor', lector: 'Solo consulta' };

const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

function mensaje(error) {
  const m = String(error?.message || '').toLowerCase();
  const c = error?.code || '';
  if (m.includes('invalid login')) return 'Correo o contraseña incorrectos.';
  if (m.includes('not confirmed')) return 'El correo aún no fue confirmado. Pida al administrador que lo confirme.';
  if (c.includes('rate_limit') || error?.status === 429) return 'Demasiados intentos. Espere unos minutos.';
  if (c === 'weak_password' || m.includes('at least')) return 'La contraseña es demasiado corta o fácil de adivinar.';
  if (c === 'same_password') return 'La contraseña nueva debe ser distinta de la anterior.';
  if (m.includes('fetch') || m.includes('network') || error?.status === 0) return 'No se pudo conectar. Verifique su internet; si continúa, la base puede estar pausada.';
  return error?.message || 'Ocurrió un error. Intente de nuevo.';
}

/* ------------------------------ Pantalla ------------------------------ */

function pantalla({ titulo, texto = '', campos = '', boton, enlaces = '', aviso = '', tono = 'error' }, alEnviar) {
  const root = document.getElementById('login-root');
  root.hidden = false;
  document.getElementById('app').hidden = true;
  root.innerHTML = `<form class="login-card" novalidate>
    <div class="login-marca"><div class="sb-logo" aria-hidden="true"><i class="fa-solid fa-route"></i></div><div><strong>${esc(CONFIG.APP_NAME)}</strong><span>Viajes y viáticos · UGR-MAG</span></div></div>
    <h1>${esc(titulo)}</h1>${texto ? `<p class="muted">${esc(texto)}</p>` : ''}
    ${campos}
    <p class="login-aviso ${tono}" role="alert" ${aviso ? '' : 'hidden'}>${esc(aviso)}</p>
    ${boton ? `<button type="submit" class="btn btn-primary">${esc(boton)}</button>` : ''}${enlaces}</form>`;
  const form = root.firstElementChild;
  const avisar = (t, tipo = 'error') => { const p = form.querySelector('.login-aviso'); p.textContent = t; p.className = `login-aviso ${tipo}`; p.hidden = !t; };
  form.querySelector('input')?.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = form.querySelector('[type=submit]');
    if (!b || b.disabled) return;
    b.disabled = true; avisar('');
    try { await alEnviar?.(form, avisar); } catch (err) { avisar(mensaje(err)); } finally { b.disabled = false; }
  });
  return form;
}
const campo = (id, label, tipo, auto) => `<div class="ffield"><label for="l-${id}">${label}</label><input id="l-${id}" name="${id}" type="${tipo}" autocomplete="${auto}" required></div>`;
const cerrarPantalla = () => { const r = document.getElementById('login-root'); r.hidden = true; r.innerHTML = ''; document.getElementById('app').hidden = false; };

function pedirIngreso(aviso = '') {
  return new Promise((ok) => {
    const form = pantalla({
      titulo: 'Iniciar sesión', aviso, boton: 'Ingresar',
      campos: campo('correo', 'Correo', 'email', 'username') + campo('clave', 'Contraseña', 'password', 'current-password'),
      enlaces: '<button type="button" class="btn btn-link" data-olvido>Olvidé mi contraseña</button>',
    }, async (f, avisar) => {
      const email = f.elements.correo.value.trim();
      const password = f.elements.clave.value;
      if (!email || !password) { avisar('Complete el correo y la contraseña.'); return; }
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      ok(data.session);
    });
    form.querySelector('[data-olvido]').addEventListener('click', () => {
      const f2 = pantalla({
        titulo: 'Recuperar contraseña', texto: 'Le enviaremos un enlace para crear una nueva.', boton: 'Enviar enlace',
        campos: campo('correo', 'Correo', 'email', 'username'), enlaces: '<button type="button" class="btn btn-link" data-volver>Volver</button>',
      }, async (f, avisar) => {
        const { error } = await client.auth.resetPasswordForEmail(f.elements.correo.value.trim(), { redirectTo: location.origin + location.pathname });
        if (error) throw error;
        avisar('Si el correo está registrado, recibirá el enlace en unos minutos.', 'ok');
      });
      f2.querySelector('[data-volver]').addEventListener('click', () => pedirIngreso().then(ok));
    });
  });
}

function pedirClaveNueva() {
  return new Promise((ok) => {
    pantalla({
      titulo: 'Crear contraseña', texto: 'Mínimo 10 caracteres.', boton: 'Guardar contraseña',
      campos: campo('c1', 'Contraseña nueva', 'password', 'new-password') + campo('c2', 'Repetir contraseña', 'password', 'new-password'),
    }, async (f, avisar) => {
      const a = f.elements.c1.value;
      if (a.length < 10) { avisar('Use al menos 10 caracteres.'); return; }
      if (a !== f.elements.c2.value) { avisar('Las contraseñas no coinciden.'); return; }
      const { error } = await client.auth.updateUser({ password: a });
      if (error) throw error;
      ok();
    });
  });
}

/** Queda en pantalla hasta que se resuelva (por ejemplo, cuenta sin activar). */
const detener = (titulo, texto) => new Promise(() => {
  const f = pantalla({ titulo, texto, enlaces: '<button type="button" class="btn btn-primary" data-r>Reintentar</button><button type="button" class="btn btn-link" data-s>Cerrar sesión</button>' });
  f.querySelector('[data-r]').addEventListener('click', () => location.reload());
  f.querySelector('[data-s]').addEventListener('click', () => cerrarSesion());
});

/* ------------------------------ Flujo ------------------------------ */

/** Devuelve el perfil activo; mientras tanto muestra la pantalla que corresponda. */
export async function iniciarSesion(c) {
  client = c;
  const guardada = leer(STORAGE_KEYS.AUTH);
  const perfilLocal = leer(STORAGE_KEYS.PERFIL);
  const localValido = guardada?.user?.id && perfilLocal?.id === guardada.user.id ? perfilLocal : null;
  if (!navigator.onLine && localValido) return localValido;

  let { data: { session } } = await client.auth.getSession();
  if (!session) {
    const vencido = enlace.get('error_code') ? 'El enlace venció o ya fue usado. Pida uno nuevo con “Olvidé mi contraseña”.' : '';
    session = await pedirIngreso(vencido);
  } else if (['recovery', 'invite'].includes(enlace.get('type'))) await pedirClaveNueva();

  const { data, error } = await client.from('perfiles').select('id,correo,nombre,rol,activo').eq('id', session.user.id).maybeSingle();
  if (error) {
    const falta = ['PGRST205', '42P01', 'PGRST202'].includes(error.code);
    if (falta) await detener('Falta preparar la base de datos', 'Ejecute supabase/01_preparar.sql en Supabase y vuelva a intentar.');
    if (localValido) { cerrarPantalla(); return localValido; } // red inestable: se trabaja con lo ya conocido
    await detener('No se pudo verificar su cuenta', mensaje(error));
  }
  if (!data?.activo) {
    localStorage.removeItem(STORAGE_KEYS.PERFIL);
    await detener('Cuenta pendiente de activación', `Pida a un administrador que active ${session.user.email}.`);
  }
  localStorage.setItem(STORAGE_KEYS.PERFIL, JSON.stringify(data));
  cerrarPantalla();
  return data;
}

export function vigilarSesion() {
  client?.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT' && !saliendo) location.reload(); });
}

export async function cambiarClave(password) {
  const { error } = await client.auth.updateUser({ password });
  if (error) throw new Error(mensaje(error));
}

export async function cerrarSesion() {
  saliendo = true;
  try { await client?.auth.signOut({ scope: 'local' }); } catch { /* sin conexión: se borra igual del dispositivo */ }
  [STORAGE_KEYS.AUTH, STORAGE_KEYS.PERFIL, STORAGE_KEYS.QUERY].forEach((k) => localStorage.removeItem(k));
  location.replace(location.pathname);
}
