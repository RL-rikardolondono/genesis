-- 063 · Colegio-IA v0.45.0 (22 dic 2026): cada colegio le pone nombre e imagen propios a su campus (Anglocolombiano: «Akademy»)
begin;
alter table public.colegios add column if not exists campus_nombre text;
alter table public.colegios add column if not exists campus_banner text;
alter table public.colegios drop constraint if exists colegios_campus_nombre_chk;
alter table public.colegios add constraint colegios_campus_nombre_chk check (campus_nombre is null or length(btrim(campus_nombre)) between 2 and 40);
alter table public.colegios drop constraint if exists colegios_campus_banner_chk;
alter table public.colegios add constraint colegios_campus_banner_chk check (campus_banner is null or (campus_banner ~ '^data:image/(png|jpeg|webp);base64,' and length(campus_banner) <= 600000));
grant select (campus_nombre, campus_banner), update (campus_nombre, campus_banner) on public.colegios to authenticated;
update public.colegios set campus_nombre = 'Akademy' where id = '731d5069-9cfe-4eeb-a281-1b2509b63326';
commit;
select nombre, campus_nombre from public.colegios where id = '731d5069-9cfe-4eeb-a281-1b2509b63326';
