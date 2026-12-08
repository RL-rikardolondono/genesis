-- 051 · Colegio-IA v0.37.0 (8 dic 2026): Revisión ECC (seguridad, fallas silenciosas y base de datos)
-- Seguridad:
--  S1) Fotos y comprobantes: la base solo acepta imágenes reales (data:image/...;base64). Antes se podía guardar texto con
--      código escondido en el comprobante de la suscripción, el soporte de excusa, el comprobante de pago y las imágenes
--      del campus, que se ejecutaba al abrirlo otra persona (Superadministrador, docente, tesorería o rectoría).
--  S2) La suscripción pagada con Bold acredita solo los meses que cubre el valor pagado según el plan del colegio.
--  S3) Tabla plataforma_bold cerrada a la aplicación (solo la usa el receptor de pagos).
--  S4) Enlace de pago de Bold del colegio: solo https://
--  S5) El banco de preguntas (con respuestas) solo lo ven quienes editan esa asignatura (no cualquier docente del curso).
-- Base de datos:
--  B1) Pago en línea de familia y pago manual simultáneos ya no cobran dos veces la misma cuota (candado).
--  B2) Entrar a la demostración ya no bloquea la tabla de pagos de todos los colegios.
--  B3) Permisos de lectura de asistencia, observador, PIAR, historial, gemas… se calculan una vez por consulta (más rápido).
--  B4) Índices nuevos y fechas por omisión en hora de Colombia.
begin;

-- ---------- S1) Solo imágenes ----------
do $$
declare r text[] := array[
  array['plataforma_comprobantes','imagen','pc_img_ok'], array['excusas','soporte','exc_soporte_img_ok'],
  array['comprobantes','imagen','cmp_img_ok'], array['campus_unidades','banner','cu_banner_img_ok'],
  array['campus_cursos','imagen','cc_img_ok']];
  i int;
begin
  for i in 1 .. array_length(r, 1) loop
    if not exists (select 1 from pg_constraint where conname = r[i][3]) then
      execute format($f$alter table public.%I add constraint %I check (%I is null or %I ~ '^data:image/(jpeg|png|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$') not valid$f$,
        r[i][1], r[i][3], r[i][2], r[i][2]);
    end if;
  end loop;
end $$;

-- ---------- S2) Suscripción: meses según el valor pagado ----------
create or replace function priv.bold_pago_base(p_colegio text, p_meses integer, p_valor integer, p_referencia text, p_pago_id text)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare k colegios; v_id uuid; m date; i int; previo json; res json; pm int;
begin
  if coalesce(p_pago_id, '') = '' or coalesce(p_referencia, '') = '' then return json_build_object('ok', false, 'error', 'datos_incompletos'); end if;
  if p_meses is null or p_meses < 1 or p_meses > 12 or p_valor is null or p_valor < p_meses then return json_build_object('ok', false, 'error', 'meses_o_valor_invalido'); end if;
  begin v_id := p_colegio::uuid; exception when others then return json_build_object('ok', false, 'error', 'colegio_invalido'); end;
  -- Un mismo pago de Bold se aplica una sola vez (aunque Bold avise varias veces).
  select respuesta into previo from plataforma_bold where pago_id = p_pago_id;
  if found then return (previo::jsonb || '{"repetido": true}'::jsonb)::json; end if;
  select * into k from colegios where id = v_id for update;
  if k.id is null then return json_build_object('ok', false, 'error', 'colegio_no_existe'); end if;
  -- ECC: se acreditan solo los meses que cubre lo pagado según el plan del colegio (antes bastaba $1 por mes)
  pm := least(p_meses, floor(p_valor::numeric / nullif(precio_plan(k.plan_max), 0))::int);
  insert into plataforma_bold (pago_id, colegio_id, meses, valor, referencia) values (p_pago_id, v_id, coalesce(pm, 0), p_valor, p_referencia);
  if coalesce(pm, 0) < 1 then
    res := json_build_object('ok', false, 'error', 'valor_menor_al_plan', 'revisar', true, 'colegio', v_id, 'valor', p_valor, 'valor_mes', precio_plan(k.plan_max));
    update plataforma_bold set respuesta = res where pago_id = p_pago_id;
    return res;
  end if;
  if k.prueba_hasta is not null and not exists (select 1 from plataforma_pagos x where x.colegio_id = v_id) then
    m := date_trunc('month', greatest(priv.hoy_co(), k.prueba_hasta - 1))::date;
  else
    m := (date_trunc('month', coalesce(k.pagado_hasta, priv.hoy_co())) + interval '1 month')::date;
  end if;
  for i in 1 .. pm loop
    insert into plataforma_pagos (colegio_id, mes, valor, fecha, medio, referencia)
    values (v_id, m, greatest(1, round(p_valor::numeric / pm))::int, priv.hoy_co(), 'Bold', 'Bold ' || p_referencia)
    on conflict (colegio_id, mes) do nothing;
    m := (m + interval '1 month')::date;
  end loop;
  res := json_build_object('ok', true, 'colegio', v_id, 'meses', pm, 'pagado_hasta', (select pagado_hasta from colegios where id = v_id));
  update plataforma_bold set respuesta = res where pago_id = p_pago_id;
  return res;
