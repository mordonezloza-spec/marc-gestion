-- =====================================================================
-- 0015 · Proveedores y gastos de mantenimiento con su comprobante
--   · proveedores: RUC, empresa y contacto (maestro único)
--   · Cada gasto de un mantenimiento guarda clase, fecha, proveedor, documento y moneda
--     (repuesto, servicio de taller, peaje, viáticos), como en el Excel por equipo
--   · Cada repuesto del almacén tiene proveedor habitual, días de reposición y si ya no se fabrica
--   · Trae como proveedores los que ya se escribieron en compras y talleres
-- Permisos: gerencia, administración y operaciones.
-- Se puede ejecutar más de una vez. Requiere la 0014.
-- =====================================================================

create table if not exists public.proveedores (
  id            uuid primary key default gen_random_uuid(),
  razon_social  text not null check (btrim(razon_social) <> ''),
  ruc           text check (ruc ~ '^\d{11}$'),
  rubro         text,
  contacto      text,
  telefono      text,
  correo        text,
  direccion     text,
  nota          text,
  activo        boolean not null default true,
  created_at    timestamptz not null default now()
);
create unique index if not exists proveedores_ruc_uq on public.proveedores (ruc) where ruc is not null;
create unique index if not exists proveedores_nombre_uq on public.proveedores (upper(btrim(razon_social)));
alter table public.proveedores enable row level security;
drop policy if exists proveedores_todo on public.proveedores;
create policy proveedores_todo on public.proveedores for all to authenticated using (public.puede_ejecucion()) with check (public.puede_ejecucion());
revoke all on public.proveedores from anon, authenticated;
grant select, insert, update on public.proveedores to authenticated;

alter table public.repuestos add column if not exists proveedor_id uuid references public.proveedores(id);
alter table public.repuestos add column if not exists dias_reposicion int check (dias_reposicion >= 0);
alter table public.repuestos add column if not exists descontinuado boolean not null default false;
alter table public.movimientos_repuestos add column if not exists proveedor_id uuid references public.proveedores(id);
alter table public.movimientos_repuestos add column if not exists tipo_doc text;
alter table public.mantenimientos add column if not exists taller_id uuid references public.proveedores(id);

drop view if exists public.v_utilidad_equipo_mes;
drop view if exists public.v_mantenimientos;
alter table public.mantenimiento_compras alter column costo_unitario type numeric(14,4);   -- siempre en soles
alter table public.mantenimiento_compras add column if not exists clase text not null default 'REPUESTO' check (clase in ('REPUESTO','SERVICIO DE TALLER','PEAJE','VIÁTICOS','OTRO'));
alter table public.mantenimiento_compras add column if not exists fecha date;
alter table public.mantenimiento_compras add column if not exists proveedor_id uuid references public.proveedores(id);
alter table public.mantenimiento_compras add column if not exists proveedor text;
alter table public.mantenimiento_compras add column if not exists tipo_doc text;
alter table public.mantenimiento_compras add column if not exists comprobante text;
alter table public.mantenimiento_compras add column if not exists moneda text not null default 'PEN' check (moneda in ('PEN','USD'));
alter table public.mantenimiento_compras add column if not exists precio numeric(14,4);     -- en la moneda del comprobante
alter table public.mantenimiento_compras add column if not exists tipo_cambio numeric(8,4);
update public.mantenimiento_compras set precio = costo_unitario where precio is null;

-- Proveedores que ya se habían escrito como texto
insert into public.proveedores (razon_social, ruc)
select distinct on (nombre) nombre, case when ruc ~ '^\d{11}$' then ruc end from (
  select upper(btrim(proveedor)) as nombre, ruc from public.movimientos_repuestos where proveedor_id is null and btrim(proveedor) <> ''
  union all select upper(btrim(taller)), taller_ruc from public.mantenimientos where taller_id is null and btrim(taller) <> '') t
order by nombre, ruc nulls last
on conflict do nothing;
update public.movimientos_repuestos m set proveedor_id = p.id from public.proveedores p
where m.proveedor_id is null and (p.ruc = m.ruc or upper(btrim(p.razon_social)) = upper(btrim(m.proveedor)));
update public.mantenimientos m set taller_id = p.id from public.proveedores p
where m.taller_id is null and (p.ruc = m.taller_ruc or upper(btrim(p.razon_social)) = upper(btrim(m.taller)));
update public.repuestos r set proveedor_id = m.proveedor_id
from (select distinct on (repuesto_id) repuesto_id, proveedor_id from public.movimientos_repuestos where tipo = 'COMPRA' and proveedor_id is not null order by repuesto_id, id desc) m
where m.repuesto_id = r.id and r.proveedor_id is null;

