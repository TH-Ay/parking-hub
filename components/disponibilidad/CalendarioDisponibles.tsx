// Calendario de puestos disponibles: vista Mes (por defecto), Semana o Día.
// Mes y Semana marcan cuántos libres hay cada día; al tocar un día se abre la vista Día con el detalle.
import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CircleParking } from "lucide-react";
import { diaSemana, esHabil, fechaTexto, habil, lunesDe, mesDe, sumarDias, sumarMeses } from "@/components/estacionamientos/fechas";
import { COLOR_AUTO, COLOR_ZONA, type Puesto } from "@/components/estacionamientos/datosPrueba";
import { ASFALTO } from "@/components/estacionamientos/asfalto";
import AutoCenital from "@/components/estacionamientos/AutoCenital";

// Autitos que pasan por la calle de abajo del calendario: pista, color, duración de la vuelta y punto de partida
const PASAN_CALLE = [
  { arriba: true, color: "#378add", duracion: 14, retraso: -3 },
  { arriba: true, color: "#ef9f27", duracion: 19, retraso: -11 },
  { arriba: false, color: "#e8766b", duracion: 16, retraso: -6 },
  { arriba: false, color: "#8397a0", duracion: 22, retraso: -15 },
];

export type Libre = { puesto: Puesto; deQuien?: string };
// Puesto del dueño que él mismo liberó ese día (solo informativo: no se puede tomar ni suma al contador)
export type Propio = { puesto: Puesto; tomadoPor?: string };
// Día "cerrado" (en gris, sin libres): feriado o todavía fuera del plazo para tomar. detalle = texto al pasar el mouse
export type Cerrado = { texto: string; detalle: string };
type Vista = "mes" | "semana" | "dia";
// Puesto que ese día ocupa otra persona (Prestado o Rotación). Sin nombre: viene de la rpc ocupacion_publica.
export type Ocupado = { fecha: string; numero: string; piso: string; tipo: "prestado" | "rotacion" };

// Prestados y Rotación: mismos colores y letras que los grupos del plano del admin (solo informativo)
const OCUPADOS = [
  { tipo: "prestado", titulo: "Prestados", singular: "prestado", plural: "prestados", letra: "P", color: COLOR_ZONA.tomados, auto: COLOR_AUTO.tomados },
  { tipo: "rotacion", titulo: "Rotación", singular: "rotación", plural: "rotación", letra: "R", color: COLOR_ZONA.rotacion, auto: COLOR_AUTO.rotacion },
] as const;
const contar = (ocupados: Ocupado[]) => OCUPADOS.map((o) => ({ ...o, puestos: ocupados.filter((x) => x.tipo === o.tipo) }));

type Props = {
  hoy: string;
  libresEn: (fecha: string) => Libre[];
  onElegir: (puesto: Puesto, fecha: string) => void; // el usuario tocó un puesto libre
  propioEn?: (fecha: string) => Propio | null;
  cerradoEn?: (fecha: string) => Cerrado | null;
  sinLimiteEn?: SinLimiteEn;
  ocupadosEn?: (fecha: string) => Ocupado[];
};
// Día sin límite semanal (lo marca el admin en "Reglas de reserva"): devuelve el texto de ayuda, o null si tiene límite
type SinLimiteEn = (fecha: string) => string | null;

// Etiqueta pequeña "Sin límite" (no consume el cupo semanal)
function EtiquetaSinLimite({ detalle }: { detalle: string }) {
  return (
    <span title={detalle} className="whitespace-nowrap rounded border border-acento/40 bg-acento/10 px-1 text-[10px] font-semibold text-acento">
      Sin límite
    </span>
  );
}

