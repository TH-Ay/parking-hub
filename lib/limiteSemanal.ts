// Límite semanal al TOMAR un puesto (misma lógica que la BD: migracion_v2_20.sql).
// Semana = lunes a viernes. Límite que aplica a una fecha:
//   día sin límite (fecha puntual o día de la semana) → sin límite (y no consume cupo);
//   si no → el del rango de semanas que la contenga; si no hay rango → el general.
// Las reglas las edita el admin en "Reglas de reserva"; aquí solo se leen y se aplican.
import type { SupabaseClient } from "@supabase/supabase-js";
import { diaSemana, lunesDe, sumarDias } from "@/components/estacionamientos/fechas";

export type LimiteSemanas = { id: number; desde: string; hasta: string; maxDias: number; motivo: string | null };
export type DiaSinLimite = { id: number; fecha: string | null; diaSemana: number | null; motivo: string | null };
// horaLimiteSoltar = minutos del día (600 = 10:00) hasta los que se puede soltar el día de hoy (v2_21)
export type ReglasLimite = { general: number; semanas: LimiteSemanas[]; sinLimite: DiaSinLimite[]; horaLimiteSoltar: number };

export const REGLAS_POR_DEFECTO: ReglasLimite = { general: 1, semanas: [], sinLimite: [], horaLimiteSoltar: 600 };

// Lee las reglas desde Supabase. Si las tablas aún no existen (falta pegar la migración), usa 1 día por semana.
export async function leerReglasLimite(supabase: SupabaseClient): Promise<ReglasLimite> {
  const [{ data: ajuste }, { data: semanas }, { data: dias }, { data: soltar }] = await Promise.all([
    supabase.from("ajustes").select("valor").eq("clave", "max_dias_semana").maybeSingle(),
    supabase.from("limite_semanas").select("id, desde, hasta, max_dias, motivo").order("desde"),
    supabase.from("dias_sin_limite").select("id, fecha, dia_semana, motivo").order("dia_semana").order("fecha"),
    supabase.from("ajustes").select("valor").eq("clave", "hora_limite_soltar").maybeSingle(),
  ]);
  return {
    // ajustes.valor es numeric: igual que la BD, se baja al entero y nunca queda bajo 1
    general: ajuste ? Math.max(1, Math.floor(Number(ajuste.valor))) : REGLAS_POR_DEFECTO.general,
    semanas: (semanas ?? []).map((s) => ({ id: s.id, desde: s.desde, hasta: s.hasta, maxDias: s.max_dias, motivo: s.motivo })),
    sinLimite: (dias ?? []).map((d) => ({ id: d.id, fecha: d.fecha, diaSemana: d.dia_semana, motivo: d.motivo })),
    // Igual que hora_limite_soltar() en la BD: entero entre 0 y 1439; 600 (10:00) si falta
    horaLimiteSoltar: soltar ? Math.min(1439, Math.max(0, Math.floor(Number(soltar.valor)))) : REGLAS_POR_DEFECTO.horaLimiteSoltar,
  };
}

// ¿Ese día se puede tomar sin límite? Devuelve la regla (para mostrar su motivo) o null
export function diaSinLimite(fecha: string, reglas: ReglasLimite): DiaSinLimite | null {
  return reglas.sinLimite.find((d) => d.fecha === fecha) ?? reglas.sinLimite.find((d) => d.diaSemana === diaSemana(fecha)) ?? null;
}

// Días por semana que aplican a la semana de esa fecha: rango de semanas > general
export function limiteDeSemana(fecha: string, reglas: ReglasLimite): number {
  return reglas.semanas.find((s) => fecha >= s.desde && fecha <= s.hasta)?.maxDias ?? reglas.general;
}

// Cuántos días de cupo usó la persona en la semana de esa fecha: DÍAS DISTINTOS, no filas
// (igual que count(distinct fecha) en la BD). Los días sin límite no cuentan.
export function usadosEnSemana(fecha: string, misFechas: string[], reglas: ReglasLimite): number {
  const lunes = lunesDe(fecha);
  const viernes = sumarDias(lunes, 4);
  return new Set(misFechas.filter((f) => f >= lunes && f <= viernes && !diaSinLimite(f, reglas))).size;
}

// Mensaje igual al de la BD
export const textoCupoLleno = (max: number) => (max === 1 ? "Ya usaste tu 1 día de esta semana" : `Ya usaste tus ${max} días de esta semana`);

// ===== Soltar (misma regla que validar_soltar en la BD, migracion_v2_21.sql) =====
// Minutos del día → "HH:MM" (600 → "10:00")
export const textoHora = (minutos: number) =>
  `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;

// "HH:MM" → minutos del día (null si no es válida)
export function minutosDeHora(hora: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// Minutos del día ahora mismo, en hora de Chile
export function minutosAhoraChile(): number {
  const [h, m] = new Date()
    .toLocaleTimeString("en-GB", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false })
    .split(":")
    .map(Number);
  return (h % 24) * 60 + m;
}

// ¿Se puede soltar esa fecha? Pasado: no. Hoy: solo antes de la hora límite. Futuro: sí.
export function puedeSoltar(fecha: string, hoy: string, ahora: number, limite: number): boolean {
  if (fecha < hoy) return false;
  return fecha > hoy || ahora < limite;
}
