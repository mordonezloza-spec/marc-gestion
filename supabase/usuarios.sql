-- =====================================================================
-- MARC · Usuarios y roles
-- 1) Supabase → Authentication → Users → Add user → Create new user
--    Crea cada correo con su contraseña y marca "Auto Confirm User":
--      gerencia@marc-eirl.com · administracion@marc-eirl.com · comercial@marc-eirl.com · operaciones@marc-eirl.com
-- 2) Luego ejecuta este script en el SQL Editor.
-- Cuentas por PUESTO (no por persona). Para agregar un puesto después, añade una línea en VALUES y vuelve a ejecutar.
-- Roles: gerencia | administracion | comercial | operaciones
-- =====================================================================
insert into public.perfiles (id, usuario, nombre, rol)
select u.id, upper(split_part(u.email, '@', 1)), v.nombre, v.rol
from auth.users u
join (values
  ('gerencia@marc-eirl.com',       'Gerencia General',        'gerencia'),
  ('administracion@marc-eirl.com', 'Administración',          'administracion'),
  ('comercial@marc-eirl.com',      'Asesoría Comercial',      'comercial'),
  ('operaciones@marc-eirl.com',    'Jefatura de Operaciones', 'operaciones')
) as v(email, nombre, rol) on v.email = u.email
on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol, activo = true;

-- Verificación: debe listar los usuarios con su rol
select p.usuario, p.nombre, p.rol, u.email
from public.perfiles p join auth.users u on u.id = p.id
order by p.rol, p.usuario;