// Solo días hábiles (lunes a viernes): la oficina no usa los estacionamientos el fin de semana
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie"];
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export default function CalendarioDisponibles({
  hoy,
  libresEn,
  onElegir,
  propioEn = () => null,
  cerradoEn = () => null,
  sinLimiteEn = () => null,
  ocupadosEn = () => [],
}: Props) {
  const [vista, setVista] = useState<Vista>("mes");
  const [foco, setFoco] = useState(habil(hoy)); // fecha que se está mirando

  const [pasada, setPasada] = useState<Pasada | null>(null); // autito que cruza la pista al cambiar de fecha

  // Flechas ‹ ›: mueven un mes, una semana o un día hábil según la vista
  function mover(n: number) {
    setPasada({ id: Date.now(), direccion: n > 0 ? 1 : -1 });
    if (vista === "mes") setFoco(sumarMeses(foco, n));
    else if (vista === "semana") setFoco(sumarDias(foco, 7 * n));
    else setFoco(habil(sumarDias(foco, n), n));
  }

  const lunes = lunesDe(foco);
  const titulo =
    vista === "mes"
      ? mayuscula(fechaTexto(foco, { month: "long", year: "numeric" }))
      : vista === "semana"
        ? `${fechaTexto(lunes, { day: "numeric", month: "short" })} – ${fechaTexto(sumarDias(lunes, 4), { day: "numeric", month: "short" })}`
        : mayuscula(fechaTexto(foco, { weekday: "long", day: "numeric", month: "long" }));

  const abrirDia = (fecha: string) => {
    setFoco(fecha);
    setVista("dia");
  };

  return (
    <section className="overflow-hidden rounded-xl border border-black/10 bg-white p-3 shadow-sm lg:p-5">
      {/* Franja de barrera (amarilla y negra), como la entrada de un estacionamiento */}
      <div
        className="-mx-3 -mt-3 mb-3 h-2.5 lg:-mx-5 lg:-mt-5 lg:mb-4"
        style={{ backgroundImage: "repeating-linear-gradient(45deg, #facc15 0 10px, #1f2328 10px 20px)" }}
      />

      {/* Encabezado: título, flechas, "Hoy" y selector de vista (en pantallas angostas pasa a dos líneas) */}
      <div className="flex flex-wrap items-center justify-between gap-2 lg:gap-3">
        <div className="flex flex-wrap items-center gap-1 lg:gap-2">
          <button onClick={() => mover(-1)} className="rounded-md p-1.5 text-marca hover:bg-marca/5" aria-label="Anterior">
            <ChevronLeft size={18} />
          </button>
          <h2 className="text-center text-base font-semibold text-marca md:min-w-44 md:text-lg">{titulo}</h2>
          <button onClick={() => mover(1)} className="rounded-md p-1.5 text-marca hover:bg-marca/5" aria-label="Siguiente">
            <ChevronRight size={18} />
          </button>
          <button onClick={() => setFoco(habil(hoy))} className="ml-1 rounded-md border border-black/10 px-2.5 py-1 text-xs font-semibold text-marca hover:bg-marca/5">
            Hoy
          </button>
        </div>
        <div className="flex rounded-md border border-black/10 p-0.5">
          {(["dia", "semana", "mes"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setVista(v)}
              className={`rounded px-3 py-1 text-xs font-semibold ${vista === v ? "bg-marca text-white" : "text-marca hover:bg-marca/5"}`}
            >
              {v === "dia" ? "Día" : v === "semana" ? "Semana" : "Mes"}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        {vista === "mes" && <VistaMes foco={foco} hoy={hoy} libresEn={libresEn} onDia={abrirDia} cerradoEn={cerradoEn} sinLimiteEn={sinLimiteEn} ocupadosEn={ocupadosEn} />}
        {vista === "semana" && (
          <VistaSemana
            lunes={lunes}
            hoy={hoy}
            libresEn={libresEn}
            onDia={abrirDia}
            onElegir={onElegir}
            propioEn={propioEn}
            cerradoEn={cerradoEn}
            sinLimiteEn={sinLimiteEn}
            ocupadosEn={ocupadosEn}
          />
        )}
        {vista === "dia" && (
          <VistaDia
            fecha={foco}
            hoy={hoy}
            libres={libresEn(foco)}
            onElegir={onElegir}
            propio={foco < hoy ? null : propioEn(foco)}
            cerrado={cerradoEn(foco)}
            sinLimite={sinLimiteEn(foco)}
            ocupados={ocupadosEn(foco)}
          />
        )}
      </div>

      <Pista pasada={pasada} />
    </section>
  );
}

type VistaProps = {
  hoy: string;
  libresEn: (fecha: string) => Libre[];
  onDia: (fecha: string) => void;
  cerradoEn: (fecha: string) => Cerrado | null;
  sinLimiteEn: SinLimiteEn;
  ocupadosEn: (fecha: string) => Ocupado[];
};
type Elegir = (puesto: Puesto, fecha: string) => void; // tocar un puesto libre para tomarlo

type Pasada = { id: number; direccion: 1 | -1 };

// Pista de abajo del calendario: al avanzar (›) un autito la cruza hacia la derecha; al retroceder (‹), hacia la izquierda
function Pista({ pasada }: { pasada: Pasada | null }) {
  const auto = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = auto.current;
    if (!el || !pasada || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ancho = el.parentElement!.clientWidth;
    const [inicio, fin] = pasada.direccion > 0 ? [-50, ancho + 50] : [ancho + 50, -50];
    const giro = pasada.direccion > 0 ? 90 : -90; // el dibujo mira hacia arriba: lo giramos hacia donde avanza
    const animacion = el.animate(
      [
        { transform: `translateX(${inicio}px) translateY(-50%) rotate(${giro}deg)` },
        { transform: `translateX(${fin}px) translateY(-50%) rotate(${giro}deg)` },
      ],
      { duration: 1400, easing: "ease-in-out" },
    );
    return () => animacion.cancel();
  }, [pasada]);

  return (
    <div className="relative -mx-3 -mb-3 mt-3 h-10 overflow-hidden lg:-mx-5 lg:-mb-5 lg:mt-4" style={ASFALTO}>
      <div className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-amber-300/80" />
      {/* Autitos que pasan todo el rato (como en el login): pista de arriba → derecha, pista de abajo ← izquierda */}
      {PASAN_CALLE.map((a, i) => (
        <div
          key={i}
          aria-hidden
          className={`auto-en-movimiento absolute left-0 -mt-3 ${a.arriba ? "top-[30%]" : "top-[72%]"} ${
            a.arriba
              ? "animate-[manejar-derecha_var(--duracion)_linear_var(--retraso)_infinite]"
              : "animate-[manejar-izquierda_var(--duracion)_linear_var(--retraso)_infinite]"
          }`}
          style={{ "--duracion": `${a.duracion}s`, "--retraso": `${a.retraso}s` } as React.CSSProperties}
        >
          <AutoCenital color={a.color} className="h-6" />
        </div>
      ))}
      <div ref={auto} className="absolute left-0 top-1/2" style={{ transform: "translateX(-60px) translateY(-50%)" }}>
        <AutoCenital color="#13a699" className="h-8" />
      </div>
    </div>
  );
}

// Mes: cuadrícula de lunes a viernes; cada día dice cuántos libres hay
function VistaMes({ foco, hoy, libresEn, onDia, cerradoEn, sinLimiteEn, ocupadosEn }: VistaProps & { foco: string }) {
  const { desde, hasta } = mesDe(foco);
  const dias: string[] = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) if (esHabil(f)) dias.push(f);
  const vacios = diaSemana(dias[0]) - 1; // casillas vacías antes del primer día hábil

  return (
    <>
    <div className="grid grid-cols-5 gap-1.5">
      {DIAS.map((d) => (
        <div key={d} className="pb-1 text-center text-xs font-semibold text-marca-gris">{d}</div>
      ))}
      {Array.from({ length: vacios }, (_, i) => <div key={`v${i}`} />)}
      {dias.map((f) => {
        const pasado = f < hoy;
        const cerrado = pasado ? null : cerradoEn(f); // feriado o fuera de plazo: gris, sin libres
        const n = pasado || cerrado ? 0 : libresEn(f).length;
        const sinLimite = pasado || cerrado ? null : sinLimiteEn(f);
        const ocupados = pasado || cerrado ? [] : contar(ocupadosEn(f)).filter((o) => o.puestos.length > 0);
        return (
          <button
            key={f}
            onClick={() => onDia(f)}
            title={cerrado?.detalle}
            className={`flex min-h-20 flex-col items-start justify-between gap-1 rounded-lg border p-2 text-left transition hover:border-acento ${
              f === hoy ? "border-acento ring-1 ring-acento" : "border-black/10"
            } ${pasado ? "bg-black/[0.02] text-marca-gris/60" : cerrado ? "bg-black/[0.05] text-marca-gris" : n > 0 ? "bg-emerald-50" : "bg-white"}`}
          >
            <span className="flex w-full items-center justify-between gap-1">
              <span className={`text-sm font-semibold ${pasado || cerrado ? "" : "text-marca"}`}>{Number(f.slice(8))}</span>
              {sinLimite !== null && <EtiquetaSinLimite detalle={sinLimite} />}
            </span>
            {cerrado && <span className="text-[11px] font-semibold text-marca-gris">{cerrado.texto}</span>}
            {!pasado && !cerrado && (
              <span className="flex flex-wrap items-center gap-1">
                {n > 0 ? (
                  <span className="flex items-center gap-1 whitespace-nowrap rounded bg-emerald-500 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                    <CircleParking size={12} className="shrink-0" />
                    {n}
                    {/* en pantallas angostas solo el número */}
                    <span className="hidden xl:inline"> {n === 1 ? "libre" : "libres"}</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-marca-gris">Sin libres</span>
                )}
                {/* Prestados (morado) y Rotación (ámbar): solo informativo; en pantallas angostas, letra + número */}
                {ocupados.map((o) => (
                  <span
                    key={o.tipo}
                    title={`${o.puestos.length} ${o.puestos.length === 1 ? o.singular : o.plural}`}
                    className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${o.color}`}
                  >
                    <span className="xl:hidden">{o.letra} </span>
                    {o.puestos.length}
                    <span className="hidden xl:inline"> {o.puestos.length === 1 ? o.singular : o.plural}</span>
                  </span>
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
    {/* Leyenda de colores */}
    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-marca-gris">
      <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded bg-emerald-500" /> Libres</span>
      {OCUPADOS.map((o) => (
        <span key={o.tipo} className="flex items-center gap-1">
          <i className={`h-2.5 w-2.5 rounded ${o.color}`} /> {o.letra} = {o.titulo}
        </span>
      ))}
    </div>
    </>
  );
}

// Semana: 5 columnas (lunes a viernes) con los números de los puestos libres de cada día
// Cada columna: el encabezado (día) abre la vista Día; cada etiqueta verde abre "¿Quieres tomar…?"
function VistaSemana({
  lunes,
  hoy,
  libresEn,
  onDia,
  onElegir,
  propioEn,
  cerradoEn,
  sinLimiteEn,
  ocupadosEn,
}: VistaProps & { lunes: string; onElegir: Elegir; propioEn: (fecha: string) => Propio | null }) {
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {DIAS.map((d, i) => {
        const f = sumarDias(lunes, i);
        const pasado = f < hoy;
        const cerrado = pasado ? null : cerradoEn(f); // feriado o fuera de plazo: gris, sin libres
        const libres = pasado || cerrado ? [] : libresEn(f);
        const propio = pasado ? null : propioEn(f);
        const sinLimite = pasado || cerrado ? null : sinLimiteEn(f);
        const ocupados = pasado || cerrado ? [] : contar(ocupadosEn(f)).filter((o) => o.puestos.length > 0);
        return (
          <div
            key={f}
            title={cerrado?.detalle}
            className={`flex min-h-48 flex-col gap-1.5 rounded-lg border p-2 ${
              f === hoy ? "border-acento ring-1 ring-acento" : "border-black/10"
            } ${pasado ? "bg-black/[0.02] text-marca-gris/60" : cerrado ? "bg-black/[0.05] text-marca-gris" : ""}`}
          >
            <button onClick={() => onDia(f)} className="flex flex-col items-start rounded text-left hover:text-acento">
              <span className="text-xs font-semibold text-marca-gris">{d}</span>
              <span className={`text-lg font-semibold ${pasado ? "" : "text-marca"}`}>{Number(f.slice(8))}</span>
            </button>
            {cerrado && <span className="text-[11px] font-semibold text-marca-gris">{cerrado.texto}</span>}
            {sinLimite !== null && <EtiquetaSinLimite detalle={sinLimite} />}
            {!pasado && !cerrado && libres.length === 0 && !propio && <span className="text-[11px] text-marca-gris">Sin libres</span>}
            {/* Tu puesto liberado (turquesa claro, no se toma) */}
            {propio && (
              <span
                title={propio.tomadoPor ? `Lo tomó ${propio.tomadoPor}` : "Liberado por ti"}
                className="rounded border border-dashed border-acento bg-acento/10 px-1 py-1 text-center font-mono text-xs font-black text-acento"
              >
                {propio.puesto.numero} · tuyo
              </span>
            )}
            {libres.map(({ puesto }) => (
              // Etiqueta verde (el mismo verde de la vista Mes) con la "P" y el número del puesto
              <button
                key={puesto.numero}
                onClick={() => onElegir(puesto, f)}
                title={`Tomar el ${puesto.numero}`}
                className="flex items-center justify-center gap-1 rounded bg-emerald-500 px-1 py-1 font-mono text-xs font-black text-white transition hover:bg-emerald-600"
              >
                <CircleParking size={12} className="hidden shrink-0 xl:block" />
                {puesto.numero}
              </button>
            ))}
            {/* Prestados y Rotación de ese día: solo informativo (no se pueden tocar) */}
            {ocupados.map((o) => (
              <span
                key={o.tipo}
                title={o.puestos.map((x) => x.numero).join(", ")}
                className={`rounded px-1 py-1 text-center text-[11px] font-semibold ${o.color}`}
              >
                {o.titulo}: {o.puestos.length}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// Día: los puestos libres dibujados como cajones vacíos sobre asfalto; al tocar uno se abre "¿Quieres tomar…?"
function VistaDia(props: {
  fecha: string;
  hoy: string;
  libres: Libre[];
  onElegir: Elegir;
  propio: Propio | null;
  cerrado: Cerrado | null;
  sinLimite: string | null;
  ocupados: Ocupado[];
}) {
  const { fecha, hoy, libres, onElegir, propio, cerrado, sinLimite, ocupados } = props;
  const grupos = contar(ocupados).filter((o) => o.puestos.length > 0);
  if (fecha < hoy) return <p className="py-10 text-center text-sm text-marca-gris">Este día ya pasó.</p>;
  if (cerrado) return <p className="py-10 text-center text-sm text-marca-gris">{cerrado.texto}: {cerrado.detalle}</p>;
  // Aviso de día sin límite (arriba de los cajones)
  const avisoSinLimite = sinLimite !== null && (
    <p className="mb-2 flex items-center gap-2 text-xs text-marca-gris">
      <EtiquetaSinLimite detalle={sinLimite} /> {sinLimite}
    </p>
  );
  if (libres.length === 0 && !propio && grupos.length === 0)
    return (
      <div className="py-10 text-center text-sm text-marca-gris">
        {avisoSinLimite && <div className="flex justify-center">{avisoSinLimite}</div>}
        No hay estacionamientos libres este día.
      </div>
    );
  return (
    <>
    {avisoSinLimite}
    <div className="overflow-hidden rounded-xl shadow-inner" style={ASFALTO}>
      {libres.length === 0 && !propio && <p className="px-4 pt-4 text-sm text-white/70">No hay estacionamientos libres este día.</p>}
      <div className="grid grid-cols-2 px-3 pt-3 sm:grid-cols-3 xl:grid-cols-5">
        {/* Tu puesto liberado: borde punteado turquesa, no se puede tomar */}
        {propio && (
          <div className="flex h-40 flex-col items-center justify-between border-x-2 border-t-2 border-dashed border-acento bg-acento/15 px-1.5 pb-1.5 pt-2">
            <span className="self-start rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-white/80">
              N{propio.puesto.piso}
            </span>
            <span className="max-w-full text-center text-[11px] font-semibold text-teal-200">
              {propio.tomadoPor ? `Lo tomó ${propio.tomadoPor}` : "Liberado por ti"}
            </span>
            <span className="self-start font-mono text-xl font-black tracking-wider text-white/90">{propio.puesto.numero}</span>
          </div>
        )}
        {libres.map(({ puesto, deQuien }) => (
          <button
            key={puesto.numero}
            onClick={() => onElegir(puesto, fecha)}
            title={`Tomar el ${puesto.numero}`}
            className="flex h-40 flex-col items-center justify-between border-x-2 border-t-2 border-white/70 bg-emerald-400/15 px-1.5 pb-1.5 pt-2 transition hover:bg-emerald-400/30"
          >
            <span className="self-start rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-white/80">
              N{puesto.piso}
            </span>
            <div className="flex max-w-full flex-col items-center gap-1">
              <CircleParking size={30} className="text-emerald-300" />
              <span className="max-w-full truncate text-[11px] font-medium text-emerald-200">
                {deQuien ? `de ${deQuien}` : "Libre"}
              </span>
            </div>
            <span className="self-start font-mono text-xl font-black tracking-wider text-white/90">{puesto.numero}</span>
          </button>
        ))}
      </div>
      {/* Pista de circulación con línea amarilla discontinua */}
      <div className="flex h-8 items-center px-3">
        <div className="w-full border-t-4 border-dashed border-amber-300/80" />
      </div>
      {/* Prestados y Rotación: una fila por grupo, cada puesto con número y piso, sin nombre ni acción */}
      {grupos.map((g) => (
        <div key={g.tipo}>
          <div className="flex items-center gap-2 px-3 pt-2">
            <span className={`flex h-6 w-6 items-center justify-center rounded text-xs font-black shadow ${g.color}`}>{g.letra}</span>
            <span className="text-sm font-semibold text-white/90">{g.titulo}</span>
            <span className="text-xs text-white/60">· {g.puestos.length}</span>
          </div>
          <div className="grid grid-cols-2 px-3 pt-2 sm:grid-cols-3 xl:grid-cols-5">
            {g.puestos.map((x) => (
              <div
                key={x.numero}
                title={`${x.numero} · ${g.titulo}`}
                className="flex h-40 flex-col items-center justify-between border-x-2 border-t-2 border-white/70 px-1.5 pb-1.5 pt-2"
              >
                <span className="self-start rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-white/80">{x.piso}</span>
                <div className="flex flex-col items-center gap-1">
                  <AutoCenital className="h-14" color={g.auto} />
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${g.color}`}>{g.titulo}</span>
                </div>
                <span className="self-start font-mono text-xl font-black tracking-wider text-white/90">{x.numero}</span>
              </div>
            ))}
          </div>
          <div className="flex h-8 items-center px-3">
            <div className="w-full border-t-4 border-dashed border-amber-300/80" />
          </div>
        </div>
      ))}
    </div>
    </>
  );
}
