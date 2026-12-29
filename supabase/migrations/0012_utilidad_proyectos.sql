-- =====================================================================
-- 0012 · Utilidad por proyecto y total (vista gerencial)
--   · cotizaciones.ingreso_real    → monto final del proyecto en S/ sin IGV,
--                                    si fue distinto al cotizado (vacío = la venta)
--   · cotizaciones.costos_cerrados → el cuadro de costos ya está completo
--   · v_utilidad_proyecto          → una fila por cotización ACEPTADA
--   · importar_costos_reales()     → carga un Excel UTILIDAD en una sola transacción
-- Permisos: solo gerencia y administración ven el consolidado e importan.
-- Se puede ejecutar más de una vez. Requiere 0001–0011.
-- =====================================================================

alter table public.cotizaciones add column if not exists ingreso_real numeric(14,2);
alter table public.cotizaciones add column if not exists costos_cerrados boolean not null default false;

create or replace function public.puede_ver_utilidad()
returns boolean language sql stable as $$
  select coalesce(public.mi_rol() in ('gerencia','administracion'), false)
$$;
grant execute on function public.puede_ver_utilidad() to authenticated;

drop view if exists public.v_utilidad_proyecto;
create view public.v_utilidad_proyecto with (security_invoker = true) as
with costos as (
  select cotizacion_id,
         count(*)                                                      as registros,
         coalesce(sum(monto) filter (where rubro = 'PERSONAL'), 0)     as personal,
         coalesce(sum(monto) filter (where rubro = 'MATERIALES'), 0)   as materiales,
         coalesce(sum(monto) filter (where rubro = 'MAQUINARIA'), 0)   as maquinaria,
         coalesce(sum(monto) filter (where rubro = 'OTROS'), 0)        as otros,
         -- equipos de la propia empresa: costo interno, no es una salida de dinero
         coalesce(sum(monto) filter (where rubro = 'MAQUINARIA' and upper(trim(proveedor)) = 'MARC'), 0) as equipo_propio,
         sum(monto)                                                    as directo
  from public.ejecucion_costos group by cotizacion_id
), base as (
  select c.id, c.numero, c.fecha, c.cliente_id, cl.razon_social as cliente, c.sede, c.servicio,
         coalesce(nullif(c.asunto, ''), c.descripcion) as proyecto,
         c.estado_pago, c.moneda, c.costos_cerrados, c.ingreso_real is not null as ingreso_ajustado,
         c.subtotal + c.total_libre as venta,
         case when c.moneda = 'PEN' then c.subtotal + c.total_libre
              when c.tipo_cambio > 0 then round((c.subtotal + c.total_libre) * c.tipo_cambio, 2) end as ingreso_sistema,
         -- en dólares sin tipo de cambio queda vacío: no se inventa el ingreso
         coalesce(c.ingreso_real,
                  case when c.moneda = 'PEN' then c.subtotal + c.total_libre
                       when c.tipo_cambio > 0 then round((c.subtotal + c.total_libre) * c.tipo_cambio, 2) end) as ingreso,
         coalesce(k.registros, 0) as registros,
         k.personal, k.materiales, k.maquinaria, k.otros, k.equipo_propio, k.directo as costo_directo,
         round(k.directo * c.gastos_adm_real_pct / 100, 2) as gastos_adm
  from public.cotizaciones c
  join public.clientes cl on cl.id = c.cliente_id
  left join costos k on k.cotizacion_id = c.id
  where c.estado = 'ACEPTADO' and public.puede_ver_utilidad()
)
select b.*, costo_directo + gastos_adm as costo_total,
       ingreso - costo_directo - gastos_adm as utilidad      -- vacío si aún no hay costos
from base b;
grant select on public.v_utilidad_proyecto to authenticated;

-- Importa el cuadro completo de un proyecto. Reemplaza las filas existentes solo si se pide.
create or replace function public.importar_costos_reales(p jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := (p->>'cotizacion_id')::uuid;
  v_n  int;
begin
  if not public.puede_ver_utilidad() then
    raise exception 'Solo gerencia y administración pueden importar costos reales';
  end if;
  perform 1 from public.cotizaciones where id = v_id and estado = 'ACEPTADO' for update;
  if not found then raise exception 'La cotización no existe o no está aceptada'; end if;
  if coalesce(jsonb_array_length(p->'filas'), 0) = 0 then raise exception 'No hay costos para importar'; end if;

  if exists (select 1 from public.ejecucion_costos where cotizacion_id = v_id) then
    if not coalesce((p->>'reemplazar')::boolean, false) then
      raise exception 'El proyecto ya tiene costos registrados';
    end if;
    delete from public.ejecucion_costos where cotizacion_id = v_id;
  end if;

  insert into public.ejecucion_costos
    (cotizacion_id, rubro, fecha, descripcion, cargo, ruc, comprobante, numero, proveedor, cantidad, costo_unitario, horas_extra, costo_he, orden)
  select v_id, f->>'rubro', nullif(f->>'fecha','')::date, f->>'descripcion', f->>'cargo', f->>'ruc', f->>'comprobante',
         f->>'numero', f->>'proveedor', coalesce((f->>'cantidad')::numeric, 1), coalesce((f->>'costo_unitario')::numeric, 0),
         coalesce((f->>'horas_extra')::numeric, 0), coalesce((f->>'costo_he')::numeric, 0), i::int
  from jsonb_array_elements(p->'filas') with ordinality as t(f, i);
  get diagnostics v_n = row_count;

  update public.cotizaciones set
    ingreso_real        = nullif(p->>'ingreso_real','')::numeric,
    gastos_adm_real_pct = coalesce((p->>'gastos_adm_pct')::numeric, 0),
    costos_cerrados     = coalesce((p->>'cerrado')::boolean, false)
  where id = v_id;
  return v_n;
end $$;
grant execute on function public.importar_costos_reales(jsonb) to authenticated;

-- Refresca la API de Supabase para que reconozca lo nuevo
notify pgrst, 'reload schema';

-- Comprobación
select count(*) as proyectos_aceptados from public.cotizaciones where estado = 'ACEPTADO';
