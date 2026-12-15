-- v2_20 (15-dic-2026): LÍMITE SEMANAL GESTIONABLE por el admin (antes: "máximo 1 día por semana" fijo).
-- Semana = lunes a viernes. El límite que aplica a una fecha es:
--   · si es DÍA SIN LÍMITE (una fecha puntual, o un día de la semana para todas las semanas) → sin límite;
--   · si no → el del RANGO DE SEMANAS que la contenga (tabla limite_semanas);
--   · si no hay rango → el GENERAL (ajustes.max_dias_semana, parte en 1).
-- Los días sin límite se pueden tomar aunque ya se haya usado el cupo, y NO consumen cupo.
-- No hay regla de días seguidos (se había quitado en la v2_6; aquí tampoco existe).
-- validar_reserva se reemplaza COMPLETA partiendo de la v2_10: las demás reglas quedan iguales.
-- No borra ni modifica reservas existentes.
-- Pegar completo en Supabase → SQL Editor → Run.

begin;

-- ===== 1. Límite general en ajustes =====
-- ajustes = (clave text primary key, valor numeric not null), creada en la v2_1
insert into public.ajustes (clave, valor) values ('max_dias_semana', 1::numeric)
on conflict (clave) do nothing;

-- Todos los que iniciaron sesión pueden LEER esta clave (el resto de ajustes sigue solo para el admin)
drop policy if exists "todos leen max_dias_semana" on public.ajustes;
create policy "todos leen max_dias_semana" on public.ajustes for select to authenticated
  using (clave = 'max_dias_semana');

-- ===== 2. Límites por rango de semanas =====
create table if not exists public.limite_semanas (
  id serial primary key,
  desde date not null,           -- lunes de la semana inicial
  hasta date not null,           -- viernes de la semana final
  max_dias int not null check (max_dias >= 1),
  motivo text,
  created_at timestamptz not null default now(),
  constraint limite_semanas_orden check (desde <= hasta),
  constraint limite_semanas_lunes check (extract(isodow from desde) = 1),
  constraint limite_semanas_viernes check (extract(isodow from hasta) = 5),
  -- Dos rangos no pueden cruzarse
  constraint limite_semanas_sin_cruce exclude using gist (daterange(desde, hasta, '[]') with &&)
);

-- Mensajes claros en español (las restricciones de arriba son el respaldo)
create or replace function public.validar_limite_semanas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_otro limite_semanas;
begin
  if new.desde > new.hasta then
    raise exception 'La semana inicial debe ser anterior o igual a la semana final';
  end if;
  if new.max_dias is null or new.max_dias < 1 then
    raise exception 'El límite debe ser de al menos 1 día por semana';
  end if;
  select * into v_otro from limite_semanas l
   where l.id is distinct from new.id
     and daterange(l.desde, l.hasta, '[]') && daterange(new.desde, new.hasta, '[]')
   order by l.desde limit 1;
  if found then
    raise exception 'Ese rango se cruza con otro ya cargado (del % al %)',
      to_char(v_otro.desde, 'DD-MM-YYYY'), to_char(v_otro.hasta, 'DD-MM-YYYY');
  end if;
  return new;
end $$;

drop trigger if exists validar_limite_semanas on public.limite_semanas;
create trigger validar_limite_semanas before insert or update on public.limite_semanas
  for each row execute function public.validar_limite_semanas();

-- ===== 3. Días sin límite =====
create table if not exists public.dias_sin_limite (
  id serial primary key,
  fecha date unique,                                         -- una fecha puntual
  dia_semana int unique check (dia_semana between 1 and 5),  -- o un día para todas las semanas (1 = lunes … 5 = viernes)
  motivo text,
  created_at timestamptz not null default now(),
  constraint dias_sin_limite_uno check (num_nonnulls(fecha, dia_semana) = 1)
);

-- ===== 4. Permisos: todos leen; solo el admin cambia =====
alter table public.limite_semanas enable row level security;
alter table public.dias_sin_limite enable row level security;

