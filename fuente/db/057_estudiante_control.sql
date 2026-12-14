-- 057 · Colegio-IA v0.42.0 (13 dic 2026): estudiante de prueba (control) en cada curso
-- Para que docentes y administrativos vean la app como la ve un estudiante, con el botón «Ver como estudiante».
-- El estudiante de control no genera cobros, no cuenta para el plan y no se promueve al cerrar el año.
begin;

alter table public.estudiantes add column if not exists control boolean not null default false;

-- cobros: el estudiante de control nunca genera cobros
do $$
declare d text := pg_get_functiondef('priv.cuenta_base(uuid, integer)'::regprocedure);
begin
  if position('s.control' in d) = 0 then
    if (length(d) - length(replace(d, 'where s.cursa', ''))) / length('where s.cursa') <> 1 then raise exception 'No se pudo ajustar cuenta_base'; end if;
    d := replace(d, 'where s.cursa', 'where s.cursa and not coalesce(s.control, false)');
    execute d;
  end if;
end $$;

-- el plan cuenta solo estudiantes reales
do $$
declare d text := pg_get_functiondef('priv.tg_bloqueo()'::regprocedure);
begin
  if position('control' in d) = 0 then
    if position('s.estado = ''Activo'' and s.id <> (r ->> ''id'')::uuid' in d) = 0 then raise exception 'No se pudo ajustar tg_bloqueo'; end if;
    d := replace(d, 's.estado = ''Activo'' and s.id <> (r ->> ''id'')::uuid', 's.estado = ''Activo'' and not coalesce(s.control, false) and s.id <> (r ->> ''id'')::uuid');
    execute d;
  end if;
end $$;

-- crea el estudiante de control de cada curso que aún no lo tenga
create or replace function public.crear_estudiantes_control(p_colegio uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare g grupos; n int := 0; d text;
begin
  if not (priv.es_directivo(p_colegio) or priv.puede(p_colegio, 'matricula')) then raise exception 'Solo los directivos crean los estudiantes de prueba'; end if;
  for g in select * from grupos where colegio_id = p_colegio order by grado, nombre loop
    if exists (select 1 from estudiantes s where s.grupo_id = g.id and s.control and s.estado = 'Activo') then continue; end if;
    d := '9' || lpad((abs(hashtext(g.id::text)) % 1000000000)::text, 9, '0');
    while exists (select 1 from estudiantes s where s.colegio_id = p_colegio and s.doc = d) loop
      d := '9' || lpad(((d::bigint + 7) % 1000000000)::text, 9, '0');
    end loop;
    insert into estudiantes (colegio_id, grupo_id, nombres, apellidos, tipo_doc, doc, fnac, sexo, direccion, barrio, municipio, zona, estrato, eps,
                             jornada, situacion, fecha_matricula, estado, control, acudiente_nombre)
    values (p_colegio, g.id, 'ESTUDIANTE', 'DE PRUEBA ' || g.nombre, 'TI', d, make_date(extract(year from current_date)::int - 10, 1, 1), 'Femenino',
            'NO APLICA', 'NO APLICA', 'NO APLICA', 'Urbana', '1', 'NO APLICA', 'Mañana', 'Antiguo', current_date, 'Activo', true, 'CONTROL DEL COLEGIO');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.crear_estudiantes_control(uuid) from public;
grant execute on function public.crear_estudiantes_control(uuid) to authenticated;

commit;
