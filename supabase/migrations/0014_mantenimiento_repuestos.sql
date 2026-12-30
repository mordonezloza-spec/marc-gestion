-- =====================================================================
-- 0014 · Mantenimiento de equipos y almacén de repuestos
--   equipos + documentos  → lectura (horas o km), vencimientos y archivos (bucket "equipos")
--   planes_mantenimiento  → tareas cada N horas/km y/o N meses, con sus repuestos habituales
--   mantenimientos        → preventivos y correctivos, en casa o en taller
--   repuestos             → stock y costo promedio
--   movimientos_repuestos → kardex: toda entrada, salida, devolución y conteo
-- El stock nunca se escribe a mano: solo cambia con las funciones de esta migración.
--   Compra de repuesto → sube el stock. Mantenimiento → lo descuenta y lo carga al equipo.
-- Permisos: registran gerencia, administración y operaciones. Comercial ve equipos y documentos.
-- Se puede ejecutar más de una vez. Requiere 0001–0007.
-- =====================================================================

-- ---------- Equipos: unidad de control y datos de ficha ----------
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='equipos' and column_name='control') then
    alter table public.equipos add column control text not null default 'HORAS' check (control in ('HORAS','KM'));
    update public.equipos set control = 'KM' where tipo in ('CAMION GRUA','CAMIONETA','MOTO');
  end if;
end $$;
alter table public.equipos add column if not exists marca text;
alter table public.equipos add column if not exists modelo text;
alter table public.equipos add column if not exists serie text;
alter table public.equipos add column if not exists anio int;
alter table public.equipos add column if not exists lectura_fecha date;
alter table public.equipo_documentos add column if not exists archivo text;   -- ruta en el bucket "equipos"
create index if not exists equipo_documentos_eq_idx on public.equipo_documentos (equipo_id, vence);

