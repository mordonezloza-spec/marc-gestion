-- =====================================================================
-- 0007 · Ejecución del servicio: costos reales e informe final
--   · ejecucion_costos: cuadro de utilidad con gastos reales por RQ
--       PERSONAL   → fecha, nombre, cargo, costo por día, horas extra
--       MATERIALES → fecha, RUC, comprobante, N°, proveedor, cantidad × costo unitario
--       MAQUINARIA → equipos propios (MARC) o alquilados, cantidad × costo unitario
--       OTROS      → viáticos, envíos, certificados…
--   · informes / informe_dias / informe_fotos: informe final del servicio
--     ejecutado (día por día, con fotos guardadas en Storage, bucket "informes")
-- Permisos: leen y registran gerencia, administración y operaciones.
-- Se puede ejecutar más de una vez. Requiere 0001–0006.
-- =====================================================================

create table if not exists public.ejecucion_costos (
  id              uuid primary key default gen_random_uuid(),
  cotizacion_id   uuid not null references public.cotizaciones(id) on delete cascade,
  rubro           text not null check (rubro in ('PERSONAL','MATERIALES','MAQUINARIA','OTROS')),
  fecha           date,
  descripcion     text not null,          -- persona, material, equipo o concepto
  cargo           text,                   -- solo personal
  ruc             text,
  comprobante     text,                   -- FACTURA, BOLETA, RECIBO, SIN COMPROBANTE…
  numero          text,                   -- N° de comprobante
  proveedor       text,                   -- empresa / proveedor (MARC si es equipo propio)
  cantidad        numeric(12,3) not null default 1,   -- personal: días
  costo_unitario  numeric(14,2) not null default 0,   -- personal: costo por día
  horas_extra     numeric(6,2)  not null default 0,
  costo_he        numeric(14,2) not null default 0,
  monto           numeric(14,2) generated always as (round(cantidad * costo_unitario + costo_he, 2)) stored,
  orden           int not null default 0,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid()
);
create index if not exists ejecucion_costos_cot_idx on public.ejecucion_costos (cotizacion_id, rubro, fecha);

create table if not exists public.informes (
  cotizacion_id  uuid primary key references public.cotizaciones(id) on delete cascade,
  titulo         text,
  introduccion   text,
  cierre         text,
  updated_at     timestamptz not null default now()
);

create table if not exists public.informe_dias (
  id             uuid primary key default gen_random_uuid(),
  cotizacion_id  uuid not null references public.cotizaciones(id) on delete cascade,
  fecha          date,
  descripcion    text,                    -- un punto por línea
  orden          int not null default 0
);
create index if not exists informe_dias_cot_idx on public.informe_dias (cotizacion_id, orden);

create table if not exists public.informe_fotos (
  id             uuid primary key default gen_random_uuid(),
  dia_id         uuid not null references public.informe_dias(id) on delete cascade,
  cotizacion_id  uuid not null references public.cotizaciones(id) on delete cascade,
  ruta           text not null,           -- ruta del archivo en el bucket "informes"
  pie            text,
  orden          int not null default 0
);
create index if not exists informe_fotos_dia_idx on public.informe_fotos (dia_id, orden);

-- % de gastos administrativos para la utilidad real (en el Excel de utilidad: 10%)
alter table public.cotizaciones add column if not exists gastos_adm_real_pct numeric(5,2) not null default 10;
drop view if exists public.v_cotizaciones;
create view public.v_cotizaciones with (security_invoker = true) as
select
  c.*,
  cl.razon_social as cliente,
  (c.subtotal + c.total_libre)                                   as venta,
  round(c.subtotal * 0.18, 2)                                    as igv,
  round(c.subtotal * 1.18 + c.total_libre, 2)                    as total,
  case when c.fecha_comprobante is not null and c.condicion_pago ~ '\d+'
       then c.fecha_comprobante + (substring(c.condicion_pago from '\d+'))::int end as fecha_vencimiento,
  case when c.fecha_comprobante is not null and c.condicion_pago ~ '\d+'
       then coalesce(c.fecha_pago, current_date) - (c.fecha_comprobante + (substring(c.condicion_pago from '\d+'))::int) end as dias_atraso
from public.cotizaciones c
join public.clientes cl on cl.id = c.cliente_id;

grant select on public.v_cotizaciones to authenticated;

-- Seguridad
alter table public.ejecucion_costos enable row level security;
alter table public.informes         enable row level security;
alter table public.informe_dias     enable row level security;
alter table public.informe_fotos    enable row level security;

create or replace function public.puede_ejecucion()
returns boolean language sql stable as $$
  select coalesce(public.mi_rol() in ('gerencia','administracion','operaciones'), false)
$$;

do $$
declare t text;
begin
  foreach t in array array['ejecucion_costos','informes','informe_dias','informe_fotos'] loop
    execute format('drop policy if exists %1$s_leer on public.%1$s', t);
    execute format('drop policy if exists %1$s_escribir on public.%1$s', t);
    execute format('create policy %1$s_escribir on public.%1$s for all to authenticated using (public.puede_ejecucion()) with check (public.puede_ejecucion())', t);
  end loop;
  -- El informe final (sin montos) lo puede ver cualquier usuario; los costos reales, no.
  foreach t in array array['informes','informe_dias','informe_fotos'] loop
    execute format('create policy %1$s_leer on public.%1$s for select to authenticated using (public.mi_rol() is not null)', t);
  end loop;
end $$;

grant select, insert, update, delete on public.ejecucion_costos, public.informes, public.informe_dias, public.informe_fotos to authenticated;
grant execute on function public.puede_ejecucion() to authenticated;

-- Fotos del informe: bucket privado "informes" en Supabase Storage
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('informes', 'informes', false, 5242880, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do nothing;

    drop policy if exists informes_fotos_leer     on storage.objects;
    drop policy if exists informes_fotos_subir    on storage.objects;
    drop policy if exists informes_fotos_cambiar  on storage.objects;
    drop policy if exists informes_fotos_borrar   on storage.objects;
    create policy informes_fotos_leer    on storage.objects for select to authenticated using (bucket_id = 'informes' and public.mi_rol() is not null);
    create policy informes_fotos_subir   on storage.objects for insert to authenticated with check (bucket_id = 'informes' and public.puede_ejecucion());
    create policy informes_fotos_cambiar on storage.objects for update to authenticated using (bucket_id = 'informes' and public.puede_ejecucion());
    create policy informes_fotos_borrar  on storage.objects for delete to authenticated using (bucket_id = 'informes' and public.puede_ejecucion());
  end if;
end $$;

-- Comprobación
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('ejecucion_costos','informes','informe_dias','informe_fotos')
order by 1;