drop policy if exists "todos leen limite_semanas" on public.limite_semanas;
create policy "todos leen limite_semanas" on public.limite_semanas for select to authenticated using (true);
drop policy if exists "admin gestiona limite_semanas" on public.limite_semanas;
create policy "admin gestiona limite_semanas" on public.limite_semanas for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

drop policy if exists "todos leen dias_sin_limite" on public.dias_sin_limite;
create policy "todos leen dias_sin_limite" on public.dias_sin_limite for select to authenticated using (true);
drop policy if exists "admin gestiona dias_sin_limite" on public.dias_sin_limite;
create policy "admin gestiona dias_sin_limite" on public.dias_sin_limite for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- ===== 5. Funciones de apoyo =====
-- ¿Esa fecha es día sin límite? (fecha puntual o su día de la semana)
create or replace function public.es_dia_sin_limite(p_fecha date) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from dias_sin_limite
                 where fecha = p_fecha or dia_semana = extract(isodow from p_fecha)::int);
$$;

-- Días por semana que aplican a la semana de esa fecha: rango de semanas > general (1 si falta)
-- ajustes.valor es numeric (v2_1): se baja al entero (floor, no redondeo) y nunca queda bajo 1
create or replace function public.limite_de_semana(p_fecha date) returns int
language sql security definer set search_path = public stable as $$
  select coalesce(
    (select max_dias from limite_semanas where p_fecha between desde and hasta limit 1),
    (select greatest(1, floor(valor))::int from ajustes where clave = 'max_dias_semana'),
    1);
$$;

-- ===== 6. Al TOMAR (se reemplaza la función completa; base = v2_10) =====
create or replace function public.validar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_limite date := (date_trunc('week', hoy_chile()) + interval '11 days')::date; -- viernes de la próxima semana
  v_feriado text;
  v_max int;
  v_usados int;
begin
  if new.fecha < hoy_chile() then
    raise exception 'No puedes tomar estacionamientos en fechas pasadas';
  end if;
  if extract(isodow from new.fecha) > 5 then
    raise exception 'Solo se pueden tomar estacionamientos de lunes a viernes';
  end if;
  select nombre into v_feriado from feriados where fecha = new.fecha;
  if v_feriado is not null then
    raise exception 'Ese día es feriado (%)', v_feriado;
  end if;
  if new.fecha > v_limite then
    raise exception 'Solo puedes tomar hasta el viernes de la próxima semana (%)', to_char(v_limite, 'DD-MM');
  end if;
  if exists (select 1 from estacionamientos where id = new.estacionamiento_id and dueno_id = new.persona_id) then
    raise exception 'Este estacionamiento ya es tuyo: recupéralo desde "Lo tuyo"';
  end if;
  if es_de_rotacion(new.estacionamiento_id, new.fecha) then
    raise exception 'Este estacionamiento está reservado para la rotación (lista de espera)';
  end if;
  if not libre_para_tomar(new.estacionamiento_id, new.fecha) then
    raise exception 'Este estacionamiento no está disponible ese día';
  end if;
  if tiene_puesto(new.persona_id, new.fecha) then
    raise exception 'Ya tienes un estacionamiento ese día';
  end if;

  -- Límite semanal (lunes a viernes), gestionable por el admin.
  -- Los días sin límite no se revisan y no consumen cupo.
  if not es_dia_sin_limite(new.fecha) then
    v_max := limite_de_semana(new.fecha);
    -- Se cuentan DÍAS DISTINTOS (no filas)
    select count(distinct fecha) into v_usados from reservas
     where persona_id = new.persona_id and id is distinct from new.id
       and date_trunc('week', fecha) = date_trunc('week', new.fecha)
       and not es_dia_sin_limite(fecha);
    if v_usados >= v_max then
      if v_max = 1 then
        raise exception 'Ya usaste tu 1 día de esta semana';
      end if;
      raise exception 'Ya usaste tus % días de esta semana', v_max;
    end if;
  end if;

  return new;
end $$;

commit;
