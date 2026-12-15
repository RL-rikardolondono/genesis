-- 062 · Colegio-IA v0.44.0 (14 dic 2026): juegos en las unidades del campus
-- (memoria, sopa de letras, laberinto, adivina la palabra, ordena las letras y actividades de Wordwall)
begin;
alter table public.campus_items drop constraint if exists campus_items_tipo_check;
alter table public.campus_items add constraint campus_items_tipo_check check (tipo in ('recurso','video','clase','tarea','cuestionario','juego'));
alter table public.campus_items add column if not exists juego jsonb;
alter table public.campus_items drop constraint if exists campus_items_juego_chk;
alter table public.campus_items add constraint campus_items_juego_chk check (juego is null or (jsonb_typeof(juego) = 'object' and pg_column_size(juego) <= 20000));
grant select, insert (juego), update (juego) on public.campus_items to authenticated;

-- el juego debe traer su configuración (o el enlace de Wordwall, que solo puede ser de wordwall.net)
create or replace function priv.tg_campus_items_juego() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.tipo = 'juego' then
    if new.url is not null and new.url !~* '^https://([a-z0-9-]+\.)?wordwall\.net/' then raise exception 'El enlace del juego debe ser de Wordwall (wordwall.net)'; end if;
    if new.url is null and (new.juego is null or coalesce(new.juego->>'clase', '') not in ('memoria','sopa','adivina','ordenar','laberinto')) then raise exception 'Configure el juego'; end if;
  else
    new.juego := null;
  end if;
  return new;
end $$;
drop trigger if exists tg_campus_items_juego on public.campus_items;
create trigger tg_campus_items_juego before insert or update on public.campus_items for each row execute function priv.tg_campus_items_juego();

-- jugar da gemas la primera vez, como abrir un recurso
do $$
declare d text := pg_get_functiondef('public.campus_abrir(uuid, uuid)'::regprocedure);
begin
  if position('''recurso'', ''video'', ''clase'')' in d) = 0 then raise exception 'No se pudo ajustar campus_abrir'; end if;
  execute replace(d, '''recurso'', ''video'', ''clase'')', '''recurso'', ''video'', ''clase'', ''juego'')');
end $$;
commit;
select 'listo' as resultado, (select count(*) from pg_constraint where conname = 'campus_items_tipo_check' and pg_get_constraintdef(oid) like '%juego%') as tipo_ok,
  (select count(*) from information_schema.columns where table_name = 'campus_items' and column_name = 'juego') as columna_ok,
  (position('juego' in pg_get_functiondef('public.campus_abrir(uuid, uuid)'::regprocedure)) > 0) as gemas_ok;
