import { sb } from "../supabase";
import { cargarPreferencias, olvidarPreferencias } from "../preferencias";
import { diasEntre, hoyISO, masDias, mesISO, sumarMes } from "../util";

// Catálogo de secciones de la pestaña Gastos, en el orden inicial (el resumen primero). "filtrable": responde a los filtros de periodo, cuenta y categoría.
// Inicio ya no se personaliza: muestra un resumen fijo de cada módulo. Lo que dependía de ingresos (Tu dinero, Cuentas, Ingresos vs. gastos) quedó oculto.
export type IdSeccion =
  | "resumen" | "tarjetas" | "ritmo" | "categorias" | "quien" | "comparativo" | "ultimos" | "buscar" | "comercios" | "porcuenta";

export const SECCIONES: { id: IdSeccion; nombre: string; detalle: string; filtrable: boolean; inicial: boolean }[] = [
  { id: "resumen", nombre: "Resumen", detalle: "Cuánto llevas gastado y cuánto es de suscripciones y compras a meses", filtrable: true, inicial: true },
  { id: "tarjetas", nombre: "Tarjetas", detalle: "Deuda, pago y disponible de cada tarjeta (también en la pestaña Tarjetas)", filtrable: false, inicial: false },
  { id: "categorias", nombre: "En qué se va", detalle: "Gasto por categoría y subcategoría", filtrable: true, inicial: true },
  { id: "ritmo", nombre: "Ritmo de gasto", detalle: "Gasto acumulado del mes y proyección", filtrable: true, inicial: false },
  { id: "quien", nombre: "Quién te debe", detalle: "Lo que te deben de tus gastos de contado", filtrable: false, inicial: true },
  { id: "ultimos", nombre: "Últimos gastos", detalle: "Los gastos más recientes", filtrable: true, inicial: true },
  { id: "comparativo", nombre: "Comparativo", detalle: "Gasto por categoría contra el periodo anterior", filtrable: true, inicial: false },
  { id: "buscar", nombre: "Buscar por categoría", detalle: "Elige una categoría o subcategoría y ve sus gastos", filtrable: true, inicial: false },
  { id: "comercios", nombre: "Dónde más gastas", detalle: "Los comercios con más gasto", filtrable: true, inicial: false },
  { id: "porcuenta", nombre: "Gasto por cuenta", detalle: "Cuánto has gastado con cada tarjeta o cuenta", filtrable: true, inicial: false },
];

export type ConfigInicio = { id: IdSeccion; visible: boolean }[];

export const configInicial = (): ConfigInicio => SECCIONES.map((s) => ({ id: s.id, visible: s.inicial }));

// Une lo guardado con el catálogo: secciones nuevas se agregan al final con su valor inicial
function normalizarCon<T extends string>(catalogo: { id: T; inicial: boolean }[], guardado: unknown): { id: T; visible: boolean }[] {
  const lista = Array.isArray(guardado) ? (guardado as { id: T; visible: boolean }[]).filter((x) => catalogo.some((s) => s.id === x?.id)) : [];
  const vistos = new Set(lista.map((x) => x.id));
  return [...lista.map((x) => ({ id: x.id, visible: !!x.visible })), ...catalogo.filter((s) => !vistos.has(s.id)).map((s) => ({ id: s.id, visible: s.inicial }))];
}
export const normalizar = (guardado: unknown): ConfigInicio => normalizarCon(SECCIONES, guardado);

// Usa las preferencias que ya pidió el arranque (preferencias.ts) en lugar de pedirlas otra vez
export async function cargarConfig(uid: string): Promise<ConfigInicio> {
  const p = await cargarPreferencias(uid);
  // Se guarda aparte de las secciones del Inicio anterior ("secciones") para que Gastos empiece con su orden nuevo
  return normalizar(p?.inicio?.gastos);
}

// Lo de Inicio se guarda junto (secciones y meta): cada cambio conserva lo demás que ya estaba guardado
async function guardarInicio(uid: string, cambio: { gastos?: ConfigInicio; meta?: number; metaModo?: ModoMeta; ciclo?: Ciclo; tarjeta?: ConfigTarjeta }) {
  const actual = (await cargarPreferencias(uid))?.inicio ?? {};
  const r = await sb.from("preferencias").upsert({ user_id: uid, inicio: { ...actual, ...cambio }, updated_at: new Date().toISOString() });
  olvidarPreferencias();
  return r;
}

