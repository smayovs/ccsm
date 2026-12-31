import { mesISO, sumarMes } from "./util";
import type { FilaCat } from "./desglose";

// Un renglón de analisis_cortes: lo de una tarjeta en un corte, por clase, categoría y persona (familiar_id nulo = tuyo).
// "banco" es la diferencia entre el total del estado de cuenta y lo registrado.
export type Clase = "compra" | "msi" | "suscripcion" | "devolucion" | "banco";
export type FilaCorte = { cuenta_id: string; mes: string; clase: Clase; familiar_id: string | null; monto: number;
  categoria_id: string | null; categoria: string | null; icono: string | null; sub_id: string | null; sub: string | null };

export const suma = (l: { monto: number }[]) => Math.round(l.reduce((a, x) => a + x.monto, 0) * 100) / 100;

// Meses con historia: desde el primero con compras registradas (antes solo hay mensualidades de compras viejas y el corte se vería incompleto)
export function mesesConHistoria(filas: FilaCorte[], hasta: string, n = 12): string[] {
  const primero = filas.filter((f) => f.clase === "compra" && f.mes <= hasta).map((f) => f.mes).sort()[0];
  if (!primero) return [];
  return Array.from({ length: n }, (_, k) => sumarMes(hasta, k - n + 1)).filter((m) => m >= primero);
}

// Tu parte y la de cada persona
export function porPersona(filas: FilaCorte[]) {
  const r: Record<string, number> = {};
  for (const f of filas) if (f.familiar_id) r[f.familiar_id] = (r[f.familiar_id] ?? 0) + f.monto;
  const personas = Object.entries(r).map(([id, monto]) => ({ id, monto: Math.round(monto * 100) / 100 })).filter((x) => x.monto > 0.004).sort((a, b) => b.monto - a.monto);
  return { tuyo: suma(filas.filter((f) => !f.familiar_id)), otros: suma(personas), personas };
}

// Para el desglose por categoría: devoluciones y diferencias con el banco van en su propio renglón
export const comoCategorias = (filas: FilaCorte[]): FilaCat[] => filas.map((f) =>
  f.clase === "banco" ? { ...f, categoria_id: "banco", categoria: "Sin detallar", icono: null }
    : f.clase === "devolucion" ? { ...f, categoria_id: "devolucion", categoria: "Devoluciones", icono: null }
      : { ...f, categoria: f.categoria ?? "Sin categoría" });

// Compras a meses que terminan: en qué corte es su último pago y cuánto deja de cobrarse cada mes
export function liberaciones<T extends { ultimo_mes: string; mensualidad: number; estado: string }>(compras: T[]) {
  const r: Record<string, T[]> = {};
  for (const x of compras) if (x.estado === "Activa") (r[mesISO(x.ultimo_mes)] ??= []).push(x);
  return Object.entries(r).map(([mes, lista]) => ({ mes, lista, monto: Math.round(lista.reduce((a, x) => a + x.mensualidad, 0) * 100) / 100 })).sort((a, b) => a.mes.localeCompare(b.mes));
}
