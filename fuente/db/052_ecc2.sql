-- 052 · Colegio-IA v0.37.1 (9 dic 2026): pendientes de la Revisión ECC
-- 1) La llave secreta de Bold de cada colegio queda CIFRADA en la base (pgcrypto, llave maestra aparte, cerrada a la aplicación).
--    Las firmas de pago la descifran solo dentro de la base. Las llaves ya guardadas se cifran aquí mismo.
-- 2) La renovación diaria de la demostración ya no apaga los disparadores de las tablas de calificaciones y pagos
--    («alter table … disable trigger» bloqueaba esas tablas para TODOS los colegios mientras corría).
--    Ahora usa una marca de la transacción que solo esos disparadores respetan.
begin;

-- ---------- 1) Llave de Bold cifrada ----------
create table if not exists priv.llave_maestra (id int primary key check (id = 1), k text not null);
revoke all on priv.llave_maestra from public, anonymous, authenticated;
insert into priv.llave_maestra (id, k) values (1, encode(gen_random_bytes(32), 'hex')) on conflict (id) do nothing;

create or replace function priv.bold_cifrar(t text) returns text
language sql volatile security definer set search_path = public, pg_temp as $$
  select 'enc:' || encode(pgp_sym_encrypt(t, (select k from priv.llave_maestra where id = 1)), 'base64')
$$;
create or replace function priv.bold_descifrar(t text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when t like 'enc:%' then pgp_sym_decrypt(decode(substr(t, 5), 'base64'), (select k from priv.llave_maestra where id = 1)) else t end
$$;
revoke all on function priv.bold_cifrar(text) from public, anonymous, authenticated;
revoke all on function priv.bold_descifrar(text) from public, anonymous, authenticated;

-- llaves ya guardadas
update public.colegio_bold set secreto = priv.bold_cifrar(secreto) where secreto not like 'enc:%';

do $$
declare d text;
begin
  -- al guardar: se cifra
  d := pg_get_functiondef('public.bold_colegio_guardar(uuid,text,text)'::regprocedure);
  if position('bold_cifrar' in d) = 0 then
    d := replace(d, 'values (p_colegio, l, s, priv.nombre_actual(p_colegio))', 'values (p_colegio, l, priv.bold_cifrar(s), priv.nombre_actual(p_colegio))');
    if position('bold_cifrar' in d) = 0 then raise exception '052: no se pudo ajustar bold_colegio_guardar'; end if;
    execute d;
  end if;
  -- al firmar órdenes de pago (familias y documentos): se descifra
  d := pg_get_functiondef('public.bold_familia_orden(uuid,jsonb)'::regprocedure);
  if position('bold_descifrar' in d) = 0 then
    d := replace(d, '|| b.secreto,', '|| priv.bold_descifrar(b.secreto),');
    if position('bold_descifrar' in d) = 0 then raise exception '052: no se pudo ajustar bold_familia_orden'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public.doc_bold_orden(uuid)'::regprocedure);
  if position('bold_descifrar' in d) = 0 then
    d := replace(d, '|| b.secreto,', '|| priv.bold_descifrar(b.secreto),');
    if position('bold_descifrar' in d) = 0 then raise exception '052: no se pudo ajustar doc_bold_orden'; end if;
    execute d;
  end if;
end $$;

-- ---------- 2) Demostración sin apagar disparadores ----------
-- Cada función de disparador de notas y pagos respeta la marca micolegia.demo_ajuste (solo la pone priv.demo_ajustes)
do $$
declare f regprocedure; d text; n text;
begin
  for f in select distinct t.tgfoid::regprocedure from pg_trigger t join pg_class c on c.oid = t.tgrelid
            join pg_namespace s on s.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid join pg_language l on l.oid = p.prolang
           where s.nspname = 'public' and c.relname in ('notas', 'pagos') and not t.tgisinternal and l.lanname = 'plpgsql' loop
    d := pg_get_functiondef(f);
    if position('micolegia.demo_ajuste' in d) = 0 then
      n := regexp_replace(d, '(AS \$function\$.*?)\mbegin\M',
        E'\\1begin\n  if current_setting(''micolegia.demo_ajuste'', true) = ''on'' and tg_table_name in (''notas'', ''pagos'') then return coalesce(new, old); end if;', 'i');
      if n = d then raise exception '052: no se pudo ajustar %', f; end if;
      execute n;
    end if;
  end loop;
  d := pg_get_functiondef('priv.demo_ajustes(uuid,integer)'::regprocedure);
  n := regexp_replace(d, 'alter table (public\.)?(notas|pagos) disable trigger user;', 'perform set_config(''micolegia.demo_ajuste'', ''on'', true);', 'gi');
  n := regexp_replace(n, 'alter table (public\.)?(notas|pagos) enable trigger user;', 'perform set_config(''micolegia.demo_ajuste'', '''', true);', 'gi');
  if n <> d then execute n; end if;
  if exists (select 1 from pg_proc where prokind = 'f' and prosrc ~* 'disable trigger' and pronamespace in ('public'::regnamespace, 'priv'::regnamespace)) then
    raise notice 'Aún hay funciones con disable trigger: %', (select string_agg(oid::regprocedure::text, ', ') from pg_proc where prosrc ~* 'disable trigger' and pronamespace in ('public'::regnamespace, 'priv'::regnamespace));
  end if;
end $$;

commit;
notify pgrst, 'reload schema';
