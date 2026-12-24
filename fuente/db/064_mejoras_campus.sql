-- 064 · Colegio-IA v0.46.0 (24 dic 2026): mejoras antes de cargar los contenidos del campus
--  · Fecha de apertura del campus para estudiantes y familias, y aviso emergente al entrar (por colegio)
--  · Color para destacar contenidos; copiar una unidad a cualquier curso, asignatura o periodo (con sus juegos)
--  · Admisiones: correo automático «Recibimos su solicitud» y los cambios de la solicitud siempre por correo
--  · Bold: si la familia paga dos veces, lo pagado de más se abona a sus siguientes cuotas
begin;

-- 1) Colegio: apertura del campus y aviso emergente
alter table public.colegios add column if not exists campus_desde date;
alter table public.colegios add column if not exists aviso_emergente jsonb;
alter table public.colegios drop constraint if exists colegios_aviso_chk;
alter table public.colegios add constraint colegios_aviso_chk check (aviso_emergente is null or (jsonb_typeof(aviso_emergente) = 'object' and length(aviso_emergente::text) <= 4000));
grant select (campus_desde, aviso_emergente), update (campus_desde, aviso_emergente) on public.colegios to authenticated;

-- 2) Contenidos con color
alter table public.campus_items add column if not exists color text;
alter table public.campus_items drop constraint if exists campus_items_color_chk;
alter table public.campus_items add constraint campus_items_color_chk check (color is null or color in ('azul', 'verde', 'naranja', 'rojo', 'morado'));

-- 3) Copiar unidad: a otro curso, otra asignatura u otro periodo, con juegos y colores
drop function if exists public.campus_copiar_unidad(uuid, uuid, int);
create or replace function public.campus_copiar_unidad(p_unidad uuid, p_grupo uuid, p_periodo int, p_asig uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare u campus_unidades; nu uuid; it campus_items; ni uuid; a uuid;
begin
  select * into u from campus_unidades where id = p_unidad;
  if u.id is null or not priv.ve_campus(u.grupo_id, u.asignatura_id) then raise exception 'Unidad no encontrada'; end if;
  a := coalesce(p_asig, u.asignatura_id);
  if not exists (select 1 from grupos g where g.id = p_grupo and g.colegio_id = u.colegio_id) then raise exception 'Curso no encontrado'; end if;
  if not exists (select 1 from asignaturas x where x.id = a and x.colegio_id = u.colegio_id) then raise exception 'Asignatura no encontrada'; end if;
  if not priv.edita_campus(p_grupo, a) then raise exception 'No tiene permiso para agregar contenidos en ese curso y asignatura'; end if;
  insert into campus_unidades (colegio_id, grupo_id, asignatura_id, anio, periodo, titulo, descripcion, orden, visible, banner, creado_nombre)
  values (u.colegio_id, p_grupo, a, (select anio from colegios where id = u.colegio_id), coalesce(p_periodo, u.periodo), u.titulo, u.descripcion,
          (select coalesce(max(orden), 0) + 1 from campus_unidades where grupo_id = p_grupo and asignatura_id = a), u.visible, u.banner, u.creado_nombre)
  returning id into nu;
  for it in select * from campus_items where unidad_id = u.id order by orden, creado_en loop
    insert into campus_items (colegio_id, unidad_id, tipo, titulo, texto, url, fecha, calificable, intentos, puntos, visible, orden, ver_nota, ver_respuestas, juego, color)
    values (it.colegio_id, nu, it.tipo, it.titulo, it.texto, it.url, it.fecha, it.calificable, it.intentos, it.puntos, it.visible, it.orden, it.ver_nota, it.ver_respuestas, it.juego, it.color)
    returning id into ni;
    if it.tipo = 'cuestionario' then
      perform set_config('micolegia.preg', 'on', true);
      insert into campus_preguntas (item_id, colegio_id, preguntas) select ni, colegio_id, preguntas from campus_preguntas where item_id = it.id;
      update campus_items set n_preg = it.n_preg, puntos = it.puntos where id = ni;
      perform set_config('micolegia.preg', '', true);
    end if;
  end loop;
  return nu;
end $$;
revoke execute on function public.campus_copiar_unidad(uuid, uuid, int, uuid) from public, anonymous;
grant execute on function public.campus_copiar_unidad(uuid, uuid, int, uuid) to authenticated;

-- 4) Admisiones: aviso «Recibimos su solicitud» al enviarla (sale por correo con avisos.mjs)
create or replace function priv.tg_aviso_admision_nueva() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- se inserta directo en la cola: priv.avisar omite a quien hace el cambio (aquí es la misma familia que envía)
  if new.user_id is not null and not exists (select 1 from colegios k where k.id = new.colegio_id and k.demo) then
    insert into avisos_cola (user_id, colegio_id, titulo, cuerpo, url, por_correo)
    values (new.user_id, new.colegio_id, 'Recibimos su solicitud de admisión',
      left('Recibimos la solicitud de admisión de ' || coalesce(new.datos->>'nombres', 'su hijo(a)') || '. El colegio la revisa y le avisará por este medio la fecha de la entrevista. Por ahora no tiene que hacer nada más.', 240), '/', true);
  end if;
  return new;
