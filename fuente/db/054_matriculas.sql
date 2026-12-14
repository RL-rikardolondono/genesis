-- 054 · Colegio-IA v0.39.0 (13 dic 2026): botón «Matrículas»
-- La secretaría matricula en la oficina a un estudiante NUEVO para el año siguiente (2027) con la misma ficha de siempre.
-- Queda como solicitud «Admitida» (origen «oficina») y entra a su curso al cerrar el año, con «Matricular».
begin;

alter table public.admisiones add column if not exists origen text not null default 'familia';
alter table public.admisiones drop constraint if exists admisiones_origen_ck;
alter table public.admisiones add constraint admisiones_origen_ck check (origen in ('familia', 'oficina'));

create or replace function public.admision_oficina(p_colegio uuid, p_grado int, p_datos jsonb, p_acudientes jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare k colegios; d jsonb := coalesce(p_datos, '{}'); a jsonb := coalesce(p_acudientes, '[]'); c text; an int; correo text; nid uuid;
begin
  if priv.uid() is null then raise exception 'Debe iniciar sesión'; end if;
  if not (priv.puede(p_colegio, 'matricula') or priv.es_directivo(p_colegio)) then raise exception 'No tiene permiso para matricular'; end if;
  select * into k from colegios where id = p_colegio and activo;
  if k.id is null then raise exception 'Colegio no encontrado'; end if;
  an := k.anio + 1;
  if not exists (select 1 from grupos g where g.colegio_id = k.id and g.grado = p_grado) then raise exception 'Elija un grado que ofrezca el colegio'; end if;
  foreach c in array array['nombres', 'apellidos', 'tipo_doc', 'doc', 'fnac', 'sexo', 'direccion', 'municipio'] loop
    if btrim(coalesce(d->>c, '')) = '' then raise exception 'Falta un dato obligatorio del estudiante: %', replace(c, '_', ' '); end if;
  end loop;
  if not (d->>'tipo_doc' in ('RC', 'NUIP', 'TI', 'CC', 'CE', 'PPT')) then raise exception 'Tipo de documento no válido'; end if;
  if not (d->>'sexo' in ('Femenino', 'Masculino')) then raise exception 'Elija el sexo del estudiante'; end if;
  if (d->>'fnac')::date > current_date or (d->>'fnac')::date < current_date - interval '80 years' then raise exception 'Revise la fecha de nacimiento'; end if;
  if jsonb_typeof(a) <> 'array' or jsonb_array_length(a) = 0 or btrim(coalesce(a->0->>'nombres', '')) = '' or btrim(coalesce(a->0->>'doc', '')) = '' or btrim(coalesce(a->0->>'telefono', '')) = '' then
    raise exception 'Escriba los datos del acudiente: nombre, documento y teléfono';
  end if;
  if jsonb_array_length(a) > 4 then raise exception 'Máximo cuatro acudientes'; end if;
  d := jsonb_set(d, '{doc}', to_jsonb(regexp_replace(d->>'doc', '[\s.]', '', 'g')));
  if exists (select 1 from estudiantes s where s.colegio_id = k.id and s.doc = d->>'doc') then
    raise exception 'Ese documento ya está en la lista de estudiantes. Si es antiguo, renuévelo en Matrículas › Matricular antiguos';
  end if;
  if exists (select 1 from admisiones x where x.colegio_id = k.id and x.anio = an and x.estado not in ('No admitida', 'Retirada') and x.datos->>'doc' = d->>'doc') then
    raise exception 'Ya hay una matrícula o solicitud % con ese documento (véala en Admisiones)', an;
  end if;
  -- los campos de la ficha; nombres y lugares en mayúscula (como la ficha de matrícula)
  d := (select coalesce(jsonb_object_agg(x.key, case when x.key in ('nombres', 'apellidos', 'lugar_expedicion', 'lugar_nacimiento', 'direccion', 'barrio', 'municipio', 'eps',
                                                                     'institucion_procedencia', 'autoriza_por') then to_jsonb(upper(btrim(x.value))) else to_jsonb(btrim(x.value)) end), '{}')
        from jsonb_each_text(d) x
        where x.key in ('nombres', 'apellidos', 'tipo_doc', 'doc', 'lugar_expedicion', 'fnac', 'lugar_nacimiento', 'sexo', 'pais_origen', 'direccion', 'barrio', 'municipio', 'zona',
                        'estrato', 'telefono', 'email', 'etnia', 'victima_conflicto', 'eps', 'rh', 'sisben', 'discapacidad', 'capacidades_excepcionales', 'condicion_especial',
                        'piar', 'recomendaciones_medicas', 'jornada', 'situacion', 'institucion_procedencia', 'autoriza_datos', 'autoriza_imagen', 'autoriza_por', 'autoriza_fecha')
          and x.value is not null and btrim(x.value) <> '');
  d := jsonb_set(d, '{email}', to_jsonb(lower(coalesce(d->>'email', ''))));
  a := (select jsonb_agg(jsonb_build_object('parentesco', upper(btrim(coalesce(x->>'parentesco', ''))), 'nombres', upper(btrim(coalesce(x->>'nombres', ''))),
          'tipo_doc', coalesce(nullif(x->>'tipo_doc', ''), 'CC'), 'doc', regexp_replace(coalesce(x->>'doc', ''), '[\s.]', '', 'g'), 'telefono', btrim(coalesce(x->>'telefono', '')),
          'email', lower(btrim(coalesce(x->>'email', ''))), 'direccion', upper(btrim(coalesce(x->>'direccion', ''))), 'ocupacion', upper(btrim(coalesce(x->>'ocupacion', ''))),
          'responsable_pago', coalesce((x->>'responsable_pago')::boolean, false)) order by o)
        from jsonb_array_elements(a) with ordinality as e(x, o) where btrim(coalesce(x->>'nombres', '')) <> '');
  -- correo para el acceso de la familia: el del responsable de pagos (o el primero que tenga)
  select lower(btrim(x->>'email')) into correo from jsonb_array_elements(a) with ordinality as e(x, o)
   where btrim(coalesce(x->>'email', '')) <> '' order by (x->>'responsable_pago')::boolean desc, o limit 1;
  insert into admisiones (colegio_id, anio, user_id, email, grado, datos, acudientes, estado, origen)
  values (k.id, an, priv.uid(), coalesce(correo, ''), p_grado, d, a, 'Admitida', 'oficina')
  returning id into nid;
  return nid;
end $$;
revoke all on function public.admision_oficina(uuid, int, jsonb, jsonb) from public;
grant execute on function public.admision_oficina(uuid, int, jsonb, jsonb) to authenticated;

-- Matricular: la de la oficina trae la ficha completa y el acceso de la familia es por su correo (no por la cuenta de quien la registró)
create or replace function public.admision_matricular(p_id uuid, p_grupo uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare ad admisiones; k colegios; g grupos; d jsonb; e uuid; x jsonb; o int := 0; resp boolean; nombre text; rol_f text;
begin
  select * into ad from admisiones where id = p_id for update;
  if ad.id is null then raise exception 'Solicitud no encontrada'; end if;
  if not (priv.puede(ad.colegio_id, 'matricula') or priv.es_directivo(ad.colegio_id)) then raise exception 'No tiene permiso para matricular'; end if;
  if ad.estado <> 'Admitida' then raise exception 'Primero marque la solicitud como Admitida'; end if;
  select * into k from colegios where id = ad.colegio_id;
  if ad.anio > k.anio then raise exception 'La solicitud es para el año %. Se matricula cuando el colegio cierre el año % (Parametrización › Cierre de año)', ad.anio, k.anio; end if;
  select * into g from grupos where id = p_grupo and colegio_id = ad.colegio_id;
  if g.id is null then raise exception 'Elija el curso'; end if;
  if exists (select 1 from estudiantes s where s.colegio_id = ad.colegio_id and s.doc = ad.datos->>'doc') then
    raise exception 'Ya existe un estudiante con el documento %. Revíselo en Estudiantes y matrícula', ad.datos->>'doc';
  end if;
  d := ad.datos;
  insert into estudiantes (colegio_id, grupo_id, nombres, apellidos, tipo_doc, doc, lugar_expedicion, fnac, lugar_nacimiento, sexo, direccion, barrio, municipio, zona,
    estrato, telefono, email, eps, rh, sisben, institucion_procedencia, condicion_especial, recomendaciones_medicas, jornada, situacion, fecha_matricula,
    acudiente_nombre, acudiente_tel, estado)
  values (ad.colegio_id, g.id, d->>'nombres', d->>'apellidos', d->>'tipo_doc', d->>'doc', d->>'lugar_expedicion', (d->>'fnac')::date, d->>'lugar_nacimiento', d->>'sexo',
    d->>'direccion', d->>'barrio', d->>'municipio', d->>'zona', d->>'estrato', d->>'telefono', nullif(d->>'email', ''), d->>'eps', d->>'rh', d->>'sisben',
    d->>'institucion_procedencia', d->>'condicion_especial', d->>'recomendaciones_medicas', d->>'jornada', 'Nuevo', priv.hoy_co(),
    ad.acudientes->0->>'nombres', ad.acudientes->0->>'telefono', 'Activo')
  returning id into e;
  if ad.origen = 'oficina' then
    update estudiantes s set pais_origen = coalesce(r.pais_origen, s.pais_origen), etnia = coalesce(r.etnia, s.etnia), victima_conflicto = coalesce(r.victima_conflicto, s.victima_conflicto),
      discapacidad = coalesce(r.discapacidad, s.discapacidad), capacidades_excepcionales = coalesce(r.capacidades_excepcionales, s.capacidades_excepcionales),
      piar = coalesce(r.piar, s.piar), situacion = coalesce(r.situacion, s.situacion), autoriza_datos = coalesce(r.autoriza_datos, s.autoriza_datos),
      autoriza_imagen = coalesce(r.autoriza_imagen, s.autoriza_imagen), autoriza_por = coalesce(r.autoriza_por, s.autoriza_por), autoriza_fecha = coalesce(r.autoriza_fecha, s.autoriza_fecha)
    from jsonb_populate_record(null::estudiantes, d - 'id' - 'colegio_id' - 'grupo_id' - 'estado') r where s.id = e;
  end if;
  resp := not exists (select 1 from jsonb_array_elements(ad.acudientes) y where (y->>'responsable_pago')::boolean);
  for x in select * from jsonb_array_elements(ad.acudientes) loop
    o := o + 1;
    insert into acudientes (colegio_id, estudiante_id, orden, parentesco, nombres, tipo_doc, doc, telefono, email, direccion, ocupacion, responsable_pago)
    values (ad.colegio_id, e, o, nullif(x->>'parentesco', ''), x->>'nombres', coalesce(nullif(x->>'tipo_doc', ''), 'CC'), x->>'doc', x->>'telefono', nullif(x->>'email', ''),
            nullif(x->>'direccion', ''), nullif(x->>'ocupacion', ''), coalesce((x->>'responsable_pago')::boolean, false) or (resp and o = 1));
  end loop;
  rol_f := case when ad.grado >= 21 then 'estudiante' else 'acudiente' end;
  if ad.origen = 'oficina' then
    -- acceso de la familia con el correo del acudiente (sin cuenta ligada: entra con su correo o con un código)
    if btrim(coalesce(ad.email, '')) <> '' and not exists (select 1 from miembros m where m.colegio_id = ad.colegio_id and m.rol = rol_f and m.estudiante_id = e and lower(m.email) = lower(ad.email)) then
      nombre := coalesce((select y->>'nombres' from jsonb_array_elements(ad.acudientes) y where lower(y->>'email') = lower(ad.email) limit 1), ad.acudientes->0->>'nombres');
      insert into miembros (colegio_id, email, nombre, rol, estudiante_id) values (ad.colegio_id, ad.email, upper(nombre), rol_f, e);
    end if;
    perform set_config('micolegia.sistema', 'on', true);
  else
    -- acceso de la familia con la cuenta que hizo la solicitud
    nombre := coalesce((select name from neon_auth."user" where id::text = ad.user_id), ad.acudientes->0->>'nombres', ad.email);
    if not exists (select 1 from miembros m where m.colegio_id = ad.colegio_id and m.rol = rol_f and m.estudiante_id = e and lower(m.email) = lower(ad.email)) then
      insert into miembros (colegio_id, email, nombre, rol, estudiante_id) values (ad.colegio_id, ad.email, upper(nombre), rol_f, e);
    end if;
    perform set_config('micolegia.sistema', 'on', true);
    update miembros set user_id = ad.user_id where colegio_id = ad.colegio_id and rol = rol_f and estudiante_id = e and lower(email) = lower(ad.email) and user_id is null;
  end if;
  update admisiones set estado = 'Matriculada', estudiante_id = e where id = ad.id;
  perform set_config('micolegia.sistema', '', true);
  return e;
end $$;

-- Contrato de la renovación: la secretaría lo genera para el año que se matricula aunque la matrícula en línea esté cerrada
do $$
declare d text := pg_get_functiondef('public.contrato_datos(uuid)'::regprocedure);
begin
  if (length(d) - length(replace(d, 'return jsonb_build_object(', ''))) / length('return jsonb_build_object(') <> 1 then raise exception 'No se pudo preparar contrato_datos con año'; end if;
  d := replace(d, 'public.contrato_datos(p_est uuid)', 'public.contrato_datos(p_est uuid, p_anio integer)');
  d := replace(d, 'return jsonb_build_object(', 'if p_anio is not null and (priv.puede(s.colegio_id, ''matricula'') or priv.ve_pagos(s.colegio_id)) and p_anio in (k.anio, k.anio + 1) then y := p_anio; end if;
  return jsonb_build_object(');
  execute d;
end $$;
revoke all on function public.contrato_datos(uuid, integer) from public;
grant execute on function public.contrato_datos(uuid, integer) to authenticated;

commit;
