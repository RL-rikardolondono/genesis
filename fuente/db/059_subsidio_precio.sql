-- 059 · Colegio-IA v0.42.6 (13 dic 2026): el subsidio guarda el PRECIO FINAL que paga la familia.
-- Si el colegio cambia el valor normal o el valor con subsidio en Parametrización, el descuento se recalcula solo:
-- cada estudiante con subsidio paga siempre el valor con subsidio que diga Parametrización
-- (o el valor propio que le escribió el funcionario al matricularlo).
begin;

alter table public.becas add column if not exists precio_final numeric;
alter table public.becas add column if not exists pausa_auto boolean not null default false;

-- base de un cobro para un estudiante (valor por grado si existe)
create or replace function priv.base_concepto(p_conc conceptos, p_est uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((p_conc.valores_grado ->> g.grado::text)::numeric, p_conc.valor)
  from estudiantes s left join grupos g on g.id = s.grupo_id where s.id = p_est
$$;

-- subsidios ya creados: guardar el precio final que hoy resulta
update public.becas b set precio_final = priv.base_concepto(c, b.estudiante_id) - b.valor
  from public.conceptos c
 where b.tipo = 'Subsidio' and b.modo = 'valor' and b.precio_final is null
   and c.colegio_id = b.colegio_id and c.anio = b.anio and c.tipo = b.aplica and c.activo;

-- recalcula los subsidios de un cobro
create or replace function priv.subsidio_recalc(p_conc uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare c conceptos; b record; base numeric; nv numeric; n int := 0;
begin
  select * into c from conceptos where id = p_conc;
  if c.id is null or c.tipo not in ('matricula', 'pension') then return 0; end if;
  for b in select * from becas x where x.colegio_id = c.colegio_id and x.anio = c.anio and x.tipo = 'Subsidio'
             and x.aplica = c.tipo and x.modo = 'valor' and x.precio_final is not null and (x.activa or x.pausa_auto) loop
    base := priv.base_concepto(c, b.estudiante_id);
    nv := base - b.precio_final;
    if nv > 0 then
      if b.valor is distinct from nv or not b.activa then
        update becas set valor = nv, activa = true, pausa_auto = false where id = b.id; n := n + 1;
      end if;
    elsif b.activa then
      update becas set activa = false, pausa_auto = true where id = b.id; n := n + 1;   -- el precio normal ya no supera al subsidiado
    end if;
  end loop;
  return n;
end $$;

create or replace function priv.tg_conc_subsidio() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.tipo not in ('matricula', 'pension') then return new; end if;
  -- quienes tenían el valor con subsidio de Parametrización siguen el valor nuevo
  if new.valor_subsidio is distinct from old.valor_subsidio and old.valor_subsidio is not null and new.valor_subsidio is not null then
    update becas set precio_final = new.valor_subsidio
     where colegio_id = new.colegio_id and anio = new.anio and tipo = 'Subsidio' and aplica = new.tipo and precio_final = old.valor_subsidio;
  end if;
  perform priv.subsidio_recalc(new.id);
  return new;
end $$;
drop trigger if exists tg_conc_subsidio on public.conceptos;
create trigger tg_conc_subsidio after update of valor, valores_grado, valor_subsidio on public.conceptos
  for each row execute function priv.tg_conc_subsidio();

-- al asignar el subsidio se guarda también el precio final
do $$
declare d text := pg_get_functiondef('public.subsidio_aplicar(uuid, jsonb)'::regprocedure);
begin
  if position('precio_final' in d) = 0 then
    if position('mes_desde, mes_hasta, creado_por, creado_nombre)' in d) = 0 or position('1, 12, priv.uid()::text, quien)' in d) = 0 then
      raise exception 'No se pudo ajustar subsidio_aplicar';
    end if;
    d := replace(d, 'mes_desde, mes_hasta, creado_por, creado_nombre)', 'mes_desde, mes_hasta, creado_por, creado_nombre, precio_final)');
    d := replace(d, '1, 12, priv.uid()::text, quien)', '1, 12, priv.uid()::text, quien, sub)');
    execute d;
  end if;
end $$;

revoke all on function priv.subsidio_recalc(uuid) from public;
revoke all on function priv.base_concepto(conceptos, uuid) from public;

commit;
