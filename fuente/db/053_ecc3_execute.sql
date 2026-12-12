-- 053 · Colegio-IA v0.37.1 (12 dic 2026): último pendiente de la Revisión ECC
-- Postgres deja ejecutar TODA función nueva a cualquiera (PUBLIC), incluido el rol «anonymous» de la Data API
-- (quien no ha iniciado sesión). Aquí:
--   1) Se quita la ejecución a PUBLIC y a anonymous en las funciones de public y priv, conservando EXACTAMENTE
--      lo que hoy puede hacer cada rol con sesión (authenticated, bold_pagos, correo_pruebas, etc.).
--      La única función para quien no ha iniciado sesión sigue siendo public.admision_colegio(text).
--   2) Las funciones que se creen en adelante ya no quedan abiertas a PUBLIC (privilegios por omisión):
--      authenticated las recibe como hoy; anonymous no.
begin;

do $$
declare f record; r record; n int := 0;
begin
  for f in select p.oid, p.oid::regprocedure as firma, p.proname
             from pg_proc p
            where p.pronamespace in ('public'::regnamespace, 'priv'::regnamespace)
              and p.prokind in ('f', 'p')
              and (has_function_privilege('anonymous', p.oid, 'execute')
                   or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                               where a.grantee = 0 and a.privilege_type = 'EXECUTE')) loop
    -- conservar lo que hoy tiene cada rol (menos anonymous)
    for r in select rolname from pg_roles
              where rolname not like 'pg\_%' and rolname <> 'anonymous'
                and (rolname in ('authenticated', 'authenticator', 'bold_pagos', 'correo_pruebas') or rolcanlogin)
                and has_function_privilege(oid, f.oid, 'execute') loop
      execute format('grant execute on function %s to %I', f.firma, r.rolname);
    end loop;
    if f.proname = 'admision_colegio' and f.oid::regprocedure = 'public.admision_colegio(text)'::regprocedure then
      execute format('revoke execute on function %s from public', f.firma);
      execute format('grant execute on function %s to anonymous', f.firma);
    else
      execute format('revoke execute on function %s from public, anonymous', f.firma);
    end if;
    n := n + 1;
  end loop;
  raise notice '053: funciones ajustadas: %', n;
end $$;

-- 2) Funciones futuras
-- (la quita a PUBLIC tiene que ser global: por esquema Postgres no puede quitar lo que da por omisión)
alter default privileges revoke execute on functions from public;
alter default privileges in schema public grant execute on functions to authenticated;
alter default privileges in schema priv grant execute on functions to authenticated;

commit;
notify pgrst, 'reload schema';
