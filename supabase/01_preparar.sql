-- =====================================================================
-- Viajes UGR v4 · PASO 1 de 2: PREPARAR
-- Ejecutar completo en Supabase > SQL Editor > Run.
--   · Solo AGREGA cosas: la versión anterior de la app sigue funcionando.
--   · Todo va en una transacción: si algo falla, no queda nada a medias.
--   · Se puede ejecutar más de una vez sin problema.
-- Antes: Actions > "Respaldo semanal de la base de datos" > Run workflow.
-- =====================================================================
begin;

-- ------------------------------ 1. Usuarios y roles ------------------------------
create table if not exists public.perfiles (
  id        uuid primary key references auth.users (id) on delete cascade,
  correo    text not null,
  nombre    text not null default '',
  rol       text not null default 'lector' check (rol in ('admin', 'editor', 'lector')),
  activo    boolean not null default false,
  creado_en timestamptz not null default now()
);

-- Rol del usuario conectado (null = sin sesión, sin perfil o inactivo).
create or replace function public.rol_actual() returns text
language sql stable security definer set search_path = '' as $$
  select p.rol from public.perfiles p where p.id = auth.uid() and p.activo
$$;
revoke all on function public.rol_actual() from public;
grant execute on function public.rol_actual() to anon, authenticated, service_role;

-- Todo usuario nuevo nace INACTIVO: no ve nada hasta que un administrador lo active.
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfiles (id, correo, nombre)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'nombre', ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists viajes_crear_perfil on auth.users;
create trigger viajes_crear_perfil after insert on auth.users
  for each row execute function public.crear_perfil();

insert into public.perfiles (id, correo)
select id, coalesce(email, '') from auth.users on conflict (id) do nothing;

-- Nunca puede quedar el sistema sin un administrador activo.
create or replace function public.proteger_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.rol = 'admin' and old.activo and not (new.rol = 'admin' and new.activo)
     and not exists (select 1 from public.perfiles where rol = 'admin' and activo and id <> old.id) then
    raise exception 'Debe quedar al menos un administrador activo' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists viajes_proteger_admin on public.perfiles;
create trigger viajes_proteger_admin before update on public.perfiles
  for each row execute function public.proteger_admin();

alter table public.perfiles enable row level security;
revoke all on public.perfiles from anon, authenticated;
grant select on public.perfiles to authenticated;
grant update (nombre, rol, activo) on public.perfiles to authenticated;
drop policy if exists v4_perfiles_ver on public.perfiles;
create policy v4_perfiles_ver on public.perfiles for select to authenticated
  using (id = (select auth.uid()) or (select public.rol_actual()) = 'admin');
drop policy if exists v4_perfiles_admin on public.perfiles;
create policy v4_perfiles_admin on public.perfiles for update to authenticated
  using ((select public.rol_actual()) = 'admin') with check ((select public.rol_actual()) = 'admin');

-- ------------------------------ 2. Columnas nuevas ------------------------------
drop trigger if exists viajes_antes on public.actividades1;
drop trigger if exists viajes_historial on public.actividades1;

alter table public.actividades1
  add column if not exists cliente_id      uuid,         -- evita duplicados al sincronizar
  add column if not exists version         integer not null default 1,
  add column if not exists creado_por      uuid,
  add column if not exists actualizado_en  timestamptz,
  add column if not exists eliminado_en    timestamptz,  -- papelera
  add column if not exists eliminado_por   uuid,
  add column if not exists estado_viatico  text,
  add column if not exists fecha_solicitud date,
  add column if not exists fecha_aprobacion date,
  add column if not exists fecha_cobro     date,
  add column if not exists fecha_rendicion date;

create unique index if not exists uq_actividades1_cliente_id on public.actividades1 (cliente_id);
create index if not exists idx_actividades1_fecha_desde on public.actividades1 (fecha_desde desc, id);
create index if not exists idx_actividades1_estado_viatico on public.actividades1 (estado_viatico) where eliminado_en is null;

-- Datos existentes: Sí -> Cobrado · No con monto -> Pendiente · No sin monto -> No corresponde.
update public.actividades1 set estado_viatico = case
    when viatico = 'Sí' then 'Cobrado'
    when coalesce(monto, 0) > 0 then 'Pendiente'
    else 'No corresponde' end
