"""Respaldo completo de la tabla actividades1 (Supabase) + imágenes del Storage.

Uso (en GitHub Actions):  python respaldo.py <carpeta_destino>
Variables de entorno: SB_URL, SB_KEY (clave PRIVADA service_role; no se imprimen nunca).
Protección: si la base devuelve 0 registros o muchos menos que el respaldo anterior,
termina con error SIN tocar las copias existentes (FORZAR=1 para aceptarlo igual).
Salida:
  <destino>/AAAA-MM-DD/actividades1.json   copia exacta (todas las columnas)
  <destino>/AAAA-MM-DD/actividades1.csv    para abrir en Excel (UTF-8 con BOM, separador ;)
  <destino>/ultimo/...                     la copia más reciente
  <destino>/imagenes/<ruta del bucket>     fotos adjuntas (solo se descargan las nuevas)
  <destino>/RESUMEN.md                     historial de respaldos
"""
import csv, datetime, hashlib, io, json, os, shutil, sys, time, urllib.error, urllib.parse, urllib.request

URL = os.environ['SB_URL'].rstrip('/')
KEY = os.environ['SB_KEY']
H = {'apikey': KEY, 'Authorization': 'Bearer ' + KEY}
TABLA = 'actividades1'
LOTE = 1000
dest = sys.argv[1]
FORZAR = os.environ.get('FORZAR') == '1'
CAIDA_MAXIMA = 0.10


def get(url, headers=None, intentos=4):
    for i in range(1, intentos + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=60) as r:
                return r.read(), dict(r.headers)
        except Exception as e:  # noqa: BLE001
            definitivo = isinstance(e, urllib.error.HTTPError) and e.code < 500 and e.code != 429
            if i == intentos or definitivo:
                raise
            print(f'  reintento {i} ({type(e).__name__})')
            time.sleep(10 * i)


# 1) Conteo esperado
_, hdr = get(f'{URL}/rest/v1/{TABLA}?select=id&limit=1', {**H, 'Prefer': 'count=exact'})
esperado = int(hdr.get('Content-Range', '*/0').split('/')[-1])

# 2) Descarga paginada y estable (orden por id)
filas, offset = [], 0
while True:
    body, _ = get(f'{URL}/rest/v1/{TABLA}?select=*&order=id.asc&limit={LOTE}&offset={offset}', H)
    lote = json.loads(body)
    filas.extend(lote)
    if len(lote) < LOTE:
        break
    offset += LOTE
if len(filas) != esperado:
    sys.exit(f'::error::Respaldo incompleto: se descargaron {len(filas)} filas y la base informa {esperado}.')
print(f'Filas descargadas: {len(filas)} (coincide con el conteo de la base)')

# Nunca reemplazar un respaldo bueno por uno vacío o recortado
try:
    with open(os.path.join(dest, 'ultimo', f'{TABLA}.json'), encoding='utf-8') as fh:
        previas = len(json.load(fh))
except FileNotFoundError:
    previas = 0
if not FORZAR:
    if not filas:
        sys.exit('::error::La base devolvió 0 registros. Revise que el secreto SUPABASE_SERVICE_ROLE_KEY sea la clave privada (service_role). No se modificó ningún respaldo.')
    if len(filas) < previas * (1 - CAIDA_MAXIMA):
        sys.exit(f'::error::La base tiene {len(filas)} registros y el respaldo anterior {previas}. No se modificó ningún respaldo. Si es correcto, ejecute a mano con "forzar".')

hoy = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d')
carpeta = os.path.join(dest, hoy)
os.makedirs(carpeta, exist_ok=True)

# 3) JSON exacto
js = json.dumps(filas, ensure_ascii=False, indent=1, sort_keys=True)
open(os.path.join(carpeta, f'{TABLA}.json'), 'w', encoding='utf-8').write(js)

# Usuarios e historial de cambios (existen desde la v4)
for extra, orden in (('perfiles', 'id'), ('historial', 'id')):
    datos, off = [], 0
    try:
        while True:
            body, _ = get(f'{URL}/rest/v1/{extra}?select=*&order={orden}.asc&limit={LOTE}&offset={off}', H)
            lote = json.loads(body)
            datos.extend(lote)
            if len(lote) < LOTE:
                break
            off += LOTE
    except urllib.error.HTTPError as e:
        print(f'::warning::No se pudo respaldar {extra} (HTTP {e.code})')
        continue
    with open(os.path.join(carpeta, f'{extra}.json'), 'w', encoding='utf-8') as fh:
        json.dump(datos, fh, ensure_ascii=False, indent=1, sort_keys=True)

# 4) CSV para Excel
cols = sorted({k for f in filas for k in f}) if filas else []
def celda(v):
    if isinstance(v, (list, dict)):
        v = json.dumps(v, ensure_ascii=False)
    v = '' if v is None else str(v)
    return "'" + v if v[:1] in ('=', '+', '-', '@') and not v.lstrip('-').replace('.', '', 1).isdigit() else v
buf = io.StringIO()
w = csv.writer(buf, delimiter=';', lineterminator='\r\n')
w.writerow(cols)
for f in filas:
    w.writerow([celda(f.get(c)) for c in cols])
open(os.path.join(carpeta, f'{TABLA}.csv'), 'w', encoding='utf-8-sig', newline='').write(buf.getvalue())

# 5) Imágenes del Storage (solo las que faltan)
nuevas = errores = 0
raiz = os.path.normpath(os.path.join(dest, 'imagenes'))
for f in filas:
    for u in (f.get('imagenes') or []):
        if '/storage/v1/object/' not in str(u):
            continue
        ruta = urllib.parse.unquote(str(u).split('/storage/v1/object/', 1)[1].split('?')[0])
        ruta = ruta.removeprefix('public/')
        local = os.path.normpath(os.path.join(raiz, ruta))
        if not local.startswith(raiz + os.sep) or os.path.exists(local):
            continue
        try:
            # Ruta con clave: funciona también con el almacenamiento privado
            data, _ = get(f'{URL}/storage/v1/object/{urllib.parse.quote(ruta)}', H)
            os.makedirs(os.path.dirname(local), exist_ok=True)
            open(local, 'wb').write(data)
            nuevas += 1
        except Exception as e:  # noqa: BLE001
            errores += 1
            print(f'::warning::No se pudo descargar una imagen ({type(e).__name__}): {ruta}')
total_img = sum(len(fs) for _, _, fs in os.walk(os.path.join(dest, 'imagenes')))

# 6) Copia "ultimo" y resumen
ultimo = os.path.join(dest, 'ultimo')
shutil.rmtree(ultimo, ignore_errors=True)
shutil.copytree(carpeta, ultimo)
sha = hashlib.sha256(js.encode('utf-8')).hexdigest()[:16]
resumen = os.path.join(dest, 'RESUMEN.md')
if not os.path.exists(resumen):
    open(resumen, 'w', encoding='utf-8').write(
        '# Historial de respaldos\n\n| Fecha (UTC) | Registros | Imágenes nuevas | Imágenes totales | Huella SHA-256 |\n|---|---|---|---|---|\n')
with open(resumen, 'a', encoding='utf-8') as fh:
    fh.write(f'| {hoy} | {len(filas)} | {nuevas} | {total_img} | `{sha}` |\n')
print(f'Respaldo {hoy}: {len(filas)} registros, {nuevas} imágenes nuevas, {errores} errores de imagen, huella {sha}')