-- ---------- Funciones ----------
drop function if exists public.aplicar_movimiento(uuid,date,text,numeric,numeric,uuid,text,text,text,text);
create or replace function public.aplicar_movimiento(p_rep uuid, p_fecha date, p_tipo text, p_cant numeric, p_costo numeric,
  p_mant uuid default null, p_prov text default null, p_ruc text default null, p_comp text default null, p_nota text default null, p_prov_id uuid default null, p_doc text default null)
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
  insert into public.movimientos_repuestos (repuesto_id, fecha, tipo, cantidad, costo_unitario, saldo, mantenimiento_id, proveedor, ruc, comprobante, nota, proveedor_id, tipo_doc)
  values (p_rep, p_fecha, p_tipo, p_cant, v_costo, v_saldo, p_mant, nullif(btrim(p_prov),''), nullif(btrim(p_ruc),''), nullif(btrim(p_comp),''), nullif(btrim(p_nota),''), p_prov_id, nullif(p_doc,''));
  -- Costo promedio ponderado: solo lo mueven las entradas
  update public.repuestos set stock = v_saldo,
    costo_promedio = case when p_cant > 0 then round((r.stock * r.costo_promedio + p_cant * v_costo) / v_saldo, 4) else r.costo_promedio end
  where id = p_rep;
end $$;
revoke all on function public.aplicar_movimiento(uuid,date,text,numeric,numeric,uuid,text,text,text,text,uuid,text) from public, anon, authenticated;

