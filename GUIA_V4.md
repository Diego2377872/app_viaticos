# Viajes UGR v4 · Guía de instalación

Siga los pasos **en orden**. Hasta el paso 5 la versión actual sigue funcionando igual.
Las claves privadas y contraseñas se cargan solo en Supabase o GitHub, nunca por chat ni en el código.

## 1. Respaldo previo
GitHub → `app_viaticos` → **Actions → Respaldo semanal de la base de datos → Run workflow**. Espere el tilde verde.

## 2. Preparar la base
Supabase → **SQL Editor** → pegue todo `supabase/01_preparar.sql` → **Run**. Debe mostrar `PASO 1 LISTO`.
Solo agrega cosas. Los viáticos existentes quedan así: *Sí* → Cobrado, *No* con monto → Pendiente, *No* sin monto → No corresponde.

## 3. Su usuario
1. Supabase → **Authentication → Users → Add user → Create new user**: su correo, una contraseña y *Auto Confirm User*.
2. En **SQL Editor**, ejecute `supabase/02_hacerme_admin.sql` con su correo. Debe mostrar una fila.
3. En la configuración de **Authentication**, desactive el registro de usuarios nuevos (*Allow new users to sign up*).
4. En **Authentication → URL Configuration**, ponga como *Site URL* `https://diego2377872.github.io/app_viaticos/` y agréguela también en *Redirect URLs*.

## 4. Clave privada para el respaldo
1. Supabase → **Project Settings → API Keys**: copie la clave `service_role` (o una *secret key*).
2. GitHub → `app_viaticos` → **Settings → Secrets and variables → Actions → New repository secret**.
   Nombre: `SUPABASE_SERVICE_ROLE_KEY`. Pegue la clave y guarde.

Esa clave salta todos los permisos: no debe aparecer en ningún otro lugar.

## 5. Publicar
Pase la rama `mejoras-v4` a `main` (o suba los archivos del ZIP). En unos minutos abra la app,
recargue y **compruebe que puede iniciar sesión y ver sus registros**.

## 6. Cerrar el acceso público  ← el paso que protege los datos
Solo cuando el paso 5 funcionó: ejecute `supabase/03_cerrar_acceso.sql`. Las tres columnas deben decir `true`.
Hasta ejecutarlo, los datos siguen abiertos.

## 7. Comprobar
- **Actions → Mantener Supabase Activo → Run workflow**: tilde verde.
- **Actions → Respaldo semanal → Run workflow**: tilde verde.
- Abra la app en una ventana privada: debe pedir usuario y contraseña.

## 8. Segundo latido (recomendado)
Por si GitHub falla, cree una tarea diaria en un servicio como cron-job.org:
- **URL:** `https://jmyioejtexnzvdrimepp.supabase.co/rest/v1/rpc/latido` · **Método:** `POST` · **Cuerpo:** `{}`
- **Cabeceras:** `Content-Type: application/json` y `apikey:` con el valor de `SUPABASE_ANON_KEY` que está en `js/config.js` (es la pública).
- Active el aviso por correo si falla.

Esto reduce mucho el riesgo de pausa, pero en el plan gratuito Supabase no lo garantiza; solo un plan pago la elimina.

## Agregar personas
Cree el usuario como en el paso 3.1. Luego, en la app: **Configuración → Usuarios**, elija el rol y marque *Activo*.

| Rol | Puede |
|---|---|
| Solo consulta | Ver, exportar y sacar PDF |
| Editor | Además cargar, editar, avanzar etapas, enviar a la papelera y restaurar |
| Administrador | Además borrar definitivamente y administrar usuarios |

El correo gratuito de Supabase puede no llegar a personas ajenas al proyecto. Si alguien olvida su contraseña
y no recibe el enlace, cámbiela desde Supabase → Authentication → Users.

## Si algo falla
- **“Falta preparar la base de datos”**: no se ejecutó el paso 2.
- **“Cuenta pendiente de activación”**: falta el paso 3.2 o activar al usuario en Configuración.
- **Llega un aviso “La base de datos no responde”**: el proyecto está pausado; tóquele *Resume project* en Supabase.
- **El respaldo falla con “0 registros”**: el secreto del paso 4 no es la clave privada.
