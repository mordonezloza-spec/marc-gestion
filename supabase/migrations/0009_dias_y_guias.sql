-- =====================================================================
-- 0009 · Días de alquiler y guías de remisión
--   · cotizacion_items.dias: en alquileres por días (ej.: andamio 1 × S/ 150 × 30 días).
--     Si tiene valor, el subtotal del ítem es cantidad × precio unitario × días.
--   · cotizaciones.guias_remision / transportista: se llenan en el seguimiento.
--   · Las notas por ítem que salen en la cotización se guardan en cotizacion_items.detalle.
-- Se puede ejecutar más de una vez. Requiere 0001–0008.
-- =====================================================================

alter table public.cotizacion_items add column if not exists dias numeric(10,2);
alter table public.cotizaciones add column if not exists guias_remision text;
alter table public.cotizaciones add column if not exists transportista  text;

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

create or replace function public.guardar_cotizacion(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id      uuid := nullif(p->>'id','')::uuid;
  v_cliente uuid := nullif(p->>'cliente_id','')::uuid;
  it        jsonb;
  i         int := 0;
  v_doc     text := nullif(trim(p->>'ruc'),'');   -- RUC o DNI
begin
  if not public.puede_editar_comercial() then
    raise exception 'No tienes permiso para registrar cotizaciones';
  end if;

  if v_cliente is null then
    if coalesce(trim(p->>'cliente_nombre'),'') = '' then
      raise exception 'Falta el cliente';
    end if;
    select id into v_cliente from public.clientes
     where upper(razon_social) = upper(trim(p->>'cliente_nombre'))
        or (v_doc is not null and (ruc = v_doc or dni = v_doc))
     limit 1;
    if v_cliente is null then
      -- 8 dígitos = DNI (persona natural); RUC que empieza con 10 = persona natural con negocio
      insert into public.clientes (razon_social, tipo_persona, ruc, dni, direccion, contacto, telefono, correo)
      values (upper(trim(p->>'cliente_nombre')),
              case when v_doc ~ '^\d{8}$' or v_doc ~ '^10\d{9}$' then 'NATURAL' else 'JURIDICA' end,
              case when v_doc ~ '^\d{11}$' then v_doc end,
              case when v_doc ~ '^\d{8}$' then v_doc end,
              nullif(p->>'direccion',''), nullif(p->>'contacto',''), nullif(p->>'telefono',''), nullif(p->>'correo',''))
      returning id into v_cliente;
    end if;
  end if;

  if v_id is null then
    insert into public.cotizaciones (
      fecha, cliente_id, ruc, direccion, sede, contacto, correo, telefono, asesor, motivo_contacto, servicio,
      tipo_comprobante, moneda, tipo_cambio, validez_dias, descripcion, mostrar_detalle,
      subtotal, total_libre, detraccion_pct, detraccion_monto, condiciones, gastos_adm_pct, version_de,
      plantilla, asunto, descripcion_trabajo, cliente_brinda, mostrar_precio_unit, con_firma, bloques)
    values (
      coalesce((p->>'fecha')::date, current_date), v_cliente, p->>'ruc', p->>'direccion', p->>'sede',
      p->>'contacto', p->>'correo', p->>'telefono', p->>'asesor', p->>'motivo_contacto', p->>'servicio',
      coalesce(p->>'tipo_comprobante','FACTURADO'), coalesce(p->>'moneda','PEN'), nullif(p->>'tipo_cambio','')::numeric,
      coalesce((p->>'validez_dias')::int, 7), p->>'descripcion', coalesce((p->>'mostrar_detalle')::boolean, true),
      coalesce((p->>'subtotal')::numeric,0), coalesce((p->>'total_libre')::numeric,0),
      coalesce((p->>'detraccion_pct')::numeric,0), coalesce((p->>'detraccion_monto')::numeric,0),
      p->>'condiciones', coalesce((p->>'gastos_adm_pct')::numeric,10), nullif(p->>'version_de','')::uuid,
      coalesce(p->>'plantilla','ALQUILER'), p->>'asunto', p->>'descripcion_trabajo', p->>'cliente_brinda',
      coalesce((p->>'mostrar_precio_unit')::boolean, true), coalesce((p->>'con_firma')::boolean, true),
      coalesce(p->'bloques', '[]'::jsonb))
    returning id into v_id;

    if nullif(p->>'version_de','') is not null then
      update public.cotizaciones set estado = 'REEMPLAZADA', reemplazada_por = v_id
       where id = (p->>'version_de')::uuid;
    end if;
  else
    update public.cotizaciones set
      fecha = coalesce((p->>'fecha')::date, fecha), cliente_id = v_cliente, ruc = p->>'ruc', direccion = p->>'direccion',
      sede = p->>'sede', contacto = p->>'contacto', correo = p->>'correo', telefono = p->>'telefono', asesor = p->>'asesor',
      motivo_contacto = p->>'motivo_contacto', servicio = p->>'servicio',
      tipo_comprobante = coalesce(p->>'tipo_comprobante','FACTURADO'), moneda = coalesce(p->>'moneda','PEN'),
      tipo_cambio = nullif(p->>'tipo_cambio','')::numeric, validez_dias = coalesce((p->>'validez_dias')::int, 7),
      descripcion = p->>'descripcion', mostrar_detalle = coalesce((p->>'mostrar_detalle')::boolean, true),
      subtotal = coalesce((p->>'subtotal')::numeric,0), total_libre = coalesce((p->>'total_libre')::numeric,0),
      detraccion_pct = coalesce((p->>'detraccion_pct')::numeric,0), detraccion_monto = coalesce((p->>'detraccion_monto')::numeric,0),
      condiciones = p->>'condiciones', gastos_adm_pct = coalesce((p->>'gastos_adm_pct')::numeric,10),
      plantilla = coalesce(p->>'plantilla','ALQUILER'), asunto = p->>'asunto',
      descripcion_trabajo = p->>'descripcion_trabajo', cliente_brinda = p->>'cliente_brinda',
      mostrar_precio_unit = coalesce((p->>'mostrar_precio_unit')::boolean, true),
      con_firma = coalesce((p->>'con_firma')::boolean, true),
      bloques = coalesce(p->'bloques', '[]'::jsonb)
    where id = v_id;
    delete from public.cotizacion_items  where cotizacion_id = v_id;
    delete from public.cotizacion_costos where cotizacion_id = v_id;
  end if;

  for it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    i := i + 1;
    insert into public.cotizacion_items (cotizacion_id, orden, descripcion, unidad, cantidad, precio_unitario, detalle, utilidad_pct, costo_en_soles, dias)
    values (v_id, i, coalesce(it->>'descripcion',''), coalesce(it->>'unidad','HORAS'),
            coalesce((it->>'cantidad')::numeric,0), coalesce((it->>'precio_unitario')::numeric,0),
            coalesce(it->'detalle','[]'::jsonb), nullif(it->>'utilidad_pct','')::numeric,
            coalesce((it->>'costo_en_soles')::boolean, true), nullif(it->>'dias','')::numeric);
  end loop;

  for it in select * from jsonb_array_elements(coalesce(p->'costos','[]'::jsonb)) loop
    insert into public.cotizacion_costos (cotizacion_id, rubro, detalle, monto)
    values (v_id, coalesce(it->>'rubro','OTROS'), it->>'detalle', coalesce((it->>'monto')::numeric,0));
  end loop;

  return v_id;
end $$;
grant execute on function public.guardar_cotizacion(jsonb) to authenticated;

-- Comprobación
select column_name from information_schema.columns
where table_schema = 'public' and table_name in ('cotizacion_items','v_cotizaciones') and column_name in ('dias','guias_remision','transportista')
order by 1;
