"use client";
// Vista del USUARIO (Disponibilidad): 2/3 izquierda = calendario de disponibles; 1/3 derecha = "Lo tuyo".
// Los datos vienen de Supabase (app/(app)/disponibilidad/page.tsx). Tomar, soltar, "No voy" y recuperar
// escriben en Supabase (las reglas las revisa la base de datos) y luego se vuelve a pedir todo (router.refresh).
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Car, X } from "lucide-react";
import ModalTomar from "./ModalTomar";
import AutoViajero, { type Punto, type ViajeAuto } from "./AutoViajero";
import PanelDueno, { type Afectado } from "./PanelDueno";
import CalendarioDisponibles, { type Cerrado, type Libre, type Ocupado, type Propio } from "./CalendarioDisponibles";
import AutoCenital from "@/components/estacionamientos/AutoCenital";
import { ASFALTO } from "@/components/estacionamientos/asfalto";
import { esDeRotacion, estadoEn, liberadoEn, type Liberacion, type Puesto } from "@/components/estacionamientos/datosPrueba";
import { fechaTexto, hoyEnChile, lunesDe, sumarDias } from "@/components/estacionamientos/fechas";
import { createClient } from "@/lib/supabase/client";
import { mensajeError } from "@/lib/errores";
import {
  diaSinLimite,
  limiteDeSemana,
  minutosAhoraChile,
  puedeSoltar,
  textoCupoLleno,
  textoHora,
  usadosEnSemana,
  type ReglasLimite,
} from "@/lib/limiteSemanal";

const sinSuscripcion = () => () => {};
// Revisa la hora cada 30 s: así "Soltar" desaparece sola al llegar la hora límite
const cadaMedioMinuto = (aviso: () => void) => {
  const t = setInterval(aviso, 30_000);
  return () => clearInterval(t);
};

// Un puesto tuyo dibujado como cajón sobre asfalto, con tu auto (color acento) estacionado.
// Sin número = cajón vacío ("No tienes nada tomado"). Si son varios días seguidos, van juntos en un cajón.
// sinAuto = el cajón espera al autito que viene manejando (se ve vacío hasta que llega)
// sinSoltar = ningún día del cajón se puede soltar ya (texto con la hora límite, ej. "10:00")
function CajonTuyo({
  numero,
  fechas = [],
  onSoltar,
  sinAuto = false,
  sinSoltar,
}: {
  numero?: string;
  fechas?: string[];
  onSoltar?: () => void;
  sinAuto?: boolean;
  sinSoltar?: string;
}) {
  // 1 día: "martes, 17 de noviembre"; varios: "martes 17 y miércoles 18 de noviembre"
  const cuando =
    fechas.length === 1
      ? fechaTexto(fechas[0], { weekday: "long", day: "numeric", month: "long" })
      : fechas.map((f) => fechaTexto(f, { weekday: "long", day: "numeric" }).replace(",", "")).join(" y ");
  return (
    // @container: si el panel es angosto, el texto pasa debajo del cajón
    <li className="@container overflow-hidden rounded-xl p-3 shadow-inner" style={ASFALTO}>
      <div className="flex flex-col items-center gap-3 text-center @[15rem]:flex-row @[15rem]:items-stretch @[15rem]:text-left">
      {/* Cajón con líneas blancas */}
      <div className="flex w-20 shrink-0 flex-col items-center justify-between border-x-2 border-t-2 border-white/70 px-1 pb-1 pt-2">
        {numero ? (
          <div data-auto-cajon={`${numero}|${fechas.join(",")}`} className={sinAuto ? "invisible" : undefined}>
            <AutoCenital color="#13a699" className="h-14" />
          </div>
        ) : (
          <div className="h-14 w-7 rounded-lg border-2 border-dashed border-white/40" />
        )}
        <span className="font-mono text-lg font-black tracking-wider text-white/90">{numero ?? "—"}</span>
      </div>
      {/* Texto */}
      <div className="flex min-w-0 flex-col justify-center">
        {numero ? (
          <>
            <p className="text-sm font-semibold text-white">Tienes tomado el {numero}</p>
            <p className="text-xs text-white/70">{cuando}</p>
            {sinSoltar ? (
              <p className="mt-2 text-xs text-white/50">Ya no se puede soltar (después de las {sinSoltar})</p>
            ) : (
              <button
                onClick={onSoltar}
                className="mt-2 self-center rounded-md border border-white/40 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10 @[15rem]:self-start"
              >
                Soltar
              </button>
            )}
          </>
        ) : (
          <p className="text-sm text-white/70">No tienes nada tomado.</p>
        )}
      </div>
      </div>
    </li>
  );
}

