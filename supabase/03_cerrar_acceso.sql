-- =====================================================================
-- Viajes UGR v4 · PASO 2 de 2: CERRAR EL ACCESO PÚBLICO
-- Ejecutar SOLO cuando la v4 ya está publicada y pudo iniciar sesión en ella.
-- Desde aquí la versión anterior de la app deja de funcionar.
-- =====================================================================
begin;

do $$
declare p record;
begin
  if not exists (select 1 from public.perfiles where rol = 'admin' and activo) then
    raise exception 'No hay ningún administrador activo. Ejecute primero 02_hacerme_admin.sql';
  end if;
  -- Quita toda política anterior de la tabla (quedan solo las de la v4)
  for p in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'actividades1' and policyname not like 'v4\_%' loop
    raise notice 'Política anterior eliminada: %', p.policyname;
    execute format('drop policy %I on public.actividades1', p.policyname);
  end loop;
end $$;

alter table public.actividades1 enable row level security;
revoke all on public.actividades1 from anon;

-- Fotos: carpeta privada, solo imágenes de hasta 2 MB. La regla "restrictive" prevalece sobre
-- cualquier política anterior que haya quedado abierta y no afecta a otras carpetas.
update storage.buckets
set public = false, file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
where id = 'actividades-images';
drop policy if exists v4_fotos_cerrado on storage.objects;
create policy v4_fotos_cerrado on storage.objects as restrictive for all to public
  using (bucket_id <> 'actividades-images' or (select public.rol_actual()) is not null)
  with check (bucket_id <> 'actividades-images' or (select public.rol_actual()) in ('admin', 'editor'));

notify pgrst, 'reload schema';
commit;

-- Comprobación: las tres columnas deben decir "true".
select (select relrowsecurity from pg_class where oid = 'public.actividades1'::regclass) as tabla_protegida,
       not has_table_privilege('anon', 'public.actividades1', 'select') as publico_sin_acceso,
       (select not public from storage.buckets where id = 'actividades-images') as fotos_privadas;
