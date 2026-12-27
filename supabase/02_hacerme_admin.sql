-- Convierte su usuario en administrador.
-- 1) Supabase > Authentication > Users > Add user > Create new user (su correo y una contraseña).
-- 2) Cambie el correo de abajo y ejecute.
update public.perfiles
set rol = 'admin', activo = true, nombre = 'Diego Rodriguez'
where lower(correo) = lower('SU-CORREO@ejemplo.com')
returning correo, nombre, rol, activo;
-- Debe mostrar UNA fila. Si no muestra ninguna, el correo no coincide con el del usuario creado.
