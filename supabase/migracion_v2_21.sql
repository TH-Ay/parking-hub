-- v2_21 (15-dic-2026): LÍMITE PARA SOLTAR una reserva propia (que nadie suelte un día ya usado para recuperar cupo).
-- Reglas nuevas, SOLO cuando una persona (no admin) suelta SU PROPIA reserva desde la app:
--   · no se puede soltar una fecha pasada (hora de Chile, hoy_chile()) → "No puedes soltar un día que ya pasó";
--   · el mismo día solo hasta la hora límite → "Solo puedes soltar el día de hoy hasta las HH:MM"
--     (antes de las HH:MM sí; desde las HH:MM en punto ya no).
-- La hora límite es editable por el admin: ajustes.hora_limite_soltar, en MINUTOS DEL DÍA (600 = 10:00),
-- porque ajustes.valor es numeric. Todas las personas con sesión pueden leer solo esa clave.
-- Siguen igual (no pasan por la regla):
--   · el admin quita cualquier reserva a cualquier hora (borrado directo o quitar_reserva);
--   · "Al final sí voy" (al_recuperar) y toda limpieza automática (bajas, cambio de dueño, rotación,
--     préstamo encima, cambiar persona…): corren dentro de funciones security definer o de otro trigger.
-- Las reservas por hora de Especiales (reservas_horas, v2_19) no se tocan.
-- No cambia RLS de reservas ni otras funciones. No borra ni modifica reservas existentes.
-- Pegar completo en Supabase → SQL Editor → Run.

begin;

-- ===== 1. Hora límite en ajustes (minutos del día) =====
insert into public.ajustes (clave, valor) values ('hora_limite_soltar', 600::numeric)
on conflict (clave) do nothing;

-- Todos los que iniciaron sesión pueden LEER esta clave (el admin ya la edita con "admin gestiona ajustes")
drop policy if exists "todos leen hora_limite_soltar" on public.ajustes;
create policy "todos leen hora_limite_soltar" on public.ajustes for select to authenticated
  using (clave = 'hora_limite_soltar');

-- Minutos del día de la hora límite (600 = 10:00 si falta); entre 0 y 1439
create or replace function public.hora_limite_soltar() returns int
language sql security definer set search_path = public stable as $$
  select coalesce(
    (select least(1439, greatest(0, floor(valor)))::int from ajustes where clave = 'hora_limite_soltar'),
    600);
$$;

-- ===== 2. Al SOLTAR (borrar una reserva) =====
-- SECURITY INVOKER a propósito: así current_user dice QUIÉN borra.
--   · Desde la app (PostgREST) current_user = 'authenticated'.
--   · Dentro de una función security definer (al_recuperar, al_cambiar_puesto, al_dar_de_baja,
--     asignar_rotacion, validar_periodo, cambiar_persona, quitar_reserva…) current_user = dueño de la BD.
-- pg_trigger_depth() = 1: el borrado no viene de otro trigger.
create or replace function public.validar_soltar() returns trigger
language plpgsql set search_path = public as $$
declare
  v_limite int;
  v_ahora int;
begin
  if current_user <> 'authenticated' or pg_trigger_depth() > 1 then
    return old; -- limpieza automática o administración directa de la BD
  end if;
  if es_admin() or old.persona_id is distinct from mi_persona_id() then
    return old; -- el admin puede todo; borrar lo de otros ya lo impide el RLS
  end if;

  if old.fecha < hoy_chile() then
    raise exception 'No puedes soltar un día que ya pasó';
  end if;
  if old.fecha = hoy_chile() then
    v_limite := hora_limite_soltar();
    v_ahora := extract(hour from (now() at time zone 'America/Santiago'))::int * 60
             + extract(minute from (now() at time zone 'America/Santiago'))::int;
    if v_ahora >= v_limite then
      raise exception 'Solo puedes soltar el día de hoy hasta las %',
        lpad((v_limite / 60)::text, 2, '0') || ':' || lpad((v_limite % 60)::text, 2, '0');
    end if;
  end if;

  return old;
end $$;

drop trigger if exists validar_soltar on public.reservas;
create trigger validar_soltar before delete on public.reservas
  for each row execute function public.validar_soltar();

commit;
