-- =====================================================================
-- 0011 · Costeo estimado con cantidad × costo unitario
--   · cotizacion_costos: cantidad y costo_unitario (monto = cantidad × costo unitario).
--     Los costos ya registrados quedan como 1 × su monto.
--   · La imagen de la firma se cargó en «Logo de certificación» y por eso salía arriba:
--     se quita de ahí (y pasa a «Firma de gerencia» si esa estaba vacía). Solo la primera vez.
-- Se puede ejecutar más de una vez. Requiere 0001–0010.
-- =====================================================================

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_costos' and column_name = 'cantidad') then
    alter table public.cotizacion_costos add column cantidad numeric(12,2) not null default 1;
    alter table public.cotizacion_costos add column costo_unitario numeric(14,2);
    update public.cotizacion_costos set costo_unitario = monto;
    update public.empresa set firma_img = coalesce(firma_img, certificacion_img), certificacion_img = null where id = 1;
  end if;
end $$;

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
    insert into public.cotizacion_costos (cotizacion_id, rubro, detalle, cantidad, costo_unitario, monto)
    values (v_id, coalesce(it->>'rubro','OTROS'), it->>'detalle', coalesce((it->>'cantidad')::numeric,1),
            coalesce((it->>'costo_unitario')::numeric,(it->>'monto')::numeric,0), coalesce((it->>'monto')::numeric,0));
  end loop;

  return v_id;
end $$;
grant execute on function public.guardar_cotizacion(jsonb) to authenticated;

-- Comprobación: arriba ya no debe haber imagen y la firma debe seguir cargada
select (select count(*) from public.cotizacion_costos) as costos,
       certificacion_img is null as sin_imagen_arriba, firma_img is not null as firma_al_pie
from public.empresa where id = 1;