end $function$;

-- ---------- S3) plataforma_bold cerrada ----------
alter table public.plataforma_bold enable row level security;
revoke all on public.plataforma_bold from public, anonymous, authenticated;

-- ---------- S4) Enlace de Bold del colegio ----------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'colegios_bold_url_ok') then
    alter table public.colegios add constraint colegios_bold_url_ok check (pago_bold_url is null or pago_bold_url ~ '^https://[^[:space:]"''<>]+$') not valid;
  end if;
end $$;

-- ---------- S5) Banco de preguntas ----------
create or replace function public.campus_preguntas_de(p_item uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select p.preguntas from campus_preguntas p join campus_items i on i.id = p.item_id join campus_unidades u on u.id = i.unidad_id
  where p.item_id = p_item and priv.edita_campus(u.grupo_id, u.asignatura_id)
$function$;
create or replace function public.campus_banco(p_asig uuid) returns json
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select coalesce(json_agg(json_build_object('id', i.id, 'titulo', i.titulo, 'curso', g.nombre, 'anio', u.anio, 'n', i.n_preg) order by u.anio desc, g.nombre, i.titulo), '[]'::json)
  from campus_items i join campus_unidades u on u.id = i.unidad_id join grupos g on g.id = u.grupo_id
  where i.tipo = 'cuestionario' and i.n_preg > 0 and u.asignatura_id = p_asig and priv.edita_campus(u.grupo_id, u.asignatura_id)
$function$;

-- ---------- B1, B2, B3 ----------

-- B1) Pagos en línea (Bold de la familia): el saldo se calcula bajo el mismo candado que usa tg_pagos
--     ('recibo' || colegio), así dos órdenes o un pago manual simultáneo no cobran dos veces la misma cuota.
do $$
declare d text := pg_get_functiondef('public.bold_familia_aplicar(text,text,numeric,text)'::regprocedure);
begin
  if position('bold_familia_aplicar_lock' in d) = 0 then
    if position('quien := priv.nombre_actual(o.colegio_id);' in d) = 0 then raise exception 'H1: no se encontró el punto de inserción'; end if;
    d := replace(d, 'quien := priv.nombre_actual(o.colegio_id);',
      'perform pg_advisory_xact_lock(hashtext(''recibo'' || o.colegio_id::text));  -- bold_familia_aplicar_lock' || chr(10) ||
      '  quien := priv.nombre_actual(o.colegio_id);');
    execute d;
  end if;
end $$;

