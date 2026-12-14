-- 055 · Colegio-IA v0.40.0 (13 dic 2026): antiguos «por matricular» después del cierre de año
-- Al cerrar el año, los promovidos y no promovidos pasan al año nuevo en estado «Pendiente» (por matricular):
-- no salen en las listas de clase, no generan cobros del año nuevo y la familia conserva su estado de cuenta y sus documentos.
-- La secretaría los matricula (abre la ficha, guarda, imprime contrato y pagaré) o registra el retiro.
-- Los que ya confirmaron la renovación en la matrícula en línea pasan directo como «Activo».
begin;

alter table public.estudiantes drop constraint if exists estudiantes_estado_check;
alter table public.estudiantes add constraint estudiantes_estado_check check (estado in ('Activo', 'Retirado', 'Graduado', 'Pendiente'));

-- cobros: el estudiante por matricular no genera cobros (lo ya causado de años anteriores se mantiene por historial)
do $$
declare d text := pg_get_functiondef('priv.cuenta_base(uuid, integer)'::regprocedure);
begin
  if position('s.estado <> ''Pendiente''' in d) = 0 then
    if (length(d) - length(replace(d, 'where s.cursa', ''))) / length('where s.cursa') <> 1 then raise exception 'No se pudo ajustar cuenta_base'; end if;
    d := replace(d, 'where s.cursa', 'where s.cursa and (s.estado <> ''Pendiente'' or p_anio < s.anio_col)');
    d := replace(d, 'select e.*, k.dia_limite_pago as dia,', 'select e.*, k.dia_limite_pago as dia, k.anio as anio_col,');
    execute d;
  end if;
end $$;

-- cierre de año: los que siguen quedan «Pendiente» salvo que ya hayan confirmado la renovación
do $$
declare d text := pg_get_functiondef('public.cerrar_anio(uuid, jsonb)'::regprocedure);
begin
  if position('''Pendiente''' in d) = 0 then
    if (length(d) - length(replace(d, 'fecha_matricula = make_date(v_k.anio + 1, 1, 1)', ''))) / length('fecha_matricula = make_date(v_k.anio + 1, 1, 1)') <> 1 then raise exception 'No se pudo ajustar cerrar_anio'; end if;
    d := replace(d, 'fecha_matricula = make_date(v_k.anio + 1, 1, 1)', 'fecha_matricula = make_date(v_k.anio + 1, 1, 1),
        estado = case when exists (select 1 from matricula_linea ml where ml.estudiante_id = v_e.id and ml.anio = v_k.anio + 1 and ml.confirmada_en is not null) then ''Activo'' else ''Pendiente'' end');
    execute d;
  end if;
end $$;

commit;
