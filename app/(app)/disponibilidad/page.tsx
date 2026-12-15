// Disponibilidad: vista del usuario (calendario de libres + "Lo tuyo"), con datos de Supabase.
import { Suspense } from "react";
import VistaDisponibilidad, { type Aviso, type Ocupado, type Reserva } from "@/components/disponibilidad/VistaDisponibilidad";
import { createClient } from "@/lib/supabase/server";
import { leerPuestos } from "@/lib/puestosBD";
import { hoyEnChile, lunesDe, sumarDias } from "@/components/estacionamientos/fechas";
import { leerReglasLimite } from "@/lib/limiteSemanal";

export default function DisponibilidadPage() {
  return (
    // Suspense: los datos se leen en cada visita (cacheComponents lo exige)
    <Suspense fallback={<p className="text-marca-gris">Cargando disponibilidad...</p>}>
      <DisponibilidadDesdeSupabase />
    </Suspense>
  );
}

async function DisponibilidadDesdeSupabase() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Reservas desde el lunes de esta semana (o ayer, si es antes): para contar el cupo semanal ya usado
  const hoy = hoyEnChile();
  const desde = [sumarDias(hoy, -1), lunesDe(hoy)].sort()[0];
  const [datos, { data: yo }, { data: reservas }, { data: avisos }, reglas, { data: ocupacion }] = await Promise.all([
    leerPuestos(supabase),
    supabase.from("personas").select("id, nombre").eq("user_id", user?.id ?? "").maybeSingle(),
    supabase.from("reservas").select("id, estacionamiento_id, persona_id, fecha").gte("fecha", desde).order("fecha"),
    supabase.from("avisos").select("id, texto").eq("leido", false).order("created_at"),
    leerReglasLimite(supabase), // límite semanal al tomar (lo edita el admin)
    // Prestados y Rotación por día, sin nombres (migración v2_22). Si aún no se aplica, viene vacío.
    supabase.rpc("ocupacion_publica", { p_desde: hoy, p_hasta: sumarDias(hoy, 14) }),
  ]);
  if (!datos || !yo) return <p className="text-rose-700">No se pudo cargar la disponibilidad.</p>;

  const numeroDe = (estId: number) => datos.puestos.find((p) => p.id === estId)?.numero ?? "?";
  const nombreDe = (id: string) => datos.personas.find((p) => p.id === id)?.nombre ?? "alguien";
  const todas: Reserva[] = (reservas ?? []).map((r) => ({
    id: r.id,
    numero: numeroDe(r.estacionamiento_id),
    fecha: r.fecha,
    persona: nombreDe(r.persona_id),
    mia: r.persona_id === yo.id,
  }));

  return (
    <VistaDisponibilidad
      puestos={datos.puestos}
      reservas={todas}
      avisos={(avisos ?? []) as Aviso[]}
      yo={yo}
      miFijo={datos.puestos.find((p) => p.tipo === "fijo" && p.duenoId === yo.id)?.numero ?? null}
      feriados={datos.feriados}
      reglas={reglas}
      ocupacion={(ocupacion ?? []) as Ocupado[]}
    />
  );
}
