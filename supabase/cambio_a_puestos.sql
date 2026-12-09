-- =====================================================================
-- MARC · Cambio de cuentas por persona a cuentas por PUESTO (09/12/2026)
-- Ejecutar en el SQL Editor de Supabase (con el traductor del navegador APAGADO).
-- Si se ejecuta dos veces no pasa nada: solo cambia los correos antiguos que encuentre.
--
-- Renombra las 4 cuentas existentes (no las borra): se conservan el ID,
-- la contraseña actual, el rol y los registros que ya hicieron.
--   mordonez@ → gerencia@        (Gerencia General)
--   azelaya@  → administracion@  (Administración)
--   ffonseca@ → comercial@       (Asesoría Comercial)
--   rruiz@    → operaciones@     (Jefatura de Operaciones)
-- =====================================================================
begin;

-- 1) Correo de acceso (Authentication → Users)
update auth.users u
   set email = c.nuevo, updated_at = now()
  from (values
    ('mordonez@marc-eirl.com', 'gerencia@marc-eirl.com'),
    ('azelaya@marc-eirl.com',  'administracion@marc-eirl.com'),
    ('ffonseca@marc-eirl.com', 'comercial@marc-eirl.com'),
    ('rruiz@marc-eirl.com',    'operaciones@marc-eirl.com')
  ) as c(antiguo, nuevo)
 where lower(u.email) = c.antiguo;

-- 2) Identidad de inicio de sesión por correo
update auth.identities i
   set identity_data = jsonb_set(i.identity_data, '{email}', to_jsonb(u.email::text)),
       updated_at    = now()
  from auth.users u
 where i.user_id = u.id
   and i.provider = 'email'
   and lower(i.identity_data ->> 'email') <> lower(u.email);

-- 3) Perfil: usuario de ingreso y nombre del puesto
update public.perfiles p
   set usuario = upper(split_part(u.email, '@', 1)),
       nombre  = c.nombre,
       rol     = c.rol,
       activo  = true
  from auth.users u
  join (values
    ('gerencia@marc-eirl.com',       'Gerencia General',        'gerencia'),
    ('administracion@marc-eirl.com', 'Administración',          'administracion'),
    ('comercial@marc-eirl.com',      'Asesoría Comercial',      'comercial'),
    ('operaciones@marc-eirl.com',    'Jefatura de Operaciones', 'operaciones')
  ) as c(correo, nombre, rol) on lower(u.email) = c.correo
 where p.id = u.id;

commit;

-- Verificación: deben salir 4 filas con los correos nuevos
select u.email, p.usuario, p.nombre, p.rol, p.activo
from auth.users u
left join public.perfiles p on p.id = u.id
order by p.rol;
