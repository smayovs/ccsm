import { sb } from "../supabase";
import { cargarPreferencias, olvidarPreferencias } from "../preferencias";

// Une lo guardado con el catálogo: secciones nuevas se agregan al final con su valor inicial
function normalizarCon<T extends string>(catalogo: { id: T; inicial: boolean }[], guardado: unknown): { id: T; visible: boolean }[] {
  const lista = Array.isArray(guardado) ? (guardado as { id: T; visible: boolean }[]).filter((x) => catalogo.some((s) => s.id === x?.id)) : [];
  const vistos = new Set(lista.map((x) => x.id));
  return [...lista.map((x) => ({ id: x.id, visible: !!x.visible })), ...catalogo.filter((s) => !vistos.has(s.id)).map((s) => ({ id: s.id, visible: s.inicial }))];
}

// La configuración se guarda junto con otras preferencias: cada cambio conserva lo demás que ya estaba guardado
async function guardarInicio(uid: string, cambio: { tarjeta: ConfigTarjeta }) {
  const actual = (await cargarPreferencias(uid))?.inicio ?? {};
  const r = await sb.from("preferencias").upsert({ user_id: uid, inicio: { ...actual, ...cambio }, updated_at: new Date().toISOString() });
  olvidarPreferencias();
  return r;
}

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
  { id: "movimientos", nombre: "Movimientos", detalle: "Gastos, mensualidades y devoluciones de cada corte", inicial: true },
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