end $$;
drop trigger if exists zz_aviso_nueva on public.admisiones;
create trigger zz_aviso_nueva after insert on public.admisiones for each row execute function priv.tg_aviso_admision_nueva();

-- 5) Bold: lo pagado de más (pago doble) se abona a las siguientes cuotas con saldo
alter table public.bold_ordenes add column if not exists abonado numeric(12,0) not null default 0;
do $$
declare d text := pg_get_functiondef('public.bold_familia_aplicar(text, text, numeric, text)'::regprocedure);
begin
  if position('abonado' in d) = 0 then
    if position('  update bold_ordenes set estado = case when n = 0 then ''Duplicado'' else ''Aprobada'' end' in d) = 0 then raise exception 'No se encontró dónde agregar el abono del pago doble'; end if;
    d := replace(d, 'declare o bold_ordenes; it jsonb; x record; v numeric; rec int;', 'declare o bold_ordenes; it jsonb; x record; v numeric; rec int; usado numeric := 0; resto numeric; ab numeric := 0; y int;');
    if position('usado numeric' in d) = 0 then raise exception 'No se pudo ajustar las variables del pago'; end if;
    -- lo que se aplica a cada cuota se va sumando
    d := replace(d, '      returning recibo into rec;
      n := n + 1;', '      returning recibo into rec;
      n := n + 1; usado := usado + v;');
    if position('usado := usado + v' in d) = 0 then raise exception 'No se pudo contar lo aplicado'; end if;
    -- lo que sobra (cuotas que ya estaban pagadas) se abona a las siguientes cuotas con saldo de ese estudiante
    d := replace(d, '  update bold_ordenes set estado = case when n = 0 then ''Duplicado'' else ''Aprobada'' end',
'  resto := coalesce(case when p_estado = ''APPROVED'' then p_valor end, o.valor) - usado
           - coalesce((select sum(ds.valor) from doc_solicitudes ds where ds.bold_orden = o.orden and ds.estado = ''Pagado''), 0);
  if resto > 0 and not exists (select 1 from jsonb_array_elements(o.items) z where z.value ? ''doc'') then
    y := (select anio from colegios where id = o.colegio_id);
    for x in select * from estado_cuenta(o.estudiante_id, y) e where e.saldo > 0 order by e.mes nulls first loop
      exit when resto <= 0;
      v := least(resto, x.saldo);
      insert into pagos (colegio_id, estudiante_id, concepto_id, anio, mes, valor, fecha, medio, referencia, observacion, lote)
      values (o.colegio_id, o.estudiante_id, x.concepto_id, y, x.mes, v, priv.hoy_co(), ''Bold'',
              ''Bold '' || o.orden || '' · abono'', ''Pago en línea que ya estaba pagado: se abona a la siguiente cuota'', lote)
      returning recibo into rec;
      resto := resto - v; ab := ab + v; n := n + 1;
    end loop;
  end if;
  update bold_ordenes set abonado = ab where id = o.id;
  update bold_ordenes set estado = case when n = 0 then ''Duplicado'' else ''Aprobada'' end');
    if position('update bold_ordenes set abonado = ab' in d) = 0 then raise exception 'No se pudo agregar el abono'; end if;
    execute d;
  end if;
end $$;

commit;
notify pgrst, 'reload schema';
select 'CHK64' as k,
  (select count(*) from information_schema.columns where table_name = 'colegios' and column_name in ('campus_desde', 'aviso_emergente')) as cols_colegio,
  (select count(*) from information_schema.columns where table_name = 'campus_items' and column_name = 'color') as color,
  position('abonado' in pg_get_functiondef('public.bold_familia_aplicar(text, text, numeric, text)'::regprocedure)) > 0 as abono,
  (select count(*) from pg_trigger where tgname = 'zz_aviso_nueva') as aviso_nueva;
