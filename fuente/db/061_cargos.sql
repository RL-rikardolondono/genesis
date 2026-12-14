-- 061 · Colegio-IA v0.43.0 (14 dic 2026): título de quien firma («Director(a)») y nombre propio del cargo
begin;
alter table public.colegios add column if not exists titulo_rector text;
grant select (titulo_rector), update (titulo_rector) on public.colegios to authenticated;
alter table public.miembros add column if not exists cargo text;

-- Colegio Cristiano Anglocolombiano
select set_config('micolegia.sistema', 'on', true);
update public.colegios set titulo_rector = 'Director(a)', rector_nombre = 'ENNA SOFÍA PÉREZ'
 where id = '731d5069-9cfe-4eeb-a281-1b2509b63326';
-- la profesora Enna Sofía Pérez: Director(a), solo lo académico (perfil de coordinación, sin pagos ni costos)
update public.miembros set rol = 'coordinador', cargo = 'DIRECTOR(A)', nombre = 'ENNA SOFÍA PÉREZ'
 where colegio_id = '731d5069-9cfe-4eeb-a281-1b2509b63326' and lower(email) = 'rector@anglocolombiano.com' and rol = 'rector';
-- Directores administrativos con acceso pleno
update public.miembros set cargo = 'DIRECTOR(A) ADMINISTRATIVO(A)'
 where colegio_id = '731d5069-9cfe-4eeb-a281-1b2509b63326' and lower(email) = 'rikardolondono@gmail.com' and rol = 'rector';
insert into public.miembros (colegio_id, email, nombre, rol, cargo)
select '731d5069-9cfe-4eeb-a281-1b2509b63326', 'linzyhumanidades@gmail.com', 'LINZAHY ADRIANA LONDOÑO MARTÍNEZ', 'rector', 'DIRECTOR(A) ADMINISTRATIVO(A)'
 where not exists (select 1 from public.miembros where colegio_id = '731d5069-9cfe-4eeb-a281-1b2509b63326' and lower(email) = 'linzyhumanidades@gmail.com' and rol = 'rector');
select set_config('micolegia.sistema', '', true);
commit;
select nombre, email, rol, cargo, codigo, user_id is not null as activa from public.miembros
 where colegio_id = '731d5069-9cfe-4eeb-a281-1b2509b63326' and rol in ('rector','coordinador') order by rol, nombre;