where estado_viatico is null;

alter table public.actividades1 drop constraint if exists chk_estado_viatico;
alter table public.actividades1 add constraint chk_estado_viatico
  check (estado_viatico in ('No corresponde', 'Pendiente', 'Solicitado', 'Aprobado', 'Cobrado', 'Rendido'));

-- ------------------------------ 3. Reglas automáticas ------------------------------
create or replace function public.actividades_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  hoy   date := (now() at time zone 'America/Asuncion')::date;
  orden int;
  nuevo boolean := tg_op = 'INSERT';
begin
  if nuevo then
    new.version := 1;
    new.creado_por := auth.uid();
    new.eliminado_en := null;
    new.eliminado_por := null;
    if new.estado_viatico is null then
      new.estado_viatico := case when new.viatico = 'Sí' then 'Cobrado' else 'Pendiente' end;
      if new.viatico is distinct from 'Sí' and coalesce(new.monto, 0) = 0 then new.estado_viatico := 'No corresponde'; end if;
    end if;
  else
    new.version := old.version + 1;
    new.creado_por := old.creado_por;
    new.created_at := old.created_at;
    new.cliente_id := old.cliente_id;
    -- La versión anterior de la app solo conoce "viatico" (Sí/No)
    if new.estado_viatico is not distinct from old.estado_viatico and new.viatico is distinct from old.viatico then
      new.estado_viatico := case when new.viatico = 'Sí' then 'Cobrado' else 'Pendiente' end;
    end if;
    if new.eliminado_en is not null and old.eliminado_en is null then
      new.eliminado_en := now(); new.eliminado_por := auth.uid();
    elsif new.eliminado_en is null then
      new.eliminado_por := null;
    else
      new.eliminado_en := old.eliminado_en; new.eliminado_por := old.eliminado_por;
    end if;
  end if;

  if new.estado_viatico = 'No corresponde' and coalesce(new.monto, 0) > 0 then new.estado_viatico := 'Pendiente'; end if;
  new.viatico := case when new.estado_viatico in ('Cobrado', 'Rendido') then 'Sí' else 'No' end;
  new.actualizado_en := now();

  -- Fecha de cada etapa: se anota al avanzar y se borra si se retrocede.
  if nuevo or new.estado_viatico is distinct from old.estado_viatico then
    orden := array_position(array['Solicitado', 'Aprobado', 'Cobrado', 'Rendido'], new.estado_viatico);
    orden := coalesce(orden, 0);
    if orden = 1 then new.fecha_solicitud  := coalesce(new.fecha_solicitud, hoy);  end if;
    if orden = 2 then new.fecha_aprobacion := coalesce(new.fecha_aprobacion, hoy); end if;
    if orden = 3 then new.fecha_cobro      := coalesce(new.fecha_cobro, hoy);      end if;
    if orden = 4 then new.fecha_rendicion  := coalesce(new.fecha_rendicion, hoy);  end if;
    if orden < 1 then new.fecha_solicitud  := null; end if;
    if orden < 2 then new.fecha_aprobacion := null; end if;
    if orden < 3 then new.fecha_cobro      := null; end if;
    if orden < 4 then new.fecha_rendicion  := null; end if;
  end if;

  -- Validaciones: solo sobre lo que se carga o cambia, para no trabar registros históricos.
  if (nuevo or new.fecha_desde is distinct from old.fecha_desde or new.fecha_hasta is distinct from old.fecha_hasta)
     and new.fecha_hasta < new.fecha_desde then
    raise exception 'La fecha hasta es anterior a la fecha desde' using errcode = '23514';
  end if;
  if (nuevo or new.km_inicial is distinct from old.km_inicial or new.km_final is distinct from old.km_final)
     and new.km_inicial > 0 and new.km_final > 0 and new.km_final < new.km_inicial then
    raise exception 'El km final es menor que el km inicial' using errcode = '23514';
  end if;
  if (nuevo or new.monto is distinct from old.monto) and new.monto < 0 then
    raise exception 'El monto no puede ser negativo' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger viajes_antes before insert or update on public.actividades1
  for each row execute function public.actividades_antes();

