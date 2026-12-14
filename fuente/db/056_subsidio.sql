-- 056 · Colegio-IA v0.41.0 (13 dic 2026): subsidio del colegio al matricular
-- Cada concepto (matrícula, pensión) puede tener un «valor con subsidio». El funcionario que matricula marca
-- «Aplica subsidio» y la base crea los descuentos (becas tipo Subsidio, valor fijo) por la diferencia.
begin;

alter table public.conceptos add column if not exists valor_subsidio numeric;
alter table public.conceptos drop constraint if exists conceptos_valor_subsidio_ck;
alter table public.conceptos add constraint conceptos_valor_subsidio_ck check (valor_subsidio is null or (valor_subsidio >= 0 and valor_subsidio = trunc(valor_subsidio)));

create or replace function public.subsidio_aplicar(p_est uuid, p_valores jsonb default null) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare s estudiantes; k colegios; g int; c record; base numeric; sub numeric; n int := 0; quien text;
begin
  select * into s from estudiantes where id = p_est;
  if s.id is null then raise exception 'Estudiante no encontrado'; end if;
  if not (priv.puede(s.colegio_id, 'matricula') or priv.puede(s.colegio_id, 'becas')) then raise exception 'No tiene permiso para asignar el subsidio'; end if;
  if s.estado <> 'Activo' then raise exception 'El subsidio se asigna a estudiantes matriculados'; end if;
  select * into k from colegios where id = s.colegio_id;
  select grado into g from grupos where id = s.grupo_id;
  quien := coalesce((select max(m.nombre) from miembros m where m.colegio_id = s.colegio_id and m.user_id = priv.uid()), 'SISTEMA');
  perform pg_advisory_xact_lock(hashtext('becas' || p_est::text));
  for c in select * from conceptos x where x.colegio_id = s.colegio_id and x.anio = k.anio and x.activo and x.tipo in ('matricula', 'pension') loop
    -- el valor con subsidio: el que escribió el funcionario o, si no, el de Parametrización
    sub := coalesce(nullif(p_valores ->> c.tipo, '')::numeric, c.valor_subsidio);
    if sub is null then continue; end if;
    if sub < 0 or sub <> trunc(sub) then raise exception 'El valor con subsidio va en pesos enteros y no puede ser negativo'; end if;
    base := coalesce((c.valores_grado ->> g::text)::numeric, c.valor);
    if base - sub <= 0 then continue; end if;
    -- ya tiene el subsidio de ese cobro este año
    if exists (select 1 from becas b where b.estudiante_id = p_est and b.anio = k.anio and b.activa and b.tipo = 'Subsidio' and b.aplica = c.tipo) then continue; end if;
    -- no sobre cobros ya pagados
    if exists (select 1 from pagos p where p.estudiante_id = p_est and p.anio = k.anio and not p.anulado and p.concepto_id = c.id) then continue; end if;
    insert into becas (colegio_id, estudiante_id, anio, tipo, motivo, modo, valor, aplica, mes_desde, mes_hasta, creado_por, creado_nombre)
    values (s.colegio_id, p_est, k.anio, 'Subsidio', 'SUBSIDIO DEL COLEGIO', 'valor', base - sub, c.tipo, 1, 12, priv.uid()::text, quien);
    n := n + 1;
  end loop;
  return n;
end $$;
drop function if exists public.subsidio_aplicar(uuid);
revoke all on function public.subsidio_aplicar(uuid, jsonb) from public;
grant execute on function public.subsidio_aplicar(uuid, jsonb) to authenticated;

-- el cierre de año copia también el valor con subsidio
do $$
declare d text := pg_get_functiondef('public.cerrar_anio(uuid, jsonb)'::regprocedure);
begin
  if position('valor_subsidio' in d) = 0 then
    if position('mes_cobro, meses, orden, activo)' in d) = 0 or position('c.mes_cobro, c.meses, c.orden, c.activo' in d) = 0 then raise exception 'No se pudo ajustar cerrar_anio'; end if;
    d := replace(d, 'mes_cobro, meses, orden, activo)', 'mes_cobro, meses, orden, activo, valor_subsidio)');
    d := replace(d, 'c.mes_cobro, c.meses, c.orden, c.activo', 'c.mes_cobro, c.meses, c.orden, c.activo, c.valor_subsidio');
    execute d;
  end if;
end $$;

-- Colegio Cristiano Anglocolombiano: valores con subsidio 2027 (matrícula $390.000, pensión $280.000)
update public.conceptos c set valor_subsidio = case c.tipo when 'matricula' then 390000 when 'pension' then 280000 end
 where c.anio = 2027 and c.tipo in ('matricula', 'pension') and c.colegio_id in (select k.id from colegios k where k.nombre ilike '%ANGLOCOLOMBIANO%' and not k.demo);

commit;
