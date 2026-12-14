-- 058: los estudiantes de prueba (control) no cuentan en resúmenes, planes, ranking, campus ni cierre de semestre
begin;
CREATE OR REPLACE FUNCTION public.estado_colegio(p_colegio uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k colegios; cfg plataforma_config; pc plataforma_comprobantes; e text;
begin
  if not (priv.es_miembro_base(p_colegio) or priv.es_superadmin()) then raise exception 'Sin permiso'; end if;
  select * into k from colegios where id = p_colegio;
  select * into cfg from plataforma_config where id = 1;
  select * into pc from plataforma_comprobantes where colegio_id = p_colegio order by creado_en desc limit 1;
  e := priv.estado_cobro(k.activo, k.demo, k.pagado_hasta);
  return json_build_object('cobro', e, 'en_mora', e = 'cerrada', 'demo', k.demo, 'plan_max', k.plan_max,
    'pagado_hasta', k.pagado_hasta, 'dias', case when e = 'aviso' then 10 - priv.dias_sin_pago(k.pagado_hasta) else null end,
    'meses_debe', case when e in ('aviso', 'cerrada') or current_date > k.pagado_hasta then priv.meses_debe(k.pagado_hasta) else 0 end,
    'valor_mes', precio_plan(k.plan_max), 'en_prueba', priv.en_prueba(p_colegio), 'prueba_hasta', k.prueba_hasta,
    'dias_prueba', case when priv.en_prueba(p_colegio) then greatest(0, k.prueba_hasta - priv.hoy_co()) end,
    'directivo', priv.es_directivo_base(p_colegio),
    'llave', cfg.llave, 'titular', cfg.titular, 'bold_url', cfg.bold_url, 'whatsapp', coalesce(cfg.whatsapp, '3044375758'),
    'comprobante', case when pc.id is null then null else json_build_object('estado', pc.estado, 'fecha', pc.creado_en, 'respuesta', pc.respuesta, 'valor', pc.valor) end,
    'activos', case when priv.acceso_ok(k.activo, k.demo, k.pagado_hasta) then (select count(*) from estudiantes s where s.colegio_id = p_colegio and s.estado = 'Activo' and not coalesce(s.control,false)) end);
end $function$

;

CREATE OR REPLACE FUNCTION public.mi_suscripcion(p_colegio uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k colegios;
begin
  if not priv.es_directivo_base(p_colegio) then raise exception 'Sin permiso'; end if;
  select * into k from colegios where id = p_colegio;
  return json_build_object(
    'pagado_hasta', k.pagado_hasta, 'cobro', priv.estado_cobro(k.activo, k.demo, k.pagado_hasta),
    'meses_pendientes', case when current_date > k.pagado_hasta then priv.meses_debe(k.pagado_hasta) else 0 end,
    'en_mora', priv.en_mora(p_colegio), 'en_prueba', priv.en_prueba(p_colegio), 'prueba_hasta', k.prueba_hasta,
    'dias_prueba', case when priv.en_prueba(p_colegio) then greatest(0, k.prueba_hasta - priv.hoy_co()) end, 'demo', k.demo, 'plan_max', k.plan_max, 'valor', precio_plan(k.plan_max),
    'activos', (select count(*) from estudiantes s where s.colegio_id = p_colegio and s.estado = 'Activo' and not coalesce(s.control,false)),
    'ultimos', coalesce((select json_agg(json_build_object('id', id, 'mes', mes, 'valor', valor, 'fecha', fecha, 'medio', medio, 'referencia', referencia) order by mes desc)
                         from (select * from plataforma_pagos where colegio_id = p_colegio order by mes desc limit 12) x), '[]'::json));
end $function$

;

CREATE OR REPLACE FUNCTION public.plan_bajar(p_colegio uuid, p_plan integer)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k colegios; act int;
begin
  if not priv.es_rector(p_colegio) then raise exception 'Solo la rectoría puede cambiar el plan'; end if;
  select * into k from colegios where id = p_colegio;
  if k.demo or k.interna then raise exception 'Este colegio no tiene plan que ajustar'; end if;
  if not priv.plan_valido(p_plan) then raise exception 'Plan no válido'; end if;
  if p_plan >= k.plan_max then raise exception 'Elija un plan menor que el actual'; end if;
  select count(*) into act from estudiantes where colegio_id = p_colegio and estado = 'Activo' and not coalesce(control,false);
  if act > p_plan then raise exception 'Tiene % estudiantes activos: el plan debe ser de al menos ese número', act; end if;
  perform set_config('micolegia.sistema', 'on', true);
  update colegios set plan_max = p_plan where id = p_colegio;
  perform set_config('micolegia.sistema', '', true);
  insert into plataforma_cambios_plan (colegio_id, plan_antes, plan_nuevo, meses, valor, origen, quien)
  values (p_colegio, k.plan_max, p_plan, 0, 0, 'bajada', priv.email_actual());
  return json_build_object('plan_antes', k.plan_max, 'plan', p_plan, 'precio', precio_plan(p_plan));
end $function$

;

CREATE OR REPLACE FUNCTION public.plataforma_resumen()
 RETURNS TABLE(colegio_id uuid, nombre text, ciudad text, activo boolean, estudiantes_activos integer, valor_mensual integer, creado_en timestamp with time zone, anio integer, pagado_hasta date, meses_pendientes integer, plan_max integer, demo boolean, en_mora boolean, cobro text, dias integer, comprobante_id uuid, interna boolean, interna_motivo text, prueba_hasta date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not priv.es_superadmin() then raise exception 'Sin permiso'; end if;
  return query
    select k.id, k.nombre, k.ciudad, k.activo,
           (select count(*)::int from estudiantes s where s.colegio_id = k.id and s.estado = 'Activo' and not coalesce(s.control,false)),
           case when k.demo or k.interna then 0 else precio_plan(k.plan_max) end,
           k.creado_en, k.anio, k.pagado_hasta,
           case when k.demo or k.interna or priv.hoy_co() <= k.pagado_hasta then 0 else priv.meses_debe(k.pagado_hasta) end,
           k.plan_max, k.demo, priv.en_mora(k.id),
           priv.estado_cobro(k.activo, k.demo, k.pagado_hasta),
           case when priv.estado_cobro(k.activo, k.demo, k.pagado_hasta) = 'aviso' then 10 - priv.dias_sin_pago(k.pagado_hasta) end,
           (select pc.id from plataforma_comprobantes pc where pc.colegio_id = k.id and pc.estado = 'Pendiente'),
           k.interna, k.interna_motivo,
           case when not k.interna and k.prueba_hasta >= priv.hoy_co()
                 and not exists (select 1 from plataforma_pagos pp where pp.colegio_id = k.id) then k.prueba_hasta end
    from colegios k order by k.creado_en;
end $function$

;

CREATE OR REPLACE FUNCTION public.plataforma_pruebas_lista()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when not priv.es_superadmin() then null else coalesce(json_agg(json_build_object(
    'colegio_id', k.id, 'nombre', k.nombre, 'ciudad', k.ciudad, 'email', k.registro_email, 'tel', k.registro_tel, 'rector', k.rector_nombre,
    'creado', k.creado_en, 'prueba_hasta', k.prueba_hasta, 'plan_max', k.plan_max, 'en_prueba', priv.en_prueba(k.id),
    'dias', greatest(0, k.prueba_hasta - priv.hoy_co()),
    'estudiantes', (select count(*) from estudiantes s where s.colegio_id = k.id and s.estado = 'Activo' and not coalesce(s.control,false)),
    'pagos', (select count(*) from plataforma_pagos p where p.colegio_id = k.id)) order by k.creado_en desc), '[]'::json) end
  from colegios k where k.prueba_hasta is not null and not k.demo
$function$

;

CREATE OR REPLACE FUNCTION public.resumen_colegio(p_colegio uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k colegios; bajo_hasta numeric; r json;
begin
  select * into k from colegios where id = p_colegio;
  if k.id is null or not (priv.es_directivo(p_colegio) or priv.ve_pagos(p_colegio)) then raise exception 'Sin permiso'; end if;
  select min((e->>'min')::numeric) into bajo_hasta from jsonb_array_elements(k.escala) e where e->>'d' <> 'Bajo';
  with act as (select s.* from estudiantes s where s.colegio_id = p_colegio and s.estado = 'Activo' and not coalesce(s.control,false)),
  gr as (select g.* from grupos g where g.colegio_id = p_colegio),
  -- v0.34: lo esperado son las asignaturas del plan de cada grado (como «Avance por docente»), y solo cuentan esas notas
  par as (select act.id as est, a.id as asig from act join gr on gr.id = act.grupo_id join asignaturas a on a.colegio_id = p_colegio and a.nivel = gr.nivel
          and (cardinality(a.grados) = 0 or gr.grado = any(a.grados))),
  esperadas as (select count(*) n from par),
  registradas as (select count(*) n from notas x join par on par.est = x.estudiante_id and par.asig = x.asignatura_id where x.periodo = k.periodo_actual and x.anio = k.anio),
  defs as (select d.* from definitivas(p_colegio) d join act on act.id = d.estudiante_id join gr on gr.id = act.grupo_id where gr.nivel <> 'preescolar'),
  riesgo as (select act.id, act.nombres || ' ' || act.apellidos as nombre, gr.nombre as grupo, array_agg(a.nombre order by a.orden) as asignaturas
    from defs d join act on act.id = d.estudiante_id join gr on gr.id = act.grupo_id join asignaturas a on a.id = d.asignatura_id
    where d.definitiva < bajo_hasta group by act.id, act.nombres, act.apellidos, gr.nombre having count(*) >= k.max_perdidas)
  select json_build_object('activos', (select count(*) from act), 'grupos', (select count(*) from gr),
    'piar', (select count(*) from act where piar), 'esperadas', (select n from esperadas), 'registradas', (select n from registradas),
    'valor_mensual', precio_plan((select count(*)::int from act)),
    'riesgo', coalesce((select json_agg(riesgo order by grupo, nombre) from riesgo), '[]'::json)) into r;
  return r;
end $function$

;

CREATE OR REPLACE FUNCTION public.gemas_grupo(p_grupo uuid)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(json_agg(json_build_object('estudiante_id', x.id, 'total', coalesce(t.tot, 0), 'semana', coalesce(t.sem, 0)) order by coalesce(t.tot, 0) desc), '[]'::json)
  from estudiantes x
  left join lateral (select sum(cantidad) tot, sum(cantidad) filter (where (creado_en at time zone 'America/Bogota')::date >= priv.lunes_co()) sem
                     from gemas g where g.estudiante_id = x.id) t on true
  where x.grupo_id = p_grupo and x.estado = 'Activo' and not coalesce(x.control,false)
    and (priv.es_directivo(x.colegio_id) or priv.docente_de_grupo(p_grupo))
$function$

;

CREATE OR REPLACE FUNCTION public.campus_participantes(p_grupo uuid, p_asig uuid)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case when not priv.ve_campus(p_grupo, p_asig) then null else coalesce(json_agg(json_build_object(
    'estudiante_id', s.id, 'nombre', s.apellidos || ' ' || s.nombres,
    'acceso_est', (select max(m.ultimo_acceso) from miembros m where m.estudiante_id = s.id and m.rol = 'estudiante'),
    'acceso_acu', (select max(m.ultimo_acceso) from miembros m where m.estudiante_id = s.id and m.rol = 'acudiente'),
    'cuenta_est', exists (select 1 from miembros m where m.estudiante_id = s.id and m.rol = 'estudiante' and m.user_id is not null),
    'vistos', (select count(*) from campus_vistos v join campus_items i on i.id = v.item_id join campus_unidades u on u.id = i.unidad_id where v.estudiante_id = s.id and u.grupo_id = p_grupo and u.asignatura_id = p_asig),
    'entregas', (select count(*) from campus_entregas e join campus_items i on i.id = e.item_id join campus_unidades u on u.id = i.unidad_id where e.estudiante_id = s.id and u.grupo_id = p_grupo and u.asignatura_id = p_asig),
    'ultima_entrega', (select max(e.entregado_en) from campus_entregas e join campus_items i on i.id = e.item_id join campus_unidades u on u.id = i.unidad_id where e.estudiante_id = s.id and u.grupo_id = p_grupo and u.asignatura_id = p_asig)
  ) order by s.apellidos, s.nombres), '[]'::json) end
  from estudiantes s where s.grupo_id = p_grupo and s.estado = 'Activo' and not coalesce(s.control,false)
$function$

;

CREATE OR REPLACE FUNCTION public.cerrar_semestre(p_colegio uuid, p_grupo uuid, p_decisiones jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k colegios; g grupos; d jsonb; e estudiantes; n int := 0; dest uuid;
begin
  if not priv.es_rector(p_colegio) then raise exception 'Solo el rector o la rectora pueden cerrar el semestre'; end if;
  select * into k from colegios where id = p_colegio;
  select * into g from grupos where id = p_grupo and colegio_id = p_colegio;
  if g.id is null or g.nivel <> 'ciclos' or g.periodos is null or not (g.periodos <@ array[1, 2]) then
    raise exception 'El cierre de semestre es para los cursos de ciclos del primer semestre (periodos 1 y 2)';
  end if;
  for d in select * from jsonb_array_elements(p_decisiones) loop
    select * into e from estudiantes where id = (d->>'estudiante_id')::uuid and grupo_id = g.id and estado = 'Activo' and not coalesce(control,false);
    if e.id is null then continue; end if;
    if d->>'resultado' not in ('Promovido', 'No promovido', 'Graduado') then raise exception 'Resultado inválido'; end if;
    insert into historial (colegio_id, estudiante_id, anio, grupo_nombre, grado, nivel, resultado, fecha_matricula, periodos, ciclo)
    values (p_colegio, e.id, k.anio, g.nombre, g.grado, g.nivel, d->>'resultado', e.fecha_matricula, g.periodos, g.ciclo)
    on conflict (estudiante_id, anio, (coalesce(grado, -99))) do update set resultado = excluded.resultado, grupo_nombre = excluded.grupo_nombre,
      periodos = excluded.periodos, ciclo = excluded.ciclo;
    if d->>'resultado' = 'Graduado' then
      update estudiantes set estado = 'Graduado' where id = e.id;
    else
      dest := nullif(d->>'grupo_destino', '')::uuid;
      if dest is not null and not exists (select 1 from grupos x where x.id = dest and x.colegio_id = p_colegio) then raise exception 'Curso de destino inválido'; end if;
      update estudiantes set grupo_id = coalesce(dest, grupo_id),
        situacion = case when d->>'resultado' = 'No promovido' then 'Repitente' else 'Promovido' end
      where id = e.id;
    end if;
    n := n + 1;
  end loop;
  return json_build_object('procesados', n);
end $function$

;

CREATE OR REPLACE FUNCTION public.plataforma_interna(p_colegio uuid, p_interna boolean, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k colegios; act int;
begin
  if not priv.es_superadmin() then raise exception 'Sin permiso'; end if;
  select * into k from colegios where id = p_colegio;
  if k.id is null then raise exception 'Colegio no encontrado'; end if;
  if k.demo then raise exception 'El colegio de demostración no se marca como interno'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escriba el motivo'; end if;
  select count(*) into act from estudiantes s where s.colegio_id = p_colegio and s.estado = 'Activo' and not coalesce(s.control,false);
  perform set_config('micolegia.sistema', 'on', true);
  if k.interna = p_interna then raise exception 'Sin cambios: el colegio ya estaba %', case when p_interna then 'marcado como interno' else 'como cliente normal' end; end if;
  if p_interna then
    update colegios set interna = true, interna_motivo = trim(p_motivo), interna_en = now(),
           interna_por = coalesce((select u.email from neon_auth."user" u where u.id::text = priv.uid()), 'superadministrador'),
           pagado_hasta = date '2099-12-31', prueba_hasta = null, plan_max = 99999, activo = true
     where id = p_colegio;
  else
    update colegios set interna = false, interna_motivo = trim(p_motivo), interna_en = now(),
           interna_por = coalesce((select u.email from neon_auth."user" u where u.id::text = priv.uid()), 'superadministrador'),
           pagado_hasta = (date_trunc('month', priv.hoy_co()) + interval '1 month - 1 day')::date,
           plan_max = case when act <= 100 then 100 when act <= 250 then 250 when act <= 500 then 500 when act <= 1000 then 1000
                           else (ceil(act / 100.0) * 100)::int end
     where id = p_colegio;
  end if;
  perform set_config('micolegia.sistema', '', true);
end $function$

;

commit;