export const guardarConfig = (uid: string, gastos: ConfigInicio) => guardarInicio(uid, { gastos });

// ---------- Detalle de tarjeta ----------
// Qué secciones se ven en el detalle de una tarjeta de crédito y en qué orden (igual para todas tus tarjetas)
export type IdSeccionTarjeta = "resumen" | "pago" | "cierre" | "periodo" | "porvenir" | "categorias" | "msi" | "aplazados" | "movimientos";
export const SECCIONES_TARJETA: { id: IdSeccionTarjeta; nombre: string; detalle: string; inicial: boolean }[] = [
  { id: "resumen", nombre: "Resumen", detalle: "Lo que debes en total, disponible y límite", inicial: true },
  { id: "pago", nombre: "Tu pago", detalle: "El pago para no generar intereses, su fecha y la casilla de pagada", inicial: true },
  { id: "cierre", nombre: "Cuentas del corte", detalle: "Cuánto es tuyo y cuánto te deben otras personas en cada corte", inicial: true },
  { id: "periodo", nombre: "Periodo actual", detalle: "Compras de contado y mensualidades de este corte", inicial: true },
  { id: "porvenir", nombre: "Próximos cortes", detalle: "Lo que ya viene por meses sin intereses y suscripciones", inicial: true },
  { id: "categorias", nombre: "En qué se va", detalle: "Cargos del corte que estás viendo por categoría", inicial: false },
  { id: "msi", nombre: "Meses sin intereses", detalle: "Cada compra a meses: cuántas van y cuánto falta", inicial: true },
  { id: "aplazados", nombre: "Cargos aplazados", detalle: "Compras que el banco cobra más adelante", inicial: true },
  { id: "movimientos", nombre: "Movimientos", detalle: "Gastos, mensualidades y pagos de cada corte", inicial: true },
];
export type ConfigTarjeta = { id: IdSeccionTarjeta; visible: boolean }[];
export const configTarjetaInicial = (): ConfigTarjeta => SECCIONES_TARJETA.map((s) => ({ id: s.id, visible: s.inicial }));
export async function cargarConfigTarjeta(uid: string): Promise<ConfigTarjeta> {
  const p = await cargarPreferencias(uid);
  const config = normalizarCon(SECCIONES_TARJETA, p?.inicio?.tarjeta);
  // "Cuentas del corte" es nueva: si no estaba guardada, va justo después de "Tu pago" en lugar de al final
  const guardado = Array.isArray(p?.inicio?.tarjeta) ? (p!.inicio!.tarjeta as { id: string }[]) : [];
  if (guardado.length && !guardado.some((x) => x?.id === "cierre")) {
    const nueva = config.filter((c) => c.id !== "cierre");
    nueva.splice(nueva.findIndex((c) => c.id === "pago") + 1, 0, { id: "cierre", visible: true });
    return nueva;
  }
  return config;
}
export const guardarConfigTarjeta = (uid: string, tarjeta: ConfigTarjeta) => guardarInicio(uid, { tarjeta });

// Meta de gasto mensual: un monto fijo o lo que entró de ingresos en el mes (sueldo, bonos y demás)
export type ModoMeta = "ninguna" | "fija" | "ingresos";
export type Meta = { modo: ModoMeta; monto: number };
export async function cargarMeta(uid: string): Promise<Meta> {
  const inicio = (await cargarPreferencias(uid))?.inicio;
  const m = Number(inicio?.meta);
  const monto = Number.isFinite(m) && m > 0 ? m : 0;
  // Los ingresos están ocultos: un límite por ingresos guardado antes se toma como sin límite (no se borra)
  if (inicio?.metaModo === "ingresos") return { modo: "ninguna", monto: 0 };
  return { modo: monto ? "fija" : "ninguna", monto };
}
export const guardarMeta = (uid: string, meta: Meta) =>
  guardarInicio(uid, { metaModo: meta.modo, meta: meta.modo === "fija" ? Math.max(0, meta.monto) : 0 });

// ---------- Filtros (se conservan mientras la app está abierta) ----------
export type Periodo = "mes" | "mes_pasado" | "catorcena" | "catorcena_pasada" | "3m" | "6m" | "anio" | "rango";