export type Reserva = { id: number; numero: string; fecha: string; persona: string; mia: boolean };
export type Aviso = { id: number; texto: string };
export type { Ocupado };

type Props = {
  puestos: Puesto[];
  reservas: Reserva[]; // todas las reservas desde el lunes de esta semana (mías y de otros)
  avisos: Aviso[]; // mis avisos sin leer (ej. "Al final sí voy")
  yo: { id: string; nombre: string };
  miFijo: string | null; // número de mi puesto fijo, si tengo
  feriados: Record<string, string>; // fecha → nombre del feriado
  reglas: ReglasLimite; // límite semanal al tomar (lo edita el admin en "Reglas de reserva")
  ocupacion: Ocupado[]; // puestos Prestados / en Rotación por día, sin nombres (rpc ocupacion_publica)
};

export default function VistaDisponibilidad(props: Props) {
  // "Hoy" se calcula solo en el navegador, para que Next no lo congele al pre-armar la página
  const hoy = useSyncExternalStore(sinSuscripcion, hoyEnChile, () => null);
  if (!hoy) return <p className="text-marca-gris">Cargando disponibilidad...</p>;
  return <Vista hoy={hoy} {...props} />;
}

function Vista({ hoy, puestos, reservas, avisos, yo, miFijo, feriados, reglas, ocupacion }: Props & { hoy: string }) {
  const router = useRouter();
  const supabase = createClient();
  const misTomados = reservas.filter((r) => r.mia && r.fecha >= hoy);
  // Soltar (misma regla que la BD, v2_21): días pasados nunca; hoy solo antes de la hora límite
  const ahora = useSyncExternalStore(cadaMedioMinuto, minutosAhoraChile, () => 0);
  const soltable = (fecha: string) => puedeSoltar(fecha, hoy, ahora, reglas.horaLimiteSoltar);
  // Límite semanal (misma lógica que la BD, lib/limiteSemanal.ts): cuentan también los días ya pasados de la semana
  const misFechas = reservas.filter((r) => r.mia).map((r) => r.fecha);
  const usadosHoy = usadosEnSemana(hoy, misFechas, reglas);
  const limiteHoy = limiteDeSemana(hoy, reglas);
  const fijo = miFijo ? puestos.find((p) => p.numero === miFijo)! : null;
  const libsFijo = fijo?.liberaciones ?? [];
  // Mis rotaciones / asignaciones (en curso o próximas): puestos que el admin o la rotación me asignaron por un periodo
  const misRotaciones = puestos
    .flatMap((p) => [
      ...p.asignaciones.filter((a) => a.persona === yo.nombre).map((a) => ({ puesto: p, desde: a.desde, hasta: a.hasta as string | null, cadaDia: undefined as number | undefined, rotacion: !!a.rotacion })),
      ...p.liberaciones.filter((l) => l.para === yo.nombre).map((l) => ({ puesto: p, desde: l.desde, hasta: l.hasta, cadaDia: l.cadaDia, rotacion: !!l.rotacion })),
    ])
    .filter((r) => r.hasta === null || r.hasta >= hoy)
    .sort((a, b) => a.desde.localeCompare(b.desde));
  type MiRotacion = (typeof misRotaciones)[number];
  // Días que liberé ("No voy") dentro de una de mis rotaciones
  const cedidosDe = (r: MiRotacion) =>
    (r.puesto.cedidos ?? []).filter((c) => c.de === yo.nombre && !c.porPrestamo && c.desde >= r.desde && (!r.hasta || c.desde <= r.hasta));
  // Un día de un puesto mío por rotación que liberé: no lo puedo tomar (se ve como mío, en turquesa)
  const miCedidoEn = (fecha: string) =>
    misRotaciones.find((r) => cedidosDe(r).some((c) => liberadoEn(c, fecha)))?.puesto;
  // Ventana abierta: "¿Quieres tomar…?" o "¿Quieres soltar…?"
  const [ventana, setVentana] = useState<{ accion: "tomar" | "soltar"; puesto: Puesto; fechas: string[] } | null>(null);
  // Autito que viaja del puesto tocado a "Lo tuyo" al tomar con éxito
  const [viaje, setViaje] = useState<ViajeAuto | null>(null);
  const [origen, setOrigen] = useState<Punto | null>(null); // dónde estaba el puesto verde que se tocó
  const [pendiente, setPendiente] = useState<{ numero: string; fecha: string } | null>(null); // recién tomado: su cajón espera al autito
  const terminarViaje = useCallback(() => {
    setViaje(null);
    setPendiente(null);
  }, []);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const dia = (f: string) => fechaTexto(f, { weekday: "long", day: "numeric", month: "long" });
  function mostrarAviso(texto: string) {
    setAviso(texto);
    setTimeout(() => setAviso(""), 4000);
  }

  // Guarda el centro del botón tocado (el puesto verde) como punto de partida del autito
  function guardarOrigen() {
    const el = document.activeElement;
    if (el instanceof HTMLElement && el !== document.body) {
      const r = el.getBoundingClientRect();
      setOrigen({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    } else setOrigen(null);
  }

  // Cuando aparece en "Lo tuyo" el cajón recién tomado, el autito maneja hasta él
  // (si no se ve, primero se sube/baja la pantalla hasta ahí)
  useEffect(() => {
    if (!pendiente || viaje) return;
    const lugar = [...document.querySelectorAll<HTMLElement>("[data-auto-cajon]")].find((el) => {
      const [numero, fechas] = (el.dataset.autoCajon ?? "").split("|");
      return numero === pendiente.numero && fechas.split(",").includes(pendiente.fecha);
    });
    if (!lugar) return; // aún no llegan los datos nuevos
    lugar.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const espera = setTimeout(() => {
      const r = lugar.getBoundingClientRect();
      const hasta = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      setViaje({ id: Date.now(), desde: origen ?? { x: 40, y: window.innerHeight - 80 }, hasta });
    }, 400);
    return () => clearTimeout(espera);
  }, [pendiente, viaje, reservas, origen]);

  function abrir(accion: "tomar" | "soltar", puesto: Puesto, fechas: string[]) {
    if (accion === "tomar") guardarOrigen();
    setError("");
    setVentana({ accion, puesto, fechas });
  }

  // elegidas = días marcados en la ventana (al tomar es siempre 1). Las reglas las revisa la base de datos.
  async function confirmar(elegidas: string[]) {
    if (!ventana) return;
    const { accion, puesto } = ventana;
    if (accion === "tomar") {
      const fecha = elegidas[0];
      const { error } = await supabase.from("reservas").insert({ estacionamiento_id: puesto.id, persona_id: yo.id, fecha });
      if (error) return setError(mensajeError(error));
      mostrarAviso(`Tomaste el ${puesto.numero} para el ${dia(fecha)}`);
      setPendiente({ numero: puesto.numero, fecha });
    } else {
      // Soltar: los días elegidos vuelven a quedar libres
      const ids = misTomados.filter((t) => t.numero === puesto.numero && elegidas.includes(t.fecha)).map((t) => t.id);
      const { error } = await supabase.from("reservas").delete().in("id", ids);
      if (error) return setError(mensajeError(error));
      mostrarAviso(
        elegidas.length === 1 ? `Soltaste el ${puesto.numero} del ${dia(elegidas[0])}` : `Soltaste el ${puesto.numero} (${elegidas.length} días)`,
      );
    }
    setVentana(null);
    router.refresh(); // vuelve a leer todo desde Supabase
  }

  // "Lo tuyo": junta en un cajón los días seguidos del mismo puesto (ej. 306 martes y miércoles)
  const grupos: { numero: string; fechas: string[] }[] = [];
  for (const t of misTomados) {
    const ultimo = grupos[grupos.length - 1];
    const sigue = ultimo && ultimo.numero === t.numero && sumarDias(ultimo.fechas[ultimo.fechas.length - 1], 1) === t.fecha;
    if (sigue) ultimo.fechas.push(t.fecha);
    else grupos.push({ numero: t.numero, fechas: [t.fecha] });
  }

  const tomadoPor = (numero: string, fecha: string) => reservas.find((r) => r.numero === numero && r.fecha === fecha);

  // Libres de un día: variables sin asignar o fijos liberados "para cualquiera", que nadie haya tomado.
  // Mi propio puesto fijo no aparece aquí (se muestra aparte, en turquesa).
  const libresEn = (fecha: string): Libre[] =>
    puestos
      .map((p) => ({ puesto: p, estado: estadoEn(p, fecha) }))
      .filter(({ puesto, estado }) => estado.zona === "libres" && puesto.numero !== miFijo && !tomadoPor(puesto.numero, fecha))
      .filter(({ puesto }) => miCedidoEn(fecha) !== puesto)
      .filter(({ puesto }) => !esDeRotacion(puesto, fecha)) // reservados para la lista de espera: no se toman día a día
      .map(({ puesto, estado }) => ({ puesto, deQuien: estado.deQuien }));

  // Mi puesto fijo en los días que lo liberé (turquesa, no se puede tomar)
  // Días en gris: feriados, y lo que está más allá del plazo para tomar (hasta el viernes de la próxima semana; misma regla que la BD)
  const limite = sumarDias(lunesDe(hoy), 11);
  // Semana con el cupo usado: sus días (salvo los sin límite) también quedan en gris
  const cerradoEn = (fecha: string): Cerrado | null => {
    if (feriados[fecha]) return { texto: "Feriado", detalle: feriados[fecha] };
    if (fecha > limite)
      return { texto: "Aún no se abre", detalle: `Se puede tomar hasta el ${fechaTexto(limite, { weekday: "long", day: "numeric", month: "long" })}` };
    const max = limiteDeSemana(fecha, reglas);
    if (!diaSinLimite(fecha, reglas) && usadosEnSemana(fecha, misFechas, reglas) >= max)
      return { texto: "Semana completa", detalle: textoCupoLleno(max) };
    return null;
  };
  // Días sin límite: etiqueta "Sin límite" en el calendario (con el motivo, si hay)
  const sinLimiteEn = (fecha: string): string | null => {
    const d = diaSinLimite(fecha, reglas);
    return d ? (d.motivo ? `Sin límite: ${d.motivo}` : "Este día no consume tu cupo semanal") : null;
  };

  const propioEn = (fecha: string): Propio | null => {
    const mio = fijo && estadoEn(fijo, fecha).zona === "libres" ? fijo : miCedidoEn(fecha);
    if (!mio) return null;
    return { puesto: mio, tomadoPor: tomadoPor(mio.numero, fecha)?.persona };
  };

  // --- Dueño: "No voy" y recuperar ---
  // Quién ya tomó días de esa liberación (desde hoy)
  const afectadosEn = (numero: string | null) => (l: Liberacion): Afectado[] =>
    reservas
      .filter((r) => r.numero === numero && r.fecha >= hoy && liberadoEn(l, r.fecha))
      .map((r) => ({ persona: r.persona, fecha: r.fecha }));
  const afectadosDe = afectadosEn(miFijo);

  async function noVoy(l: Liberacion) {
    const { error } = await supabase.from("periodos").insert({
      estacionamiento_id: fijo!.id,
      desde: l.desde,
      hasta: l.hasta,
      dia_semana: l.cadaDia ?? null,
      para_id: null,
      motivo: l.motivo ?? null,
    });
    if (error) return mostrarAviso(mensajeError(error));
    mostrarAviso(`Liberaste el ${miFijo}. Quedó libre para que otra persona lo tome.`);
    router.refresh();
  }

  // "Al final sí voy": si ya empezó, la liberación termina ayer; si no, se borra.
  // La base de datos le quita el día a quien lo había tomado y le deja el aviso.
  async function recuperar(i: number) {
    await recuperarPeriodo(libsFijo[i], miFijo!);
  }

  // --- Rotación: "No voy" (esos días quedan para todos) y recuperar. Solo dentro de mi turno (lo revisa la BD) ---
  async function noVoyRotacion(r: MiRotacion, l: Liberacion) {
    const desde = l.desde < r.desde ? r.desde : l.desde;
    const hasta = r.hasta && (!l.hasta || l.hasta > r.hasta) ? r.hasta : l.hasta;
    if (hasta && hasta < desde) return mostrarAviso("Esas fechas quedan fuera de tu turno.");
    const { error } = await supabase.from("periodos").insert({
      estacionamiento_id: r.puesto.id,
      desde,
      hasta,
      dia_semana: r.cadaDia ?? l.cadaDia ?? null, // préstamo "cada martes": solo se liberan sus martes
      para_id: null,
      para_todos: true,
      cede_id: yo.id,
      motivo: l.motivo ?? null,
    });
    if (error) return mostrarAviso(mensajeError(error));
    mostrarAviso(`Liberaste el ${r.puesto.numero}. Quedó libre para que otra persona lo tome.`);
    router.refresh();
  }

  // "Al final sí voy": si ya empezó, la liberación termina ayer; si no, se borra.
  async function recuperarPeriodo(l: Liberacion | undefined, numero: string) {
    if (!l?.id) return;
    const afectados = afectadosEn(numero)(l);
    const { error } =
      l.desde < hoy
        ? await supabase.from("periodos").update({ hasta: sumarDias(hoy, -1) }).eq("id", l.id)
        : await supabase.from("periodos").delete().eq("id", l.id);
    if (error) return mostrarAviso(mensajeError(error));
    mostrarAviso(
      afectados.length ? `Recuperaste el ${numero}. Le avisamos a ${[...new Set(afectados.map((a) => a.persona))].join(", ")}.` : `Recuperaste el ${numero}.`,
    );
    router.refresh();
  }

  // Cerrar un aviso = marcarlo como leído
  async function cerrarAviso(id: number) {
    await supabase.from("avisos").update({ leido: true }).eq("id", id);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* Título con letrero de estacionamiento (cuadrado azul con "P" blanca, como la señal de tránsito) */}
      <div className="flex items-center gap-3">
        <span className="hidden h-11 w-11 lg:flex shrink-0 items-center justify-center rounded-lg border-2 border-white bg-blue-700 text-2xl font-black text-white shadow-md ring-1 ring-blue-900/30">
          P
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-marca">Disponibilidad</h1>
          <p className="text-sm text-marca-gris">Días con estacionamientos libres. Toca un puesto verde para tomarlo.</p>
        </div>
      </div>

      {/* Teléfono y pantallas medianas: "Lo tuyo" arriba y calendario abajo, a todo el ancho. Computador (lg): lado a lado */}
      <div className="grid gap-3 lg:grid-cols-3 lg:items-start lg:gap-6">
        {/* Calendario (2/3) */}
        <div className="lg:col-span-2">
          <CalendarioDisponibles
            hoy={hoy}
            libresEn={libresEn}
            propioEn={propioEn}
            cerradoEn={cerradoEn}
            sinLimiteEn={sinLimiteEn}
            ocupadosEn={(f) => ocupacion.filter((o) => o.fecha === f)}
            onElegir={(p, f) => abrir("tomar", p, [f])}
          />
        </div>

        {/* Lo tuyo (1/3); en celular va arriba. En pantalla grande, una línea lo separa del calendario */}
        <div className="order-first lg:order-none lg:self-stretch lg:border-l lg:border-black/15 lg:pl-6">
        <aside className="rounded-xl border border-black/10 bg-white p-3 shadow-sm lg:sticky lg:top-6 lg:p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-marca">
            <Car size={20} className="text-acento" /> Lo tuyo
          </h2>
          {/* Cupo semanal para tomar (los días sin límite no cuentan) */}
          <p className="mt-1 text-xs text-marca-gris">
            Esta semana: usaste <b className="text-marca">{usadosHoy}</b> de {limiteHoy} {limiteHoy === 1 ? "día" : "días"} para tomar
          </p>
          {/* Avisos (ej. "Al final sí voy"): la ✕ los marca como leídos */}
          {avisos.map((a) => (
            <div key={a.id} className="mt-3 flex items-start justify-between gap-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
              <span>{a.texto}</span>
              <button onClick={() => cerrarAviso(a.id)} className="shrink-0 text-amber-800 hover:text-amber-950" aria-label="Cerrar aviso">
                <X size={14} />
              </button>
            </div>
          ))}

          {/* Si tengo puesto fijo: mi puesto, "No voy" y los días que liberé */}
          {miFijo && (
            <div className="mt-3">
              <PanelDueno numero={miFijo} hoy={hoy} liberaciones={libsFijo} afectadosDe={afectadosDe} onNoVoy={noVoy} onRecuperar={recuperar} />
            </div>
          )}

          {/* Mi rotación: "Te toca el 142 por rotación" (todo el periodo), con "No voy" y los días que liberé */}
          {misRotaciones.map((r) => {
            const cedidos = cedidosDe(r);
            return (
              <div key={r.puesto.numero + r.desde} className="mt-3">
                <PanelDueno
                  numero={r.puesto.numero}
                  hoy={hoy}
                  liberaciones={cedidos}
                  afectadosDe={afectadosEn(r.puesto.numero)}
                  onNoVoy={(l) => noVoyRotacion(r, l)}
                  onRecuperar={(i) => recuperarPeriodo(cedidos[i], r.puesto.numero)}
                  titulo={
                    r.rotacion ? `Te toca el ${r.puesto.numero} por rotación` : `Te prestaron el ${r.puesto.numero}`
                  }
                  detalle={r.hasta ? `Del ${dia(r.desde)} al ${dia(r.hasta)}` : `Desde el ${dia(r.desde)}`}
                  color="#ef9f27"
                  limite={{ desde: r.desde, hasta: r.hasta }}
                  etiqueta={{ texto: r.desde <= hoy ? "En curso" : "Próximamente", resaltada: r.desde <= hoy }}
                />
              </div>
            );
          })}

          {/* Lo que tomé de otros (si tengo fijo o rotación, solo aparece si tomé algo) */}
          {((!miFijo && misRotaciones.length === 0) || misTomados.length > 0) && (
            <ul className="mt-3 space-y-3">
              {misTomados.length === 0 ? (
                <CajonTuyo />
              ) : (
                grupos.map((g) => (
                  <CajonTuyo
                    key={g.numero + g.fechas[0]}
                    numero={g.numero}
                    fechas={g.fechas}
                    // La ventana ofrece solo los días que aún se pueden soltar
                    onSoltar={() => abrir("soltar", puestos.find((p) => p.numero === g.numero)!, g.fechas.filter(soltable))}
                    sinSoltar={g.fechas.some(soltable) ? undefined : textoHora(reglas.horaLimiteSoltar)}
                    sinAuto={pendiente?.numero === g.numero && g.fechas.includes(pendiente.fecha)}
                  />
                ))
              )}
            </ul>
          )}
        </aside>
        </div>
      </div>

      {/* Ventana "¿Quieres tomar / soltar el …?" */}
      {ventana && (
        <ModalTomar
          accion={ventana.accion}
          puesto={ventana.puesto}
          fechas={ventana.fechas}
          error={error}
          onCancelar={() => setVentana(null)}
          onConfirmar={confirmar}
        />
      )}

      {viaje && <AutoViajero key={viaje.id} viaje={viaje} onFin={terminarViaje} />}

      {/* Aviso flotante */}
      {aviso && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-marca px-4 py-3 text-sm font-medium text-white shadow-lg">
          {aviso}
        </div>
      )}
    </div>
  );
}