create table if not exists public.lecturas_equipo (
  id          uuid primary key default gen_random_uuid(),
  equipo_id   uuid not null references public.equipos(id) on delete cascade,
  fecha       date not null,
  lectura     numeric(12,1) not null check (lectura >= 0),
  reinicio    boolean not null default false,      -- se cambió el horómetro o tablero
  mantenimiento_id uuid,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create index if not exists lecturas_equipo_idx on public.lecturas_equipo (equipo_id, fecha desc, created_at desc);
alter table public.equipos alter column horometro type numeric(12,1);

-- ---------- Almacén ----------
create table if not exists public.repuestos (
  id              uuid primary key default gen_random_uuid(),
  codigo          text not null unique,
  nombre          text not null check (btrim(nombre) <> ''),
  categoria       text not null default 'OTROS',
  unidad          text not null default 'UNIDAD',
  numero_parte    text,                       -- código del fabricante
  compatible      text,                       -- equipos en los que sirve
  ubicacion       text,
  stock_minimo    numeric(12,2) not null default 0 check (stock_minimo >= 0),
  stock           numeric(12,2) not null default 0 check (stock >= 0),
  costo_promedio  numeric(14,4) not null default 0 check (costo_promedio >= 0),
  activo          boolean not null default true,
  created_at      timestamptz not null default now()
);
create sequence if not exists public.repuestos_seq;

-- ---------- Plan preventivo ----------
create table if not exists public.planes_mantenimiento (
  id             uuid primary key default gen_random_uuid(),
  equipo_id      uuid not null references public.equipos(id) on delete cascade,
  tarea          text not null check (btrim(tarea) <> ''),
  cada_uso       numeric(12,1) check (cada_uso > 0),     -- horas o km, según el equipo
  cada_meses     int check (cada_meses > 0),
  base_lectura   numeric(12,1),                          -- última vez, antes de usar el sistema
  base_fecha     date,
  activo         boolean not null default true,
  created_at     timestamptz not null default now(),
  check (cada_uso is not null or cada_meses is not null)
);
create table if not exists public.plan_repuestos (
  plan_id      uuid not null references public.planes_mantenimiento(id) on delete cascade,
  repuesto_id  uuid not null references public.repuestos(id),
  cantidad     numeric(12,2) not null check (cantidad > 0),
  primary key (plan_id, repuesto_id)
);

-- ---------- Mantenimientos ----------
create table if not exists public.mantenimientos (
  id               uuid primary key default gen_random_uuid(),
  numero           int generated always as identity unique,
  equipo_id        uuid not null references public.equipos(id),
  tipo             text not null check (tipo in ('PREVENTIVO','CORRECTIVO')),
  estado           text not null default 'TERMINADO' check (estado in ('EN PROCESO','TERMINADO','ANULADO')),
  fecha            date not null,
  fecha_fin        date,
  lectura          numeric(12,1),
  lugar            text not null default 'INTERNO' check (lugar in ('INTERNO','TALLER')),
  taller           text,
  taller_ruc       text,
  comprobante      text,
  responsable      text,
  descripcion      text not null check (btrim(descripcion) <> ''),
  causa            text,
  costo_mano_obra  numeric(14,2) not null default 0 check (costo_mano_obra >= 0),
  costo_taller     numeric(14,2) not null default 0 check (costo_taller >= 0),
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  check (fecha_fin is null or fecha_fin >= fecha)
);
create index if not exists mantenimientos_eq_idx on public.mantenimientos (equipo_id, fecha desc);
create table if not exists public.mantenimiento_planes (
  mantenimiento_id uuid not null references public.mantenimientos(id) on delete cascade,
  plan_id          uuid not null references public.planes_mantenimiento(id) on delete cascade,
  primary key (mantenimiento_id, plan_id)
);
-- Lo que se compró directo para ese trabajo, sin pasar por el almacén
create table if not exists public.mantenimiento_compras (
  id               uuid primary key default gen_random_uuid(),
  mantenimiento_id uuid not null references public.mantenimientos(id) on delete cascade,
  descripcion      text not null,
  cantidad         numeric(12,2) not null check (cantidad > 0),
  costo_unitario   numeric(14,2) not null check (costo_unitario >= 0),
  orden            int not null default 0
);
create index if not exists mant_compras_idx on public.mantenimiento_compras (mantenimiento_id);

create table if not exists public.movimientos_repuestos (
  id               bigint generated always as identity primary key,
  repuesto_id      uuid not null references public.repuestos(id),
  fecha            date not null,
  tipo             text not null check (tipo in ('INICIAL','COMPRA','SALIDA','DEVOLUCION','CONTEO')),
  cantidad         numeric(12,2) not null check (cantidad <> 0),   -- + entra, − sale
  costo_unitario   numeric(14,4) not null default 0,
  saldo            numeric(12,2) not null,
  mantenimiento_id uuid references public.mantenimientos(id),
  proveedor        text,
  ruc              text,
  comprobante      text,
  nota             text,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid()
);
create index if not exists movs_rep_idx  on public.movimientos_repuestos (repuesto_id, id desc);
create index if not exists movs_mant_idx on public.movimientos_repuestos (mantenimiento_id);

-- ---------- Funciones internas (no accesibles desde la web) ----------
create or replace function public.exigir_mantenimiento()
returns void language plpgsql stable set search_path = public as $$
begin
  if not public.puede_ejecucion() then raise exception 'No tienes permiso para registrar mantenimiento o almacén'; end if;
end $$;

create or replace function public.aplicar_movimiento(p_rep uuid, p_fecha date, p_tipo text, p_cant numeric, p_costo numeric,
  p_mant uuid default null, p_prov text default null, p_ruc text default null, p_comp text default null, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.repuestos; v_costo numeric; v_saldo numeric;
begin
  select * into r from public.repuestos where id = p_rep for update;
  if not found then raise exception 'No se encontró el repuesto'; end if;
  if p_cant = 0 then return; end if;
  v_saldo := r.stock + p_cant;
  if v_saldo < 0 then
    raise exception 'No alcanza el stock de %: hay % y se necesitan %', r.nombre, trim_scale(r.stock), trim_scale(-p_cant);
  end if;
  v_costo := coalesce(p_costo, r.costo_promedio);
  insert into public.movimientos_repuestos (repuesto_id, fecha, tipo, cantidad, costo_unitario, saldo, mantenimiento_id, proveedor, ruc, comprobante, nota)
  values (p_rep, p_fecha, p_tipo, p_cant, v_costo, v_saldo, p_mant, nullif(btrim(p_prov),''), nullif(btrim(p_ruc),''), nullif(btrim(p_comp),''), nullif(btrim(p_nota),''));
  -- Costo promedio ponderado: solo lo mueven las entradas
  update public.repuestos set stock = v_saldo,
    costo_promedio = case when p_cant > 0 then round((r.stock * r.costo_promedio + p_cant * v_costo) / v_saldo, 4) else r.costo_promedio end
  where id = p_rep;
end $$;

create or replace function public.anotar_lectura(p_equipo uuid, p_fecha date, p_lectura numeric, p_reinicio boolean, p_mant uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_ant numeric; v_sig record; v_unidad text;
begin
  select lower(control) into v_unidad from public.equipos where id = p_equipo for update;
  if not found then raise exception 'No se encontró el equipo'; end if;
  if p_fecha > (now() at time zone 'America/Lima')::date then raise exception 'La fecha de la lectura no puede ser futura'; end if;
  if p_mant is not null then delete from public.lecturas_equipo where mantenimiento_id = p_mant; end if;
  select lectura into v_ant from public.lecturas_equipo where equipo_id = p_equipo and fecha <= p_fecha order by fecha desc, created_at desc limit 1;
  if v_ant is not null and p_lectura < v_ant and not p_reinicio then
    raise exception 'La lectura % es menor que la anterior (% %). Revisa el número.', trim_scale(p_lectura), trim_scale(v_ant), v_unidad;
  end if;
  select lectura, reinicio into v_sig from public.lecturas_equipo where equipo_id = p_equipo and fecha > p_fecha order by fecha, created_at limit 1;
  if v_sig.lectura is not null and p_lectura > v_sig.lectura and not v_sig.reinicio then
    raise exception 'La lectura % es mayor que una posterior ya registrada (% %)', trim_scale(p_lectura), trim_scale(v_sig.lectura), v_unidad;
  end if;
  insert into public.lecturas_equipo (equipo_id, fecha, lectura, reinicio, mantenimiento_id) values (p_equipo, p_fecha, p_lectura, coalesce(p_reinicio,false), p_mant);
end $$;

create or replace function public.tg_lectura_actual()
returns trigger language plpgsql security definer set search_path = public as $$
declare e uuid := coalesce(new.equipo_id, old.equipo_id); v record;
begin
  select lectura, fecha into v from public.lecturas_equipo where equipo_id = e order by fecha desc, created_at desc limit 1;
  update public.equipos set horometro = v.lectura, lectura_fecha = v.fecha where id = e;
  return null;
end $$;
drop trigger if exists lecturas_actual on public.lecturas_equipo;
create trigger lecturas_actual after insert or update or delete on public.lecturas_equipo for each row execute function public.tg_lectura_actual();

-- ---------- Funciones para la web ----------
create or replace function public.registrar_lectura(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_mantenimiento();
  perform public.anotar_lectura((p->>'equipo_id')::uuid, (p->>'fecha')::date, (p->>'lectura')::numeric, coalesce((p->>'reinicio')::boolean,false));
end $$;

create or replace function public.guardar_repuesto(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_cod text := upper(nullif(btrim(p->>'codigo'),'')); v_ini numeric := coalesce(nullif(p->>'stock_inicial','')::numeric, 0);
begin
  perform public.exigir_mantenimiento();
  if v_id is null then
    if v_cod is null then
      loop v_cod := 'REP-' || lpad(nextval('public.repuestos_seq')::text, 4, '0'); exit when not exists (select 1 from public.repuestos where codigo = v_cod); end loop;
    end if;
    insert into public.repuestos (codigo, nombre, categoria, unidad, numero_parte, compatible, ubicacion, stock_minimo)
    values (v_cod, upper(btrim(p->>'nombre')), p->>'categoria', p->>'unidad', nullif(btrim(p->>'numero_parte'),''), nullif(btrim(p->>'compatible'),''), nullif(btrim(p->>'ubicacion'),''), coalesce((p->>'stock_minimo')::numeric,0))
    returning id into v_id;
    if v_ini > 0 then
      perform public.aplicar_movimiento(v_id, (now() at time zone 'America/Lima')::date, 'INICIAL', v_ini, coalesce((p->>'costo_inicial')::numeric,0));
    end if;
  else
    update public.repuestos set codigo = coalesce(v_cod, codigo), nombre = upper(btrim(p->>'nombre')), categoria = p->>'categoria', unidad = p->>'unidad', numero_parte = nullif(btrim(p->>'numero_parte'),''),
      compatible = nullif(btrim(p->>'compatible'),''), ubicacion = nullif(btrim(p->>'ubicacion'),''), stock_minimo = coalesce((p->>'stock_minimo')::numeric,0), activo = coalesce((p->>'activo')::boolean, true)
    where id = v_id;
    if not found then raise exception 'No se encontró el repuesto'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.ingresar_compra(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0;
begin
  perform public.exigir_mantenimiento();
  if (p->>'fecha')::date > (now() at time zone 'America/Lima')::date then raise exception 'La fecha de la compra no puede ser futura'; end if;
  for x in select * from jsonb_array_elements(coalesce(p->'lineas','[]'::jsonb)) loop
    if coalesce((x->>'cantidad')::numeric,0) <= 0 or coalesce((x->>'costo')::numeric,-1) < 0 then raise exception 'Cada línea necesita una cantidad mayor a cero y su costo'; end if;
    perform public.aplicar_movimiento((x->>'repuesto_id')::uuid, (p->>'fecha')::date, 'COMPRA', (x->>'cantidad')::numeric, (x->>'costo')::numeric, null, p->>'proveedor', p->>'ruc', p->>'comprobante');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Agrega al menos un repuesto'; end if;
  return n;
end $$;

create or replace function public.registrar_conteo(p jsonb)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p->>'repuesto_id')::uuid; v_real numeric := (p->>'cantidad')::numeric; v_dif numeric;
begin
  perform public.exigir_mantenimiento();
  if v_real is null or v_real < 0 then raise exception 'Indica la cantidad contada'; end if;
  if nullif(btrim(p->>'nota'),'') is null then raise exception 'Explica el motivo de la diferencia'; end if;
  select v_real - stock into v_dif from public.repuestos where id = v_id for update;
  if v_dif is null then raise exception 'No se encontró el repuesto'; end if;
  perform public.aplicar_movimiento(v_id, (now() at time zone 'America/Lima')::date, 'CONTEO', v_dif, null, null, null, null, null, p->>'nota');
  return v_dif;
end $$;

create or replace function public.guardar_plan(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid;
begin
  perform public.exigir_mantenimiento();
  if nullif(p->>'cada_uso','') is null and nullif(p->>'cada_meses','') is null then raise exception 'Indica cada cuánto se hace: por uso, por meses o ambos'; end if;
  if v_id is null then
    insert into public.planes_mantenimiento (equipo_id, tarea, cada_uso, cada_meses, base_lectura, base_fecha)
    values ((p->>'equipo_id')::uuid, upper(btrim(p->>'tarea')), nullif(p->>'cada_uso','')::numeric, nullif(p->>'cada_meses','')::int, nullif(p->>'base_lectura','')::numeric, nullif(p->>'base_fecha','')::date)
    returning id into v_id;
  else
    update public.planes_mantenimiento set tarea = upper(btrim(p->>'tarea')), cada_uso = nullif(p->>'cada_uso','')::numeric, cada_meses = nullif(p->>'cada_meses','')::int,
      base_lectura = nullif(p->>'base_lectura','')::numeric, base_fecha = nullif(p->>'base_fecha','')::date, activo = coalesce((p->>'activo')::boolean, true) where id = v_id;
    if not found then raise exception 'No se encontró la tarea'; end if;
    delete from public.plan_repuestos where plan_id = v_id;
  end if;
  insert into public.plan_repuestos (plan_id, repuesto_id, cantidad)
  select v_id, (x->>'repuesto_id')::uuid, sum((x->>'cantidad')::numeric) from jsonb_array_elements(coalesce(p->'repuestos','[]'::jsonb)) x group by 2;
  return v_id;
end $$;

-- Guarda el mantenimiento completo. Al editar o anular, solo se mueve la diferencia de repuestos.
create or replace function public.guardar_mantenimiento(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id','')::uuid; v_eq uuid := (p->>'equipo_id')::uuid; v_est text := p->>'estado'; v_fecha date := (p->>'fecha')::date;
  v_lec numeric := nullif(p->>'lectura','')::numeric; v_num int; v_prev public.mantenimientos; x record;
  v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  perform public.exigir_mantenimiento();
  if v_fecha > v_hoy then raise exception 'La fecha del mantenimiento no puede ser futura'; end if;
  if v_id is null then
    insert into public.mantenimientos (equipo_id, tipo, estado, fecha, fecha_fin, lectura, lugar, taller, taller_ruc, comprobante, responsable, descripcion, causa, costo_mano_obra, costo_taller)
    values (v_eq, p->>'tipo', v_est, v_fecha, nullif(p->>'fecha_fin','')::date, v_lec, p->>'lugar', upper(nullif(btrim(p->>'taller'),'')), nullif(p->>'taller_ruc',''), nullif(btrim(p->>'comprobante'),''),
      nullif(btrim(p->>'responsable'),''), btrim(p->>'descripcion'), nullif(p->>'causa',''), coalesce((p->>'costo_mano_obra')::numeric,0), coalesce((p->>'costo_taller')::numeric,0))
    returning id into v_id;
  else
    select * into v_prev from public.mantenimientos where id = v_id for update;
    if not found then raise exception 'No se encontró el mantenimiento'; end if;
    if v_prev.estado = 'ANULADO' then raise exception 'Este mantenimiento está anulado y ya no se puede cambiar'; end if;
    if v_prev.equipo_id <> v_eq then raise exception 'No se puede cambiar el equipo: anula este mantenimiento y registra otro'; end if;
    update public.mantenimientos set tipo = p->>'tipo', estado = v_est, fecha = v_fecha, fecha_fin = nullif(p->>'fecha_fin','')::date, lectura = v_lec, lugar = p->>'lugar', taller = upper(nullif(btrim(p->>'taller'),'')),
      taller_ruc = nullif(p->>'taller_ruc',''), comprobante = nullif(btrim(p->>'comprobante'),''), responsable = nullif(btrim(p->>'responsable'),''), descripcion = btrim(p->>'descripcion'), causa = nullif(p->>'causa',''),
      costo_mano_obra = coalesce((p->>'costo_mano_obra')::numeric,0), costo_taller = coalesce((p->>'costo_taller')::numeric,0) where id = v_id;
  end if;
  select numero into v_num from public.mantenimientos where id = v_id;

  -- Repuestos del almacén: compara lo pedido con lo que ya salió para este mantenimiento
  for x in
    with pide as (select (r->>'repuesto_id')::uuid as rep, sum((r->>'cantidad')::numeric) as q from jsonb_array_elements(case when v_est = 'ANULADO' then '[]'::jsonb else coalesce(p->'repuestos','[]'::jsonb) end) r group by 1),
         tiene as (select repuesto_id as rep, -sum(cantidad) as q, sum(cantidad * costo_unitario) / nullif(sum(cantidad),0) as costo from public.movimientos_repuestos where mantenimiento_id = v_id group by 1)
    select coalesce(a.rep, b.rep) as rep, coalesce(a.q,0) as q, coalesce(a.q,0) - coalesce(b.q,0) as dif, b.costo from pide a full join tiene b on b.rep = a.rep order by 1
  loop
    if x.q < 0 then raise exception 'La cantidad de un repuesto no puede ser negativa'; end if;
    if x.dif > 0 then perform public.aplicar_movimiento(x.rep, v_fecha, 'SALIDA', -x.dif, null, v_id);
    elsif x.dif < 0 then perform public.aplicar_movimiento(x.rep, v_hoy, 'DEVOLUCION', -x.dif, x.costo, v_id, null, null, null, case when v_est = 'ANULADO' then 'Anulado' else 'Corrección' end); end if;
  end loop;

  delete from public.mantenimiento_compras where mantenimiento_id = v_id;
  insert into public.mantenimiento_compras (mantenimiento_id, descripcion, cantidad, costo_unitario, orden)
  select v_id, upper(btrim(c->>'descripcion')), (c->>'cantidad')::numeric, (c->>'costo_unitario')::numeric, i from jsonb_array_elements(coalesce(p->'compras','[]'::jsonb)) with ordinality t(c, i);

  delete from public.mantenimiento_planes where mantenimiento_id = v_id;
  insert into public.mantenimiento_planes (mantenimiento_id, plan_id)
  select v_id, pl.id from public.planes_mantenimiento pl where pl.equipo_id = v_eq and pl.id in (select q::uuid from jsonb_array_elements_text(coalesce(p->'planes','[]'::jsonb)) q);

  if v_lec is not null and v_est <> 'ANULADO' then
    if not exists (select 1 from public.lecturas_equipo where mantenimiento_id = v_id and lectura = v_lec and fecha = v_fecha) then
      perform public.anotar_lectura(v_eq, v_fecha, v_lec, false, v_id);
    end if;
  else delete from public.lecturas_equipo where mantenimiento_id = v_id; end if;
  return v_id;
end $$;

-- ---------- Vistas ----------
drop view if exists public.v_utilidad_equipo_mes;
drop view if exists public.v_mantenimientos;
create view public.v_mantenimientos with (security_invoker = true) as
select m.*, 'OM-' || lpad(m.numero::text, 4, '0') as codigo, e.nombre as equipo, e.control,
       coalesce(r.monto, 0) as costo_repuestos, coalesce(c.monto, 0) as costo_compras,
       case when m.estado = 'ANULADO' then 0 else coalesce(r.monto,0) + coalesce(c.monto,0) + m.costo_mano_obra + m.costo_taller end as costo_total
from public.mantenimientos m
join public.equipos e on e.id = m.equipo_id
left join (select mantenimiento_id, round(-sum(cantidad * costo_unitario), 2) as monto from public.movimientos_repuestos where mantenimiento_id is not null group by 1) r on r.mantenimiento_id = m.id
left join (select mantenimiento_id, round(sum(cantidad * costo_unitario), 2) as monto from public.mantenimiento_compras group by 1) c on c.mantenimiento_id = m.id;

-- La rentabilidad por equipo ahora incluye el costo de sus mantenimientos.
-- En "gastos" no se debe volver a registrar lo que ya está en un mantenimiento.
create view public.v_utilidad_equipo_mes with (security_invoker = true) as
with ing as (
  select equipo_id, date_trunc('month', fecha)::date as mes, sum(monto) as ingreso, sum(horas) as horas from public.partes_diarios group by 1,2
), gas as (
  select equipo_id, mes, sum(gasto) as gasto from (
    select equipo_id, date_trunc('month', fecha)::date as mes, monto as gasto from public.gastos where equipo_id is not null
    union all select equipo_id, date_trunc('month', fecha)::date, costo_total from public.v_mantenimientos where estado <> 'ANULADO') g group by 1,2
)
select e.id as equipo_id, e.nombre, m.mes,
       coalesce(i.horas,0) as horas, coalesce(i.ingreso,0) as ingreso, coalesce(g.gasto,0) as gasto,
       coalesce(i.ingreso,0) - coalesce(g.gasto,0) as utilidad
from (select equipo_id, mes from ing union select equipo_id, mes from gas) m
join public.equipos e on e.id = m.equipo_id
left join ing i on i.equipo_id = m.equipo_id and i.mes = m.mes
left join gas g on g.equipo_id = m.equipo_id and g.mes = m.mes;

-- ---------- Seguridad ----------
do $$
declare t text;
begin
  foreach t in array array['lecturas_equipo','repuestos','planes_mantenimiento','plan_repuestos','mantenimientos','mantenimiento_planes','mantenimiento_compras','movimientos_repuestos'] loop
    execute format('alter table public.%1$s enable row level security', t);
    execute format('drop policy if exists %1$s_leer on public.%1$s', t);
    execute format('create policy %1$s_leer on public.%1$s for select to authenticated using (public.puede_ejecucion())', t);
    -- Solo lectura directa: se escribe con las funciones de arriba
    execute format('revoke all on public.%1$s from anon, authenticated', t);
    execute format('grant select on public.%1$s to authenticated', t);
  end loop;
end $$;
grant select on public.v_mantenimientos, public.v_utilidad_equipo_mes to authenticated;
revoke all on sequence public.repuestos_seq from anon, authenticated;
-- La lectura del equipo se cambia con registrar_lectura
revoke insert, update on public.equipos from authenticated;
grant insert (codigo, nombre, tipo, placa, operador, activo, control, marca, modelo, serie, anio), update (codigo, nombre, tipo, placa, operador, activo, control, marca, modelo, serie, anio) on public.equipos to authenticated;

do $$
declare f text;
begin
  foreach f in array array['aplicar_movimiento(uuid,date,text,numeric,numeric,uuid,text,text,text,text)','anotar_lectura(uuid,date,numeric,boolean,uuid)','exigir_mantenimiento()','tg_lectura_actual()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['registrar_lectura(jsonb)','guardar_repuesto(jsonb)','ingresar_compra(jsonb)','registrar_conteo(jsonb)','guardar_plan(jsonb)','guardar_mantenimiento(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Archivos de los documentos: bucket privado "equipos"
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('equipos', 'equipos', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
    drop policy if exists equipos_docs_leer   on storage.objects;
    drop policy if exists equipos_docs_subir  on storage.objects;
    drop policy if exists equipos_docs_borrar on storage.objects;
    create policy equipos_docs_leer   on storage.objects for select to authenticated using (bucket_id = 'equipos' and public.mi_rol() is not null);
    create policy equipos_docs_subir  on storage.objects for insert to authenticated with check (bucket_id = 'equipos' and public.puede_ejecucion());
    create policy equipos_docs_borrar on storage.objects for delete to authenticated using (bucket_id = 'equipos' and public.puede_ejecucion());
  end if;
end $$;

notify pgrst, 'reload schema';

-- Comprobación
select nombre, control as se_controla_por, horometro as lectura from public.equipos order by nombre;
