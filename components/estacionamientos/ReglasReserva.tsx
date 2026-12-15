"use client";
// Recuadro plegable "Reglas de reserva" (columna derecha del plano, solo admin).
// Límite de días por semana (lunes a viernes) que una persona puede TOMAR:
//   · general (ajustes.max_dias_semana) · por rango de semanas (limite_semanas) · días sin límite (dias_sin_limite).
// Además: hora límite para SOLTAR el día de hoy (ajustes.hora_limite_soltar, en minutos; migracion_v2_21.sql).
// La lógica compartida está en lib/limiteSemanal.ts; la BD (validar_reserva, migracion_v2_20.sql) es la protección real.
import { useState } from "react";
import { CalendarRange, ChevronDown, X } from "lucide-react";
import { minutosDeHora, textoHora, type ReglasLimite } from "@/lib/limiteSemanal";
import type { accionesBD } from "./accionesBD";
import { fechaCorta, lunesDe, sumarDias } from "./fechas";

type Props = {
  reglas: ReglasLimite;
  hoy: string;
  bd: ReturnType<typeof accionesBD>;
  guardar: (accion: Promise<string>, avisoOk: string) => void; // escribe en Supabase, avisa y recarga
  onAviso: (texto: string) => void;
  abierto: boolean;
  onAlternar: () => void;
};

const DIAS = ["L", "M", "X", "J", "V"];
const NOMBRE_DIA = ["lunes", "martes", "miércoles", "jueves", "viernes"];
const dd = (f: string) => f.split("-").reverse().join("-"); // 2026-12-14 → 14-12-2026
const campo = "rounded-md border border-black/15 px-2 py-1 text-xs";
const botonAcento = "rounded-md bg-acento px-3 py-1 text-xs font-semibold text-white hover:bg-acento/90 disabled:opacity-40";