-- B2) Demostración sin DDL en caliente: «alter table pagos disable trigger» toma ACCESS EXCLUSIVE sobre la tabla pagos
--     de TODOS los colegios. Se cambia por una marca de la transacción que tg_pagos respeta solo en colegios demo.
do $$
declare d text;
begin
  d := pg_get_functiondef('priv.tg_pagos()'::regprocedure);
  if position('micolegia.demo_pagos' in d) = 0 then
    if position(E'begin\n  if tg_op = ''INSERT'' then' in d) = 0 then raise exception 'H2: tg_pagos cambió; revisar a mano'; end if;
    d := regexp_replace(d, E'begin\n  if tg_op = ''INSERT'' then',
      E'begin\n  if current_setting(''micolegia.demo_pagos'', true) = ''on'' and tg_op = ''INSERT'' and new.recibo is not null\n' ||
      E'     and exists (select 1 from colegios k join estudiantes s on s.colegio_id = k.id where s.id = new.estudiante_id and k.demo) then\n' ||
      E'    select colegio_id into new.colegio_id from estudiantes where id = new.estudiante_id;\n    return new;\n  end if;\n' ||
      E'  if tg_op = ''INSERT'' then');
    execute d;
  end if;
end $$;
do $$
declare f regprocedure; d text; n text;
begin
  foreach f in array array['priv.crear_demo()', 'priv.demo_revision7(uuid,integer)', 'public.entrar_demo(text)']::regprocedure[] loop
    d := pg_get_functiondef(f);
    n := regexp_replace(d, 'alter table (public\.)?pagos disable trigger tg_pagos;', 'perform set_config(''micolegia.demo_pagos'', ''on'', true);', 'gi');
    n := regexp_replace(n, 'alter table (public\.)?pagos enable trigger tg_pagos;', 'perform set_config(''micolegia.demo_pagos'', '''', true);', 'gi');
    if n <> d then execute n; end if;
  end loop;
end $$;

-- B3) RLS por filas → por conjunto: «priv.puede_calificar(estudiante_id)» se evaluaba fila por fila
--     (varias consultas + subtransacción de priv.uid() por fila). Mismo criterio, calculado una vez por consulta.
create or replace function priv.estudiantes_calificables_base() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id from estudiantes s join miembros m on m.colegio_id = s.colegio_id join colegios k on k.id = m.colegio_id
   where m.user_id = priv.uid() and m.activo and k.activo and m.rol in ('rector', 'coordinador', 'secretaria')
  union
  select s.id from estudiantes s join docente_grupos dg on dg.grupo_id = s.grupo_id
    join miembros m on m.id = dg.miembro_id join colegios k on k.id = m.colegio_id
   where m.user_id = priv.uid() and m.activo and m.rol = 'docente' and k.activo
  union
  select s.id from estudiantes s join grupos g on g.id = s.grupo_id
    join miembros m on m.id = g.director_miembro_id join colegios k on k.id = m.colegio_id
   where m.user_id = priv.uid() and m.activo and k.activo
$$;
revoke all on function priv.estudiantes_calificables_base() from public, anonymous;
grant execute on function priv.estudiantes_calificables_base() to authenticated;
do $$
declare p record; q text;
begin
  for p in select c.relname, pol.polname, pg_get_expr(pol.polqual, pol.polrelid) as qual
             from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and pol.polcmd = 'r'
              and pg_get_expr(pol.polqual, pol.polrelid) like '%priv.puede_calificar(estudiante_id)%' loop
    q := replace(p.qual, 'priv.puede_calificar(estudiante_id)', '(estudiante_id IN (SELECT priv.estudiantes_calificables_base()))');
    execute format('alter policy %I on public.%I using (%s)', p.polname, p.relname, q);
  end loop;
end $$;

-- ---------- B4) Índices y fechas en hora de Colombia ----------
create index if not exists asistencia_col_fecha on public.asistencia (colegio_id, fecha);
create index if not exists pagos_concepto on public.pagos (concepto_id);
create index if not exists notas_asignatura on public.notas (asignatura_id);
create index if not exists miembros_user_col on public.miembros (user_id, colegio_id) where activo;
alter table public.pagos alter column fecha set default priv.hoy_co();
alter table public.plataforma_pagos alter column fecha set default priv.hoy_co();
alter table public.actas_comision alter column fecha set default priv.hoy_co();
alter table public.estudiantes alter column fecha_matricula set default priv.hoy_co();

commit;
notify pgrst, 'reload schema';