// ---------- Periodo de pago ----------
// Mes calendario o catorcena: cada 14 días a partir de un día de pago (por ejemplo, un miércoles sí y uno no)
export type Ciclo = { tipo: "mes" } | { tipo: "catorcena"; ref: string };
export async function cargarCiclo(uid: string): Promise<Ciclo> {
  const c = (await cargarPreferencias(uid))?.inicio?.ciclo as Ciclo | undefined;
  return c?.tipo === "catorcena" && /^\d{4}-\d{2}-\d{2}$/.test(c.ref) ? c : { tipo: "mes" };
}
export async function guardarCiclo(uid: string, ciclo: Ciclo) {
  const r = await guardarInicio(uid, { ciclo });
  filtrosActuales = null; // Inicio vuelve a abrir en el periodo nuevo
  return r;
}
// Inicio de la catorcena que contiene "fecha", contando de 14 en 14 días desde el día de pago "ref"
export const inicioCatorcena = (fecha: string, ref: string) => masDias(ref, 14 * Math.floor(diasEntre(ref, fecha) / 14));
// Día de pago de referencia de la catorcena (null = mes calendario); Inicio lo fija al cargar tus preferencias
let refCatorcena: string | null = null;
export const fijarCatorcena = (ref: string | null) => { refCatorcena = ref; };
export const catorcenaActiva = () => refCatorcena;
export type Filtros = { periodo: Periodo; desde: string; hasta: string; cuentas: string[]; categoria: string; sub: string };

let filtrosActuales: Filtros | null = null;
export const filtrosIniciales = (): Filtros => ({ periodo: refCatorcena ? "catorcena" : "mes", desde: mesISO(), hasta: hoyISO(), cuentas: [], categoria: "", sub: "" });
export const filtrosElegidos = () => filtrosActuales !== null;
export const leerFiltros = () => filtrosActuales ?? filtrosIniciales();
export const recordarFiltros = (f: Filtros) => { filtrosActuales = f; };

// Rango [desde, hasta) del periodo elegido y del periodo anterior de la misma duración
export function rango(f: Filtros): { desde: string; hasta: string; antDesde: string; antHasta: string; meses: number; unMes: boolean } {
  const mes = mesISO();
  const porMeses = (desde: string, k: number) => ({ desde, hasta: sumarMes(desde, k), antDesde: sumarMes(desde, -k), antHasta: desde, meses: k, unMes: k === 1 });
  switch (f.periodo) {
    case "mes": return porMeses(mes, 1);
    case "mes_pasado": return porMeses(sumarMes(mes, -1), 1);
    case "catorcena": case "catorcena_pasada": {
      const d = masDias(inicioCatorcena(hoyISO(), refCatorcena ?? hoyISO()), f.periodo === "catorcena" ? 0 : -14);
      return { desde: d, hasta: masDias(d, 14), antDesde: masDias(d, -14), antHasta: d, meses: 1, unMes: false };
    }
    case "3m": return porMeses(sumarMes(mes, -2), 3);
    case "6m": return porMeses(sumarMes(mes, -5), 6);
    case "anio": { const d = `${mes.slice(0, 4)}-01-01`; const k = Number(mes.slice(5, 7)); return porMeses(d, k); }
    default: {
      const d = f.desde <= f.hasta ? f.desde : f.hasta, h = masDias(f.desde <= f.hasta ? f.hasta : f.desde, 1);
      const largo = diasEntre(d, h);
      return { desde: d, hasta: h, antDesde: masDias(d, -largo), antHasta: d, meses: Math.max(1, Math.round(largo / 30)), unMes: false };
    }
  }
}

export const NOMBRE_PERIODO: Record<Periodo, string> = {
  mes: "Este mes", mes_pasado: "Mes pasado", catorcena: "Esta catorcena", catorcena_pasada: "Catorcena pasada", "3m": "Últimos 3 meses", "6m": "Últimos 6 meses", anio: "Este año", rango: "Fechas",
};

export type Gasto = {
  movimiento_id: string; fecha: string; monto: number; categoria_id: string | null; categoria: string; icono: string | null;
  sub_id: string | null; sub: string | null; cuenta_id: string | null; cuenta: string; cuenta_tipo: string | null; texto: string;
};

export const pasaFiltro = (g: Gasto, f: Filtros) =>
  (!f.cuentas.length || (g.cuenta_id !== null && f.cuentas.includes(g.cuenta_id)))
  && (!f.categoria || (g.categoria_id ?? "sin") === f.categoria)
  && (!f.sub || (f.sub === "general" ? !g.sub_id : g.sub_id === f.sub));
