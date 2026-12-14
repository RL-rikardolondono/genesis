-- 060 · Colegio-IA v0.42.7 (13 dic 2026): por orden del señor se quitan TODOS los estudiantes de prueba (control)
-- y se apaga «Ver como estudiante» en la app (el botón ya no aparece, así no se vuelven a crear).
begin;
delete from public.estudiantes where control;
commit;
