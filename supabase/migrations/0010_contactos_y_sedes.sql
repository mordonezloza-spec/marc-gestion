-- =====================================================================
-- 0010 · Contactos, direcciones fiscales y sedes por cliente
--   · cliente_contactos:   un cliente tiene varios contactos, cada uno con su teléfono y correo.
--   · cliente_direcciones: varias direcciones fiscales y varias sedes / lugares de servicio.
--   · Al guardar una cotización, lo que sea nuevo se registra solo en la ficha del cliente
--     (y si al cliente le faltaba el RUC, se completa).
--   · guardar_cliente(jsonb): guarda la ficha completa en una sola transacción.
--   · Carga inicial: rescata lo que ya existe en clientes y cotizaciones.
-- Las cotizaciones conservan su propia copia de los datos: cambiar la ficha no altera las ya emitidas.
-- Requiere 0001–0009. Se puede ejecutar más de una vez (al repetirla vuelve a traer de las
-- cotizaciones los contactos o sedes que se hayan quitado de la ficha).
-- =====================================================================

create table if not exists public.cliente_contactos (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  nombre      text not null check (btrim(nombre) <> ''),
  cargo       text,
  telefono    text,
  correo      text,
  ultimo_uso  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create unique index if not exists cliente_contactos_uq on public.cliente_contactos (cliente_id, upper(nombre));

create table if not exists public.cliente_direcciones (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  tipo        text not null check (tipo in ('FISCAL','SEDE')),
  direccion   text not null check (btrim(direccion) <> ''),
  ultimo_uso  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create unique index if not exists cliente_direcciones_uq on public.cliente_direcciones (cliente_id, tipo, upper(direccion));

-- Seguridad: todos los puestos leen; gerencia, administración y comercial editan
do $$
declare t text;
begin
  foreach t in array array['cliente_contactos','cliente_direcciones'] loop
    execute format('alter table public.%1$s enable row level security', t);
    execute format('drop policy if exists %1$s_leer on public.%1$s', t);
    execute format('create policy %1$s_leer on public.%1$s for select to authenticated using (public.mi_rol() is not null)', t);
    execute format('drop policy if exists %1$s_escribir on public.%1$s', t);
    execute format('create policy %1$s_escribir on public.%1$s for all to authenticated using (public.puede_editar_comercial()) with check (public.puede_editar_comercial())', t);
    execute format('revoke all on public.%1$s from anon', t);
    execute format('grant select, insert, update, delete on public.%1$s to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Lleva los datos de una cotización a la ficha del cliente.
-- Un teléfono o correo vacío nunca borra el que ya estaba registrado.
-- ---------------------------------------------------------------------
create or replace function public.tg_cotizacion_a_ficha()
returns trigger language plpgsql security invoker set search_path = public as $$
declare
  v_doc    text := nullif(btrim(new.ruc), '');
  v_dir    text := nullif(btrim(new.direccion), '');
  v_sede   text := nullif(btrim(new.sede), '');
  v_nom    text := nullif(btrim(new.contacto), '');
  v_tel    text := nullif(btrim(new.telefono), '');
  v_mail   text := nullif(btrim(new.correo), '');
  v_cambio boolean := true;
  -- Al importar años anteriores cuenta la fecha de la cotización, no la de la carga
  v_uso    timestamptz := case when new.origen like 'EXCEL%' then new.fecha else now() end;
begin
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_mail := null; end if;

  -- Si no cambió nada del cliente no se toca la ficha: así, corregir o versionar una
  -- cotización antigua no reemplaza el teléfono vigente por uno viejo.
  if tg_op = 'UPDATE' then
    v_cambio := (new.cliente_id, new.ruc, new.direccion, new.sede, new.contacto, new.telefono, new.correo)
      is distinct from (old.cliente_id, old.ruc, old.direccion, old.sede, old.contacto, old.telefono, old.correo);
    if not v_cambio then return null; end if;
    v_cambio := (new.cliente_id, new.contacto, new.telefono, new.correo)
      is distinct from (old.cliente_id, old.contacto, old.telefono, old.correo);
  elsif new.version_de is not null then
    v_cambio := not exists (select 1 from public.cotizaciones a where a.id = new.version_de and a.cliente_id = new.cliente_id
      and (a.contacto, a.telefono, a.correo) is not distinct from (new.contacto, new.telefono, new.correo));
  end if;

  -- Completa RUC / DNI si faltaba y no lo tiene otro cliente
  if v_doc ~ '^\d{11}$' then
    update public.clientes set ruc = v_doc, tipo_persona = case when v_doc like '10%' then 'NATURAL' else tipo_persona end
     where id = new.cliente_id and ruc is null and not exists (select 1 from public.clientes x where x.ruc = v_doc);
  elsif v_doc ~ '^\d{8}$' then
    update public.clientes set dni = v_doc, tipo_persona = 'NATURAL'
     where id = new.cliente_id and ruc is null and dni is null and not exists (select 1 from public.clientes x where x.dni = v_doc);
  end if;

  if v_dir is not null then
    insert into public.cliente_direcciones (cliente_id, tipo, direccion, ultimo_uso) values (new.cliente_id, 'FISCAL', v_dir, v_uso)
    on conflict (cliente_id, tipo, upper(direccion)) do update set ultimo_uso = greatest(cliente_direcciones.ultimo_uso, v_uso);
    update public.clientes set direccion = v_dir where id = new.cliente_id and nullif(btrim(direccion), '') is null;
  end if;
  if v_sede is not null then
    insert into public.cliente_direcciones (cliente_id, tipo, direccion, ultimo_uso) values (new.cliente_id, 'SEDE', v_sede, v_uso)
    on conflict (cliente_id, tipo, upper(direccion)) do update set ultimo_uso = greatest(cliente_direcciones.ultimo_uso, v_uso);
  end if;

  if v_cambio and v_nom is not null then
    insert into public.cliente_contactos (cliente_id, nombre, telefono, correo, ultimo_uso) values (new.cliente_id, v_nom, v_tel, v_mail, v_uso)
    on conflict (cliente_id, upper(nombre)) do update
      set telefono = coalesce(excluded.telefono, cliente_contactos.telefono),
          correo   = coalesce(excluded.correo, cliente_contactos.correo), ultimo_uso = greatest(cliente_contactos.ultimo_uso, v_uso);
    -- El contacto vive en su tabla; en clientes solo quedan el teléfono y correo generales
    update public.clientes set contacto = null, telefono = null, correo = null
     where id = new.cliente_id and upper(btrim(contacto)) = upper(v_nom);
  elsif v_cambio and (v_tel is not null or v_mail is not null) then
    update public.clientes set telefono = coalesce(telefono, v_tel), correo = coalesce(correo, v_mail)
     where id = new.cliente_id and (telefono is null or correo is null);
  end if;
  return null;
end $$;

drop trigger if exists cotizaciones_a_ficha on public.cotizaciones;
create trigger cotizaciones_a_ficha
after insert or update of cliente_id, ruc, direccion, sede, contacto, telefono, correo on public.cotizaciones
for each row execute function public.tg_cotizacion_a_ficha();

-- ---------------------------------------------------------------------
-- Guarda la ficha del cliente con sus contactos, direcciones y sedes.
-- La primera dirección fiscal de la lista es la principal.
-- ---------------------------------------------------------------------
create or replace function public.guardar_cliente(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id  uuid := nullif(p->>'id','')::uuid;
  v_dir text;
  x     jsonb;
begin
  if not public.puede_editar_comercial() then
    raise exception 'No tienes permiso para editar clientes';
  end if;
  select nullif(btrim(d->>'direccion'),'') into v_dir
    from jsonb_array_elements(coalesce(p->'direcciones','[]'::jsonb)) with ordinality as t(d, n)
   where d->>'tipo' = 'FISCAL' and btrim(d->>'direccion') <> '' order by n limit 1;

  if v_id is null then
    insert into public.clientes (razon_social, tipo_persona, ruc, dni, direccion, rubro, condicion_pago, telefono, correo)
    values (upper(btrim(p->>'razon_social')), coalesce(p->>'tipo_persona','JURIDICA'), nullif(p->>'ruc',''), nullif(p->>'dni',''), v_dir,
            nullif(p->>'rubro',''), nullif(p->>'condicion_pago',''), nullif(p->>'telefono',''), nullif(p->>'correo',''))
    returning id into v_id;
  else
    update public.clientes set razon_social = upper(btrim(p->>'razon_social')), tipo_persona = coalesce(p->>'tipo_persona','JURIDICA'),
      ruc = nullif(p->>'ruc',''), dni = nullif(p->>'dni',''), direccion = v_dir, rubro = nullif(p->>'rubro',''),
      condicion_pago = nullif(p->>'condicion_pago',''), contacto = null, telefono = nullif(p->>'telefono',''), correo = nullif(p->>'correo','')
    where id = v_id;
    if not found then raise exception 'No se encontró el cliente'; end if;
  end if;

  -- Solo se borra lo que el usuario quitó de la ficha
  delete from public.cliente_contactos   where cliente_id = v_id and id in (select q::uuid from jsonb_array_elements_text(coalesce(p->'quitar','[]'::jsonb)) q);
  delete from public.cliente_direcciones where cliente_id = v_id and id in (select q::uuid from jsonb_array_elements_text(coalesce(p->'quitar','[]'::jsonb)) q);

  for x in select * from jsonb_array_elements(coalesce(p->'contactos','[]'::jsonb)) loop
    if nullif(x->>'id','') is not null then
      update public.cliente_contactos set nombre = btrim(x->>'nombre'), cargo = nullif(btrim(x->>'cargo'),''),
        telefono = nullif(btrim(x->>'telefono'),''), correo = nullif(btrim(x->>'correo'),'')
      where id = (x->>'id')::uuid and cliente_id = v_id;
    else
      insert into public.cliente_contactos (cliente_id, nombre, cargo, telefono, correo)
      values (v_id, btrim(x->>'nombre'), nullif(btrim(x->>'cargo'),''), nullif(btrim(x->>'telefono'),''), nullif(btrim(x->>'correo'),''));
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'direcciones','[]'::jsonb)) loop
    if nullif(x->>'id','') is not null then
      update public.cliente_direcciones set direccion = btrim(x->>'direccion') where id = (x->>'id')::uuid and cliente_id = v_id;
    else
      insert into public.cliente_direcciones (cliente_id, tipo, direccion) values (v_id, x->>'tipo', btrim(x->>'direccion'));
    end if;
  end loop;
  return v_id;
end $$;
revoke all on function public.guardar_cliente(jsonb) from public, anon;
grant execute on function public.guardar_cliente(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Carga inicial con lo que ya está en el sistema (de lo más reciente a lo más antiguo)
-- ---------------------------------------------------------------------
insert into public.cliente_contactos (cliente_id, nombre, telefono, correo)
select id, btrim(contacto), nullif(btrim(telefono),''), nullif(btrim(correo),'')
from public.clientes where nullif(btrim(contacto),'') is not null
on conflict (cliente_id, upper(nombre)) do nothing;
update public.clientes set contacto = null, telefono = null, correo = null where nullif(btrim(contacto),'') is not null;

-- Antes de la 0006 el teléfono se escribía en el campo correo: se separa
with c as (
  select cliente_id, btrim(contacto) as nombre, fecha, created_at,
    coalesce(nullif(btrim(telefono),''), case when correo !~ '@' and correo ~ '\d{6,}|\d{3}[ -]\d{3}' then btrim(correo) end) as tel,
    case when btrim(correo) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then btrim(correo) end as mail
  from public.cotizaciones where nullif(btrim(contacto),'') is not null
)
insert into public.cliente_contactos (cliente_id, nombre, telefono, correo, ultimo_uso)
select cliente_id, (array_agg(nombre order by fecha desc, created_at desc))[1],
  (array_agg(tel  order by fecha desc, created_at desc) filter (where tel  is not null))[1],
  (array_agg(mail order by fecha desc, created_at desc) filter (where mail is not null))[1], max(fecha)
from c group by cliente_id, upper(nombre)
on conflict (cliente_id, upper(nombre)) do update
  set telefono = coalesce(cliente_contactos.telefono, excluded.telefono), correo = coalesce(cliente_contactos.correo, excluded.correo);

insert into public.cliente_direcciones (cliente_id, tipo, direccion)
select id, 'FISCAL', btrim(direccion) from public.clientes where nullif(btrim(direccion),'') is not null
on conflict (cliente_id, tipo, upper(direccion)) do nothing;

insert into public.cliente_direcciones (cliente_id, tipo, direccion, ultimo_uso)
select c.cliente_id, t.tipo, (array_agg(btrim(t.txt) order by c.fecha desc, c.created_at desc))[1], max(c.fecha)
from public.cotizaciones c cross join lateral (values ('FISCAL', c.direccion), ('SEDE', c.sede)) as t(tipo, txt)
where nullif(btrim(t.txt),'') is not null
group by c.cliente_id, t.tipo, upper(btrim(t.txt))
on conflict (cliente_id, tipo, upper(direccion)) do nothing;

-- Completa la dirección y el RUC que falten con los de la cotización más reciente
update public.clientes cl set direccion = d.direccion
from (select distinct on (cliente_id) cliente_id, btrim(direccion) as direccion from public.cotizaciones
      where nullif(btrim(direccion),'') is not null order by cliente_id, fecha desc, created_at desc) d
where d.cliente_id = cl.id and nullif(btrim(cl.direccion),'') is null;

update public.clientes cl set ruc = r.ruc
from (select ruc, (array_agg(cliente_id))[1] as cliente_id from (
        select distinct on (cliente_id) cliente_id, btrim(ruc) as ruc from public.cotizaciones
        where btrim(ruc) ~ '^\d{11}$' order by cliente_id, fecha desc, created_at desc) u
      group by ruc having count(*) = 1) r
where r.cliente_id = cl.id and cl.ruc is null and not exists (select 1 from public.clientes x where x.ruc = r.ruc);

-- Comprobación
select (select count(*) from public.clientes)                                   as clientes,
       (select count(*) from public.clientes where ruc is not null or dni is not null) as con_ruc_o_dni,
       (select count(*) from public.cliente_contactos)                          as contactos,
       (select count(*) from public.cliente_direcciones where tipo = 'FISCAL')  as direcciones_fiscales,
       (select count(*) from public.cliente_direcciones where tipo = 'SEDE')    as sedes;
