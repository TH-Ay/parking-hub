-- Migración v2.22 (15-dic-2026): OCUPACIÓN PÚBLICA para Disponibilidad.
--   · Función nueva ocupacion_publica(p_desde, p_hasta): para cada día hábil (lunes a viernes, sin feriados)
--     dice qué puestos están 'prestado' o 'rotacion'. Devuelve SOLO fecha, número, piso (N-3 / N-4) y tipo:
--     nunca nombres, correos ni ids de personas.
--   · Misma lógica que el plano del admin (estadoEn + estadoAdminEn en components/estacionamientos/datosPrueba.ts):
--       - 'rotacion' = el puesto lo tiene una persona por un periodo con origen 'rotacion' (marca "Es rotación").
--       - 'prestado' = lo tiene una persona por un periodo sin esa marca (préstamo del admin, 1 o más días),
--                      o estaba libre ese día y alguien lo tomó desde Disponibilidad (reserva).
--       - No cuenta: fijo usado por su dueño, fijo sin dueño, libres sin tomar, "Esperando rotación", Especiales,
--         ni los días en que quien tiene el préstamo/rotación dijo "No voy" (salvo que otra persona lo tome).
--   · No muestra lo que ocupa quien consulta (eso ya sale como "tuyo"). Sin sesión no devuelve nada.
--   · Tope: 121 días por llamada.
begin;

create or replace function public.ocupacion_publica(p_desde date, p_hasta date)
returns table (fecha date, numero text, piso text, tipo text)
language sql security definer set search_path = public stable as $$
  with dias as (
    select d::date as dia
    from generate_series(p_desde, least(p_hasta, p_desde + 120), interval '1 day') d
    where extract(isodow from d) between 1 and 5
      and not exists (select 1 from feriados fe where fe.fecha = d::date)
  ),
  ocupacion as (
    select dd.dia, e.numero as num, e.piso as pis,
           case when per.id is not null then (case when per.origen = 'rotacion' then 'rotacion' else 'prestado' end)
                when res.persona_id is not null then 'prestado' end as tipo_dia,
           coalesce(per.para_id, res.persona_id) as ocupante
    from dias dd
    cross join estacionamientos e
    -- 1) ¿Lo tiene una persona por un periodo (préstamo o rotación) que no cedió ese día?
    left join lateral (
      select pe.id, pe.para_id, pe.origen
      from periodos pe
      where pe.estacionamiento_id = e.id
        and pe.para_id is not null
        and pe.cede_id is null
        and periodo_cubre(pe, dd.dia)
        and (pe.hasta is not null or e.dueno_id is not null) -- igual que lib/puestosBD.ts
        and not cedido(e.id, pe.para_id, dd.dia)
      order by (pe.hasta is not null and (e.tipo <> 'fijo' or e.dueno_id is null)) desc, -- asignación antes que liberación
               pe.desde, pe.id
      limit 1
    ) per on true
    -- 2) Si no: ¿estaba libre ese día y alguien lo tomó (reserva)?
    left join lateral (
      select r.persona_id
      from reservas r
      where r.estacionamiento_id = e.id
        and r.fecha = dd.dia
        and per.id is null
        and (e.tipo = 'variable'
             or exists (select 1 from periodos c where c.estacionamiento_id = e.id
                        and c.cede_id is not null and periodo_cubre(c, dd.dia))
             or (e.dueno_id is not null
                 and exists (select 1 from periodos l where l.estacionamiento_id = e.id and periodo_cubre(l, dd.dia))))
      limit 1
    ) res on true
    where e.tipo <> 'especial'
  )
  select o.dia, o.num, 'N' || o.pis, o.tipo_dia
  from ocupacion o
  where o.tipo_dia is not null
    and mi_persona_id() is not null            -- solo personas activas con sesión
    and o.ocupante is distinct from mi_persona_id() -- lo tuyo ya se muestra como "tuyo"
  order by o.dia, o.num;
$$;

revoke execute on function public.ocupacion_publica(date, date) from public, anon;
grant execute on function public.ocupacion_publica(date, date) to authenticated;

commit;

-- =====================================================================================
-- CHEQUEO (opcional, NO se ejecuta con la migración: está comentado).
-- En el SQL Editor no hay sesión, así que ocupacion_publica devuelve 0 filas por diseño.
-- Esta consulta repite la MISMA lógica sin el filtro de "quien consulta" y entrega solo
-- conteos por fecha y tipo (sin ids ni nombres), para compararlos con el plano del admin
-- (grupos "Prestados" y "Rotación"; ojo: en el plano, "Rotación" también muestra los
-- "Esperando rotación", que aquí no se cuentan porque nadie los ocupa).
-- Para usarla: seleccionar desde "with dias" hasta el último ";" y quitar los "-- " del
-- comienzo de cada línea (en el SQL Editor: seleccionar y Ctrl + /). Cambiar las fechas si se quiere.
-- =====================================================================================
-- with dias as (
--   select d::date as dia
--   from generate_series(hoy_chile(), hoy_chile() + 14, interval '1 day') d
--   where extract(isodow from d) between 1 and 5
--     and not exists (select 1 from feriados fe where fe.fecha = d::date)
-- ),
-- ocupacion as (
--   select dd.dia,
--          case when per.id is not null then (case when per.origen = 'rotacion' then 'rotacion' else 'prestado' end)
--               when res.persona_id is not null then 'prestado' end as tipo_dia
--   from dias dd
--   cross join estacionamientos e
--   left join lateral (
--     select pe.id, pe.para_id, pe.origen
--     from periodos pe
--     where pe.estacionamiento_id = e.id
--       and pe.para_id is not null
--       and pe.cede_id is null
--       and periodo_cubre(pe, dd.dia)
--       and (pe.hasta is not null or e.dueno_id is not null)
--       and not cedido(e.id, pe.para_id, dd.dia)
--     order by (pe.hasta is not null and (e.tipo <> 'fijo' or e.dueno_id is null)) desc, pe.desde, pe.id
--     limit 1
--   ) per on true
--   left join lateral (
--     select r.persona_id
--     from reservas r
--     where r.estacionamiento_id = e.id
--       and r.fecha = dd.dia
--       and per.id is null
--       and (e.tipo = 'variable'
--            or exists (select 1 from periodos c where c.estacionamiento_id = e.id
--                       and c.cede_id is not null and periodo_cubre(c, dd.dia))
--            or (e.dueno_id is not null
--                and exists (select 1 from periodos l where l.estacionamiento_id = e.id and periodo_cubre(l, dd.dia))))
--     limit 1
--   ) res on true
--   where e.tipo <> 'especial'
-- )
-- select dia as fecha,
--        count(*) filter (where tipo_dia = 'prestado') as prestados,
--        count(*) filter (where tipo_dia = 'rotacion') as rotacion
-- from ocupacion
-- group by dia
-- order by dia;