-- ------------------------------ 4. Historial de cambios ------------------------------
create table if not exists public.historial (
  id          bigint generated always as identity primary key,
  registro_id text not null,
  accion      text not null,
  usuario_id  uuid,
  usuario     text not null default 'sistema',
  cuando      timestamptz not null default now(),
  cambios     jsonb not null default '{}'
);
create index if not exists idx_historial_registro on public.historial (registro_id, cuando desc);

create or replace function public.actividades_historial() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  b jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  dif jsonb;
  acc text;
  quien text;
begin
  select coalesce(jsonb_object_agg(k, jsonb_build_array(a -> k, b -> k)), '{}'::jsonb) into dif
  from (select jsonb_object_keys(a || b) as k) t
  where a -> k is distinct from b -> k
    and not (tg_op = 'INSERT' and coalesce(b -> k, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb))
    and k not in ('version', 'actualizado_en', 'eliminado_por', 'cliente_id', 'creado_por');
  acc := case
    when tg_op = 'INSERT' then 'crear'
    when tg_op = 'DELETE' then 'borrar'
    when dif ? 'eliminado_en' and b ->> 'eliminado_en' is not null then 'papelera'
    when dif ? 'eliminado_en' then 'restaurar'
    else 'editar' end;
  if tg_op = 'UPDATE' and dif = '{}'::jsonb then return null; end if;
  select coalesce(nullif(p.nombre, ''), p.correo) into quien from public.perfiles p where p.id = auth.uid();
  insert into public.historial (registro_id, accion, usuario_id, usuario, cambios)
  values (coalesce(b ->> 'id', a ->> 'id'), acc, auth.uid(), coalesce(quien, 'sin identificar'), dif);
  return null;
end $$;
create trigger viajes_historial after insert or update or delete on public.actividades1
  for each row execute function public.actividades_historial();

alter table public.historial enable row level security;
revoke all on public.historial from anon, authenticated;
grant select on public.historial to authenticated;
drop policy if exists v4_historial_ver on public.historial;
create policy v4_historial_ver on public.historial for select to authenticated
  using ((select public.rol_actual()) is not null);

-- ------------------------------ 5. Permisos por rol ------------------------------
-- lector: consulta · editor: carga, edita y usa la papelera · admin: además borra definitivamente.
grant select, insert, update, delete on public.actividades1 to authenticated;
drop policy if exists v4_ver on public.actividades1;
create policy v4_ver on public.actividades1 for select to authenticated
  using ((select public.rol_actual()) is not null);
drop policy if exists v4_crear on public.actividades1;
create policy v4_crear on public.actividades1 for insert to authenticated
  with check ((select public.rol_actual()) in ('admin', 'editor'));
drop policy if exists v4_editar on public.actividades1;
create policy v4_editar on public.actividades1 for update to authenticated
  using ((select public.rol_actual()) in ('admin', 'editor'))
  with check ((select public.rol_actual()) in ('admin', 'editor'));
drop policy if exists v4_borrar on public.actividades1;
create policy v4_borrar on public.actividades1 for delete to authenticated
  using ((select public.rol_actual()) = 'admin');

drop policy if exists v4_fotos_ver on storage.objects;
create policy v4_fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'actividades-images' and (select public.rol_actual()) is not null);
drop policy if exists v4_fotos_subir on storage.objects;
create policy v4_fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'actividades-images' and (select public.rol_actual()) in ('admin', 'editor'));
drop policy if exists v4_fotos_borrar on storage.objects;
create policy v4_fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'actividades-images' and (select public.rol_actual()) = 'admin');

-- ------------------------------ 6. Latido (evita la pausa) ------------------------------
-- Única función abierta al público: anota la hora en una sola fila. No muestra datos.
create table if not exists public.latidos (
  id smallint primary key default 1 check (id = 1),
  ultimo timestamptz not null default now(),
  total bigint not null default 0
);
alter table public.latidos enable row level security;
revoke all on public.latidos from anon, authenticated;
create or replace function public.latido() returns timestamptz
language sql volatile security definer set search_path = '' as $$
  insert into public.latidos as l (id, ultimo, total) values (1, now(), 1)
  on conflict (id) do update set ultimo = now(), total = l.total + 1
  returning ultimo
$$;
revoke all on function public.latido() from public;
grant execute on function public.latido() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;

select 'PASO 1 LISTO' as resultado,
       (select count(*) from public.actividades1) as registros,
       (select count(*) from public.perfiles) as usuarios;
