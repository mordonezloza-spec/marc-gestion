-- =====================================================================
-- 0005 · Cotización de SERVICIO (proyecto) además de ALQUILER
--   · Plantilla ALQUILER: como hasta ahora (ítems con cantidad × precio).
--   · Plantilla SERVICIO: asunto, descripción del trabajo, lo que brinda el
--     cliente, ítems generales (Personal, Suministro, Alquiler…) con su
--     desglose y costeo interno (costo unitario + % de utilidad).
--   · Opción de ocultar el costo unitario al cliente.
--   · Firma de gerencia y logo de certificación en la cotización.
-- Se puede ejecutar más de una vez.
-- =====================================================================

-- Cabecera de la cotización
alter table public.cotizaciones add column if not exists plantilla text not null default 'ALQUILER';
alter table public.cotizaciones drop constraint if exists cotizaciones_plantilla_chk;
alter table public.cotizaciones add constraint cotizaciones_plantilla_chk check (plantilla in ('ALQUILER','SERVICIO'));
alter table public.cotizaciones add column if not exists asunto              text;
alter table public.cotizaciones add column if not exists descripcion_trabajo text;   -- un punto por línea
alter table public.cotizaciones add column if not exists cliente_brinda      text;   -- un punto por línea
alter table public.cotizaciones add column if not exists mostrar_precio_unit boolean not null default true;
alter table public.cotizaciones add column if not exists con_firma           boolean not null default true;

-- Ítems: desglose (lo que lleva cada ítem general) y % de utilidad
--   detalle = [{ "cantidad": 1, "descripcion": "SUPERVISOR SSOMA", "veces": 5, "costo_unitario": 30, "utilidad_pct": 30 }, …]
--   "veces" = días, viajes, etc. Costo del renglón = cantidad × veces × costo_unitario
--   costo_en_soles: los costos del ítem se digitaron en soles (en cotizaciones en dólares se convierten con el T.C.)
alter table public.cotizacion_items add column if not exists detalle      jsonb not null default '[]'::jsonb;
alter table public.cotizacion_items add column if not exists utilidad_pct numeric(6,2);
alter table public.cotizacion_items add column if not exists costo_en_soles boolean not null default true;

-- Empresa: firma y logo de certificación (imágenes guardadas en la base, no en el código)
alter table public.empresa add column if not exists firma_img          text;  -- imagen (data URL)
alter table public.empresa add column if not exists firma_nombre       text;
alter table public.empresa add column if not exists firma_cargo        text;
alter table public.empresa add column if not exists certificacion_img  text;  -- ej. logo SGS (data URL)

-- La vista usa c.*: hay que recrearla para que incluya las columnas nuevas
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

-- Guardar cotización con los campos nuevos
create or replace function public.guardar_cotizacion(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id      uuid := nullif(p->>'id','')::uuid;
  v_cliente uuid := nullif(p->>'cliente_id','')::uuid;
  it        jsonb;
  i         int := 0;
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
        or (nullif(p->>'ruc','') is not null and ruc = p->>'ruc')
     limit 1;
    if v_cliente is null then
      insert into public.clientes (razon_social, ruc, direccion)
      values (upper(trim(p->>'cliente_nombre')), nullif(p->>'ruc',''), nullif(p->>'direccion',''))
      returning id into v_cliente;
    end if;
  end if;

  if v_id is null then
    insert into public.cotizaciones (
      fecha, cliente_id, ruc, direccion, sede, contacto, correo, asesor, motivo_contacto, servicio,
      tipo_comprobante, moneda, tipo_cambio, validez_dias, descripcion, mostrar_detalle,
      subtotal, total_libre, detraccion_pct, detraccion_monto, condiciones, gastos_adm_pct, version_de,
      plantilla, asunto, descripcion_trabajo, cliente_brinda, mostrar_precio_unit, con_firma)
    values (
      coalesce((p->>'fecha')::date, current_date), v_cliente, p->>'ruc', p->>'direccion', p->>'sede',
      p->>'contacto', p->>'correo', p->>'asesor', p->>'motivo_contacto', p->>'servicio',
      coalesce(p->>'tipo_comprobante','FACTURADO'), coalesce(p->>'moneda','PEN'), nullif(p->>'tipo_cambio','')::numeric,
      coalesce((p->>'validez_dias')::int, 7), p->>'descripcion', coalesce((p->>'mostrar_detalle')::boolean, true),
      coalesce((p->>'subtotal')::numeric,0), coalesce((p->>'total_libre')::numeric,0),
      coalesce((p->>'detraccion_pct')::numeric,0), coalesce((p->>'detraccion_monto')::numeric,0),
      p->>'condiciones', coalesce((p->>'gastos_adm_pct')::numeric,10), nullif(p->>'version_de','')::uuid,
      coalesce(p->>'plantilla','ALQUILER'), p->>'asunto', p->>'descripcion_trabajo', p->>'cliente_brinda',
      coalesce((p->>'mostrar_precio_unit')::boolean, true), coalesce((p->>'con_firma')::boolean, true))
    returning id into v_id;

    if nullif(p->>'version_de','') is not null then
      update public.cotizaciones set estado = 'REEMPLAZADA', reemplazada_por = v_id
       where id = (p->>'version_de')::uuid;
    end if;
  else
    update public.cotizaciones set
      fecha = coalesce((p->>'fecha')::date, fecha), cliente_id = v_cliente, ruc = p->>'ruc', direccion = p->>'direccion',
      sede = p->>'sede', contacto = p->>'contacto', correo = p->>'correo', asesor = p->>'asesor',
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
      con_firma = coalesce((p->>'con_firma')::boolean, true)
    where id = v_id;
    delete from public.cotizacion_items  where cotizacion_id = v_id;
    delete from public.cotizacion_costos where cotizacion_id = v_id;
  end if;

  for it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    i := i + 1;
    insert into public.cotizacion_items (cotizacion_id, orden, descripcion, unidad, cantidad, precio_unitario, detalle, utilidad_pct, costo_en_soles)
    values (v_id, i, coalesce(it->>'descripcion',''), coalesce(it->>'unidad','HORAS'),
            coalesce((it->>'cantidad')::numeric,0), coalesce((it->>'precio_unitario')::numeric,0),
            coalesce(it->'detalle','[]'::jsonb), nullif(it->>'utilidad_pct','')::numeric,
            coalesce((it->>'costo_en_soles')::boolean, true));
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
where table_schema = 'public' and table_name = 'v_cotizaciones'
  and column_name in ('plantilla','asunto','descripcion_trabajo','cliente_brinda','mostrar_precio_unit','con_firma');