create or replace function public.guardar_repuesto(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_cod text := upper(nullif(btrim(p->>'codigo'),'')); v_ini numeric := coalesce(nullif(p->>'stock_inicial','')::numeric, 0);
begin
  perform public.exigir_mantenimiento();
  if v_id is null then
    if v_cod is null then
      loop v_cod := 'REP-' || lpad(nextval('public.repuestos_seq')::text, 4, '0'); exit when not exists (select 1 from public.repuestos where codigo = v_cod); end loop;
    end if;
    insert into public.repuestos (codigo, nombre, categoria, unidad, numero_parte, compatible, ubicacion, stock_minimo, proveedor_id, dias_reposicion, descontinuado)
    values (v_cod, upper(btrim(p->>'nombre')), p->>'categoria', p->>'unidad', nullif(btrim(p->>'numero_parte'),''), nullif(btrim(p->>'compatible'),''), nullif(btrim(p->>'ubicacion'),''), coalesce((p->>'stock_minimo')::numeric,0),
      nullif(p->>'proveedor_id','')::uuid, nullif(p->>'dias_reposicion','')::int, coalesce((p->>'descontinuado')::boolean,false))
    returning id into v_id;
    if v_ini > 0 then
      perform public.aplicar_movimiento(v_id, (now() at time zone 'America/Lima')::date, 'INICIAL', v_ini, coalesce((p->>'costo_inicial')::numeric,0));
    end if;
  else
    update public.repuestos set codigo = coalesce(v_cod, codigo), nombre = upper(btrim(p->>'nombre')), categoria = p->>'categoria', unidad = p->>'unidad', numero_parte = nullif(btrim(p->>'numero_parte'),''),
      compatible = nullif(btrim(p->>'compatible'),''), ubicacion = nullif(btrim(p->>'ubicacion'),''), stock_minimo = coalesce((p->>'stock_minimo')::numeric,0), activo = coalesce((p->>'activo')::boolean, true),
      proveedor_id = nullif(p->>'proveedor_id','')::uuid, dias_reposicion = nullif(p->>'dias_reposicion','')::int, descontinuado = coalesce((p->>'descontinuado')::boolean,false)
    where id = v_id;
    if not found then raise exception 'No se encontró el repuesto'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.ingresar_compra(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0; v_prov public.proveedores; v_tc numeric := case when p->>'moneda' = 'USD' then nullif(p->>'tipo_cambio','')::numeric else 1 end;
begin
  perform public.exigir_mantenimiento();
  if (p->>'fecha')::date > (now() at time zone 'America/Lima')::date then raise exception 'La fecha de la compra no puede ser futura'; end if;
  if coalesce(v_tc,0) <= 0 then raise exception 'Indica el tipo de cambio'; end if;
  if nullif(p->>'proveedor_id','') is not null then
    select * into v_prov from public.proveedores where id = (p->>'proveedor_id')::uuid;
    if not found then raise exception 'No se encontró el proveedor'; end if;
  end if;
  for x in select * from jsonb_array_elements(coalesce(p->'lineas','[]'::jsonb)) loop
    if coalesce((x->>'cantidad')::numeric,0) <= 0 or coalesce((x->>'costo')::numeric,-1) < 0 then raise exception 'Cada línea necesita una cantidad mayor a cero y su costo'; end if;
    perform public.aplicar_movimiento((x->>'repuesto_id')::uuid, (p->>'fecha')::date, 'COMPRA', (x->>'cantidad')::numeric, round((x->>'costo')::numeric * v_tc, 4), null,
      coalesce(v_prov.razon_social, p->>'proveedor'), coalesce(v_prov.ruc, p->>'ruc'), p->>'comprobante', null, v_prov.id, p->>'tipo_doc');
    -- El primero que lo vende queda como su proveedor habitual
    update public.repuestos set proveedor_id = v_prov.id where id = (x->>'repuesto_id')::uuid and proveedor_id is null and v_prov.id is not null;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Agrega al menos un repuesto'; end if;
  return n;
end $$;

create or replace function public.guardar_mantenimiento(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id','')::uuid; v_eq uuid := (p->>'equipo_id')::uuid; v_est text := p->>'estado'; v_fecha date := (p->>'fecha')::date;
  v_lec numeric := nullif(p->>'lectura','')::numeric; v_num int; v_prev public.mantenimientos; x record;
  v_hoy date := (now() at time zone 'America/Lima')::date; v_tal public.proveedores;
begin
  perform public.exigir_mantenimiento();
  if v_fecha > v_hoy then raise exception 'La fecha del mantenimiento no puede ser futura'; end if;
  if nullif(p->>'taller_id','') is not null then
    select * into v_tal from public.proveedores where id = (p->>'taller_id')::uuid;
    if not found then raise exception 'No se encontró el taller'; end if;
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'compras','[]'::jsonb)) c where c->>'moneda' = 'USD' and coalesce(nullif(c->>'tipo_cambio','')::numeric,0) <= 0) then raise exception 'Indica el tipo de cambio de los gastos en dólares'; end if;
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
  update public.mantenimientos set taller_id = v_tal.id, taller = coalesce(v_tal.razon_social, taller), taller_ruc = coalesce(v_tal.ruc, taller_ruc) where id = v_id;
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
  insert into public.mantenimiento_compras (mantenimiento_id, descripcion, cantidad, costo_unitario, orden, clase, fecha, proveedor_id, proveedor, tipo_doc, comprobante, moneda, precio, tipo_cambio)
  select v_id, upper(btrim(c->>'descripcion')), (c->>'cantidad')::numeric,
    case when c->>'moneda' = 'USD' then round((c->>'precio')::numeric * (c->>'tipo_cambio')::numeric, 4) else coalesce((c->>'precio')::numeric, (c->>'costo_unitario')::numeric) end, i,
    coalesce(nullif(c->>'clase',''),'REPUESTO'), nullif(c->>'fecha','')::date, pr.id, coalesce(pr.razon_social, upper(nullif(btrim(c->>'proveedor'),''))), nullif(c->>'tipo_doc',''), upper(nullif(btrim(c->>'comprobante'),'')),
    coalesce(nullif(c->>'moneda',''),'PEN'), coalesce((c->>'precio')::numeric, (c->>'costo_unitario')::numeric), case when c->>'moneda' = 'USD' then (c->>'tipo_cambio')::numeric end
  from jsonb_array_elements(coalesce(p->'compras','[]'::jsonb)) with ordinality t(c, i)
  left join public.proveedores pr on pr.id = nullif(c->>'proveedor_id','')::uuid;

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
create view public.v_mantenimientos with (security_invoker = true) as
select m.*, 'OM-' || lpad(m.numero::text, 4, '0') as codigo, e.nombre as equipo, e.control,
       coalesce(r.monto, 0) as costo_repuestos,
       coalesce(c.repuestos, 0) as costo_compras,
       m.costo_taller + coalesce(c.servicio, 0) as costo_servicio,
       coalesce(c.traslado, 0) as costo_traslado,
       case when m.estado = 'ANULADO' then 0 else coalesce(r.monto,0) + coalesce(c.total,0) + m.costo_mano_obra + m.costo_taller end as costo_total
from public.mantenimientos m
join public.equipos e on e.id = m.equipo_id
left join (select mantenimiento_id, round(-sum(cantidad * costo_unitario), 2) as monto from public.movimientos_repuestos where mantenimiento_id is not null group by 1) r on r.mantenimiento_id = m.id
left join (select mantenimiento_id, sum(t) as total, sum(t) filter (where clase in ('REPUESTO','OTRO')) as repuestos, sum(t) filter (where clase = 'SERVICIO DE TALLER') as servicio, sum(t) filter (where clase in ('PEAJE','VIÁTICOS')) as traslado
           from (select mantenimiento_id, clase, round(cantidad * costo_unitario, 2) as t from public.mantenimiento_compras) x group by 1) c on c.mantenimiento_id = m.id;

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

grant select on public.v_mantenimientos, public.v_utilidad_equipo_mes to authenticated;

notify pgrst, 'reload schema';

-- Comprobación
select (select count(*) from public.proveedores) as proveedores, (select count(*) from public.repuestos where proveedor_id is null) as repuestos_sin_proveedor;
