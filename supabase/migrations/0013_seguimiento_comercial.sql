-- =====================================================================
-- 0013 · Seguimiento comercial
--   · metas_comerciales       → meta de venta por asesora y mes (S/ sin IGV)
--   · seguimientos            → cada contacto con el cliente por una cotización
--   · cotizaciones.fecha_respuesta → día en que se marcó aceptada o rechazada (automático)
--   · registrar_seguimiento() → guarda el contacto y, si hubo respuesta, cambia el estado
-- Permisos: todos los puestos leen; las metas las define gerencia o administración;
-- los seguimientos los registra gerencia, administración o comercial.
-- Se puede ejecutar más de una vez. Requiere 0001–0011.
-- =====================================================================

create table if not exists public.metas_comerciales (
  asesor      text not null check (btrim(asesor) <> ''),
  anio        int  not null check (anio between 2015 and 2100),
  mes         int  not null check (mes between 1 and 12),
  monto       numeric(14,2) not null check (monto >= 0),
  updated_at  timestamptz not null default now(),
  primary key (asesor, anio, mes)
);

create table if not exists public.seguimientos (
  id             uuid primary key default gen_random_uuid(),
  cotizacion_id  uuid not null references public.cotizaciones(id) on delete cascade,
  fecha          date not null default (now() at time zone 'America/Lima')::date,
  medio          text not null check (medio in ('LLAMADA','WHATSAPP','CORREO','VISITA','OTRO')),
  nota           text,
  proximo        date,                    -- cuándo volver a contactar
  resultado      text not null default 'PENDIENTE' check (resultado in ('PENDIENTE','ACEPTADO','RECHAZADO')),
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid()
);
create index if not exists seguimientos_cot_idx on public.seguimientos (cotizacion_id, fecha desc);

-- Fecha de respuesta: se llena sola al aceptar o rechazar desde cualquier pantalla
alter table public.cotizaciones add column if not exists fecha_respuesta date;
create or replace function public.tg_fecha_respuesta()
returns trigger language plpgsql as $$
begin
  -- Si ya viene una fecha (la real, indicada en el seguimiento) se respeta
  if new.estado is distinct from old.estado and new.fecha_respuesta is not distinct from old.fecha_respuesta then
    new.fecha_respuesta := case when new.estado in ('ACEPTADO','RECHAZADO') then (now() at time zone 'America/Lima')::date
                                when new.estado = 'REEMPLAZADA' then old.fecha_respuesta end;
  end if;
  return new;
end $$;
drop trigger if exists cotizaciones_respuesta on public.cotizaciones;
create trigger cotizaciones_respuesta before update of estado on public.cotizaciones
for each row execute function public.tg_fecha_respuesta();

-- Seguridad
alter table public.metas_comerciales enable row level security;
alter table public.seguimientos      enable row level security;
drop policy if exists metas_leer on public.metas_comerciales;
drop policy if exists metas_escribir on public.metas_comerciales;
drop policy if exists seguimientos_leer on public.seguimientos;
drop policy if exists seguimientos_escribir on public.seguimientos;
create policy metas_leer on public.metas_comerciales for select to authenticated using (public.mi_rol() is not null);
create policy metas_escribir on public.metas_comerciales for all to authenticated
  using (public.mi_rol() in ('gerencia','administracion')) with check (public.mi_rol() in ('gerencia','administracion'));
create policy seguimientos_leer on public.seguimientos for select to authenticated using (public.mi_rol() is not null);
create policy seguimientos_escribir on public.seguimientos for all to authenticated
  using (public.puede_editar_comercial()) with check (public.puede_editar_comercial());
revoke all on public.metas_comerciales, public.seguimientos from anon;
grant select, insert, update, delete on public.metas_comerciales, public.seguimientos to authenticated;

create or replace function public.registrar_seguimiento(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_cot uuid := (p->>'cotizacion_id')::uuid;
  v_res text := coalesce(nullif(p->>'resultado',''), 'PENDIENTE');
  v_mot text := nullif(btrim(p->>'motivo_rechazo'), '');
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_fec date := coalesce(nullif(p->>'fecha','')::date, v_hoy);   -- día del contacto o de la respuesta
  v_cre date;
  v_est text;
  v_id  uuid;
begin
  if not public.puede_editar_comercial() then raise exception 'No tienes permiso para registrar seguimientos'; end if;
  select estado, fecha into v_est, v_cre from public.cotizaciones where id = v_cot for update;
  if v_est is null then raise exception 'No se encontró la cotización'; end if;
  if v_est not in ('ENVIADO','EN PROCESO') then raise exception 'La cotización ya fue respondida (%)', lower(v_est); end if;
  if v_res = 'RECHAZADO' and v_mot is null then raise exception 'Indica el motivo del rechazo'; end if;

  if v_fec > v_hoy or v_fec < v_cre then raise exception 'La fecha debe estar entre la de la cotización y hoy'; end if;

  insert into public.seguimientos (cotizacion_id, fecha, medio, nota, proximo, resultado)
  values (v_cot, v_fec, p->>'medio', nullif(btrim(p->>'nota'),''), case when v_res = 'PENDIENTE' then nullif(p->>'proximo','')::date end, v_res)
  returning id into v_id;

  if v_res = 'ACEPTADO' then
    update public.cotizaciones set estado = 'ACEPTADO', fecha_respuesta = v_fec, estado_pago = coalesce(estado_pago, 'PENDIENTE DE FACTURACIÓN') where id = v_cot;
  elsif v_res = 'RECHAZADO' then
    update public.cotizaciones set estado = 'RECHAZADO', fecha_respuesta = v_fec, motivo_rechazo = v_mot, estado_pago = 'RECHAZADO' where id = v_cot;
  end if;
  return v_id;
end $$;
revoke all on function public.registrar_seguimiento(jsonb) from public, anon;
grant execute on function public.registrar_seguimiento(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- Comprobación
select count(*) filter (where estado in ('ENVIADO','EN PROCESO')) as sin_respuesta,
       count(*) filter (where estado = 'RECHAZADO' and motivo_rechazo is null) as rechazadas_sin_motivo
from public.cotizaciones;