export default function ReglasReserva({ reglas, hoy, bd, guardar, onAviso, abierto, onAlternar }: Props) {
  const [general, setGeneral] = useState(String(reglas.general));
  // Rango de semanas: se guarda el lunes de la semana inicial y el viernes de la final
  const [semanaDesde, setSemanaDesde] = useState(lunesDe(hoy));
  const [semanaHasta, setSemanaHasta] = useState(lunesDe(hoy));
  const [maxDias, setMaxDias] = useState("2");
  const [motivoRango, setMotivoRango] = useState("");
  const [fecha, setFecha] = useState("");
  const [motivoFecha, setMotivoFecha] = useState("");
  const [horaSoltar, setHoraSoltar] = useState(textoHora(reglas.horaLimiteSoltar));

  const porDia = (n: number) => reglas.sinLimite.find((d) => d.diaSemana === n);
  const fechas = reglas.sinLimite.filter((d) => d.fecha);
  const textoSemana = (lunes: string) => `Semana del ${fechaCorta(lunes)} al ${fechaCorta(sumarDias(lunes, 4))}`;

  function guardarGeneral() {
    const n = Number(general);
    if (!Number.isInteger(n) || n < 1 || n > 5) return onAviso("El límite general debe ser un número de 1 a 5");
    guardar(bd.guardarLimiteGeneral(n), `Límite general: ${n} ${n === 1 ? "día" : "días"} por semana`);
  }

  function guardarHoraSoltar() {
    const minutos = minutosDeHora(horaSoltar);
    if (minutos === null) return onAviso("Elige una hora válida (HH:MM)");
    guardar(bd.guardarHoraLimiteSoltar(minutos), `Hoy se puede soltar hasta las ${textoHora(minutos)}`);
  }

  function agregarRango() {
    const n = Number(maxDias);
    if (!Number.isInteger(n) || n < 1 || n > 5) return onAviso("Los días por semana deben ser un número de 1 a 5");
    if (semanaHasta < semanaDesde) return onAviso("La semana final no puede ser anterior a la inicial");
    guardar(bd.agregarLimiteSemanas(semanaDesde, sumarDias(semanaHasta, 4), n, motivoRango), "Límite por semanas agregado");
    setMotivoRango("");
  }

  function agregarFecha() {
    if (!fecha) return onAviso("Elige una fecha");
    const dia = new Date(`${fecha}T12:00:00`).getDay();
    if (dia === 0 || dia === 6) return onAviso("Elige un día de lunes a viernes");
    guardar(bd.agregarDiaSinLimite({ fecha }, motivoFecha), `El ${dd(fecha)} queda sin límite`);
    setFecha("");
    setMotivoFecha("");
  }

  const alternarDia = (n: number) => {
    const actual = porDia(n);
    guardar(
      actual ? bd.quitarDiaSinLimite(actual.id) : bd.agregarDiaSinLimite({ diaSemana: n }),
      actual ? `Los ${NOMBRE_DIA[n - 1]} vuelven a tener límite` : `Los ${NOMBRE_DIA[n - 1]} quedan sin límite`,
    );
  };

  return (
    <section className="rounded-xl border border-black/10 bg-white shadow-sm">
      {/* Encabezado: clic para plegar / desplegar */}
      <button onClick={onAlternar} className="flex w-full items-center justify-between gap-2 p-4 text-left" aria-expanded={abierto}>
        <span className="flex items-center gap-2 text-sm font-semibold text-marca">
          <CalendarRange size={16} className="text-acento" /> Reglas de reserva
          <span className="rounded bg-black/5 px-1.5 text-xs font-normal text-marca-gris">
            {reglas.general} {reglas.general === 1 ? "día" : "días"}/semana
          </span>
        </span>
        <ChevronDown size={16} className={`text-marca-gris transition ${abierto ? "rotate-180" : ""}`} />
      </button>

      {abierto && (
        <div className="space-y-5 border-t border-black/10 p-4 text-xs text-marca">
          <p className="text-marca-gris">Cuántos días por semana (lunes a viernes) puede tomar cada persona. No incluye lo que asignas tú.</p>

          {/* 1. Límite general */}
          <div className="space-y-1.5">
            <p className="font-semibold">Límite general</p>
            <div className="flex items-center gap-2">
              <input type="number" min={1} max={5} value={general} onChange={(e) => setGeneral(e.target.value)} className={`${campo} w-16`} />
              <span className="text-marca-gris">días por semana</span>
              <button onClick={guardarGeneral} disabled={general === String(reglas.general)} className={`ml-auto ${botonAcento}`}>
                Guardar
              </button>
            </div>
          </div>

          {/* 2. Límites por rango de semanas */}
          <div className="space-y-1.5">
            <p className="font-semibold">Límites por semanas</p>
            <p className="text-marca-gris">Reemplazan al general en esas semanas. No pueden cruzarse.</p>
            {reglas.semanas.length > 0 && (
              <ul className="space-y-1">
                {reglas.semanas.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 rounded-md border border-black/10 px-2 py-1.5">
                    <span className="flex-1">
                      {dd(s.desde)} → {dd(s.hasta)}: <b>{s.maxDias} {s.maxDias === 1 ? "día" : "días"}</b>
                      {s.motivo && <span className="text-marca-gris"> · {s.motivo}</span>}
                    </span>
                    <button
                      onClick={() => guardar(bd.quitarLimiteSemanas(s.id), "Límite por semanas quitado")}
                      className="text-marca-gris hover:text-rose-600"
                      aria-label="Quitar"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="space-y-1.5 rounded-lg bg-black/[0.03] p-2">
              <label className="flex flex-wrap items-center gap-2">
                <span className="w-20">Desde</span>
                <input type="date" value={semanaDesde} onChange={(e) => e.target.value && setSemanaDesde(lunesDe(e.target.value))} className={campo} />
                <span className="text-marca-gris">{textoSemana(semanaDesde)}</span>
              </label>
              <label className="flex flex-wrap items-center gap-2">
                <span className="w-20">Hasta</span>
                <input type="date" value={semanaHasta} onChange={(e) => e.target.value && setSemanaHasta(lunesDe(e.target.value))} className={campo} />
                <span className="text-marca-gris">{textoSemana(semanaHasta)}</span>
              </label>
              <label className="flex items-center gap-2">
                <span className="w-20">Días/semana</span>
                <input type="number" min={1} max={5} value={maxDias} onChange={(e) => setMaxDias(e.target.value)} className={`${campo} w-16`} />
              </label>
              <div className="flex items-center gap-2">
                <input placeholder="Motivo (opcional)" value={motivoRango} onChange={(e) => setMotivoRango(e.target.value)} className={`${campo} flex-1`} />
                <button onClick={agregarRango} className={botonAcento}>
                  Agregar
                </button>
              </div>
            </div>
          </div>

          {/* 3. Días sin límite */}
          <div className="space-y-1.5">
            <p className="font-semibold">Días sin límite</p>
            <p className="text-marca-gris">Se pueden tomar aunque la persona ya usó su cupo, y no lo consumen.</p>
            <div className="flex items-center gap-1.5">
              <span className="mr-1 text-marca-gris">Todas las semanas:</span>
              {DIAS.map((letra, i) => {
                const marcado = !!porDia(i + 1);
                return (
                  <label key={letra} title={NOMBRE_DIA[i]} className={`flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-1 ${marcado ? "border-acento bg-acento/10 font-semibold" : "border-black/15"}`}>
                    <input type="checkbox" checked={marcado} onChange={() => alternarDia(i + 1)} className="accent-acento" />
                    {letra}
                  </label>
                );
              })}
            </div>
            {fechas.length > 0 && (
              <ul className="space-y-1">
                {fechas.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 rounded-md border border-black/10 px-2 py-1.5">
                    <span className="flex-1">
                      {dd(d.fecha!)}
                      {d.motivo && <span className="text-marca-gris"> · {d.motivo}</span>}
                    </span>
                    <button
                      onClick={() => guardar(bd.quitarDiaSinLimite(d.id), `El ${dd(d.fecha!)} vuelve a tener límite`)}
                      className="text-marca-gris hover:text-rose-600"
                      aria-label="Quitar"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-black/[0.03] p-2">
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={campo} />
              <input placeholder="Motivo (opcional)" value={motivoFecha} onChange={(e) => setMotivoFecha(e.target.value)} className={`${campo} min-w-0 flex-1`} />
              <button onClick={agregarFecha} className={botonAcento}>
                Agregar
              </button>
            </div>
          </div>

          {/* 4. Hora límite para soltar */}
          <div className="space-y-1.5">
            <p className="font-semibold">Hora límite para soltar el día de hoy</p>
            <p className="text-marca-gris">Después de esa hora nadie puede soltar el día de hoy, y los días pasados nunca. Tú sí puedes quitar cualquier día.</p>
            <div className="flex items-center gap-2">
              <input type="time" step={60} value={horaSoltar} onChange={(e) => setHoraSoltar(e.target.value)} className={campo} />
              <span className="text-marca-gris">hora de Chile</span>
              <button onClick={guardarHoraSoltar} disabled={horaSoltar === textoHora(reglas.horaLimiteSoltar)} className={`ml-auto ${botonAcento}`}>
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
