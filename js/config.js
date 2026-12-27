/**
 * Configuración central de la plataforma.
 *
 * La clave "anon" de Supabase es pública por diseño (se ejecuta en el navegador).
 * La protección real de los datos depende de las políticas RLS de la base de datos
 * (ver supabase/ y GUIA_V4.md).
 */
export const CONFIG = Object.freeze({
  APP_NAME: 'Viajes UGR',
  APP_VERSION: '4.0.0',
  SUPABASE_URL: 'https://jmyioejtexnzvdrimepp.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpteWlvZWp0ZXhuenZkcmltZXBwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA3NDI2NTUsImV4cCI6MjA4NjMxODY1NX0.ylaKDxa2bBqASroFO5JefLDVIDKhfX-hkBOAc1zYWBU',
  SUPABASE_JS_URL: 'vendor/supabase-2.121.0.js',
  CHART_JS_URL: 'vendor/chart-4.4.1.js',
  XLSX_URL: 'vendor/xlsx-0.18.5.js',
  JSPDF_URL: 'vendor/jspdf-4.2.1.js',
  AUTOTABLE_URL: 'vendor/jspdf-autotable-5.0.9.js',
  TABLE: 'actividades1',
  BUCKET: 'actividades-images',
  COUNT_MODE: 'exact',          // 'exact' | 'planned' | 'estimated' (usar 'planned' con >500k filas)
  BATCH_SIZE: 1000,             // límite por solicitud de PostgREST (max-rows por defecto en Supabase)
  CACHE_TTL_MS: 60000,
  DISTINCT_TTL_MS: 300000,
  DISTINCT_MAX_ROWS: 5000,
  MAX_IMAGES: 3,
  MAX_IMAGE_MB: 2,
  PAGE_SIZES: [10, 25, 50, 100, 250],
  DEFAULT_PAGE_SIZE: 25,
  SEARCH_DEBOUNCE_MS: 300,
  DEMO_MAX_ROWS: 500000,
  ENLACE_FOTO_SEG: 4 * 3600,    // vigencia de los enlaces a las fotos
  DIAS_ALERTA: 30,              // demora a partir de la cual un viático se marca en rojo
  PDF_MAX_FILAS: 2000,
});

export const STORAGE_KEYS = Object.freeze({
  PREFS: 'viaticos.prefs.v3',
  QUERY: 'viaticos.lastQuery.v3',
  PENDING: 'pendientes',        // compatible con la versión anterior
  LEGACY_THEME: 'tema',
  AUTH: 'viaticos.auth.v4',
  PERFIL: 'viaticos.perfil.v4',
});

export const ANIO_ACTUAL = new Date().getFullYear();

/** Etapas del viático. La base deriva de aquí el campo "viatico" (Sí = Cobrado o Rendido). */
export const ESTADOS_VIATICO = ['No corresponde', 'Pendiente', 'Solicitado', 'Aprobado', 'Cobrado', 'Rendido'];
export const FECHA_ETAPA = { Solicitado: 'fecha_solicitud', Aprobado: 'fecha_aprobacion', Cobrado: 'fecha_cobro', Rendido: 'fecha_rendicion' };

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/**
 * Definición declarativa de columnas de la tabla.
 * filter: 'text' (contiene) | 'select' (igual a) | undefined (sin filtro por columna)
 */
export const COLUMNS = Object.freeze([
  { key: 'fecha', label: 'Período', sortField: 'fecha_desde', width: 160, sticky: true, locked: true, type: 'period' },
  { key: 'actividad', label: 'Actividad', width: 300, filter: 'text', type: 'longtext' },
  { key: 'lugar', label: 'Lugar / Institución', width: 190, filter: 'text' },
  { key: 'numero_cuaderno', label: 'N° Cuaderno', width: 130, filter: 'text', type: 'code' },
  { key: 'numero_expediente', label: 'N° Expediente', width: 145, filter: 'text', type: 'code' },
  { key: 'permiso', label: 'Estado del exp.', width: 185, filter: 'select', optionsFrom: 'permisos', type: 'estado' },
  { key: 'km_inicial', label: 'Km inicial', width: 110, type: 'number' },
  { key: 'km_final', label: 'Km final', width: 110, type: 'number' },
  { key: 'km_recorrido', label: 'Km total', width: 110, type: 'number', emphasis: true },
  { key: 'estado_viatico', label: 'Viático', width: 150, filter: 'select', options: ESTADOS_VIATICO, type: 'viatico' },
  { key: 'monto', label: 'Monto (Gs)', width: 140, type: 'money' },
  { key: 'observaciones', label: 'Observaciones', width: 230, filter: 'text', type: 'longtext' },
  { key: 'imagenes', label: 'Evidencia', width: 130, sortable: false, type: 'images' },
  { key: 'created_at', label: 'Creado', width: 150, type: 'datetime', hiddenByDefault: true },
]);
