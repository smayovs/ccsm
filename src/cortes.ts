import { sb } from "./supabase";
import { diasEntre } from "./util";
import type { EstadoLeido, MovLeido, MsiLeida } from "./leerEstado";

// Un corte de una tarjeta como lo calcula la base (resumen_corte). "calculado" sale de lo registrado;
// "total_banco" es lo que dice el estado de cuenta, si se escribió: ese es el que se paga.
export type Esperada = { suscripcion_id: string; servicio: string; monto: number; fecha: string; categoria_id: string | null };
export type Corte = {
  mes: string; ini: string; fin: string; fecha_pago: string | null; contado: number; devoluciones: number; mensualidades: number; suscripciones: number;
  calculado: number; total_banco: number | null; revisado: boolean; pagado: boolean; esperadas?: Esperada[]; total?: number;
};
export type MesPorVenir = { mes: string; corte: string; compras: number; mensualidades: number; suscripciones: number };

export const totalCorte = (c: Pick<Corte, "calculado" | "total_banco">) => Number(c.total_banco ?? c.calculado);

// Lo que se anota de un corte: pagado, revisado o el total del banco. No crea ningún movimiento.
export const anotarCorte = (cuenta: string, mes: string, cambio: { pagado_at?: string | null; revisado_at?: string | null; total_banco?: number | null }) =>
  sb.from("cortes").upsert({ cuenta_id: cuenta, mes, ...cambio }, { onConflict: "cuenta_id,mes" });
export const marcarPagado = (cuenta: string, mes: string, si: boolean) => anotarCorte(cuenta, mes, { pagado_at: si ? new Date().toISOString() : null });

// Diferencia con el banco. Menos de un peso es redondeo de las mensualidades.
export const cuadra = (dif: number) => Math.abs(dif) < 1;

// ---------- Estado de cuenta en PDF contra lo registrado ----------
export type LineaCorte = { id: string; fecha: string; monto: number; entra: boolean; texto: string; meses?: number; k?: number; esperada?: boolean };
export type Comparacion = {
  coinciden: string[];                                  // líneas de la app que también vienen en el PDF
  faltan: MovLeido[];                                   // cargos y devoluciones del PDF que no están en la app
  faltanMeses: MsiLeida[];                              // compras a meses del PDF que no están en la app
  enPdf: { id: string; monto: number; fecha: string }[]; // suscripciones esperadas que ya vienen en el PDF, con su cobro real
  otroPago: { id: string; texto: string; n: number }[]; // compras a meses en las que el banco lleva otro número de pago
};

const mismo = (a: number, b: number) => Math.abs(a - b) < 0.01;
const palabras = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2);
const parecido = (a: string, b: string) => { const s = new Set(palabras(a)); return palabras(b).filter((x) => s.has(x)).length; };
// El pago de la tarjeta viene como abono en el estado de cuenta, pero aquí es solo una casilla
const esPago = (m: MovLeido) => m.abono && !/devoluci|\bdev\b/i.test(m.descripcion)
  && /\bpagos?\b|gracias|spei|transferencia|interbancari|dep[oó]sito/i.test(m.descripcion.replace(/mercado\s*pago/gi, ""));

// Empareja cada renglón del PDF con una línea del corte, una sola vez: mismo importe y fecha cercana (los de texto más parecido
// y fecha más próxima primero). Una suscripción esperada se reconoce por su nombre o su importe y se confirma aparte.
export function compararConPdf(leido: Pick<EstadoLeido, "movimientos" | "msi">, lineas: LineaCorte[]): Comparacion {
  const usadas = new Set<string>();
  const faltan: MovLeido[] = [];
  const enPdf: Comparacion["enPdf"] = [];
  const contado = lineas.filter((l) => !l.meses && !l.esperada);
  const esperadas = lineas.filter((l) => l.esperada);
  for (const p of leido.movimientos) {
    if (esPago(p)) continue;
    const l = contado.filter((x) => !usadas.has(x.id) && x.entra === p.abono && mismo(x.monto, p.monto) && Math.abs(diasEntre(x.fecha, p.fecha)) <= 5)
      .sort((a, b) => parecido(b.texto, p.descripcion) - parecido(a.texto, p.descripcion) || Math.abs(diasEntre(a.fecha, p.fecha)) - Math.abs(diasEntre(b.fecha, p.fecha)))[0];
    if (l) { usadas.add(l.id); continue; }
    const e = p.abono ? undefined : esperadas.find((x) => !enPdf.some((y) => y.id === x.id) && Math.abs(diasEntre(x.fecha, p.fecha)) <= 10
      && (mismo(x.monto, p.monto) || parecido(x.texto, p.descripcion) > 0));
    if (e) enPdf.push({ id: e.id, monto: p.monto, fecha: p.fecha });
    // La mensualidad de una compra a meses también puede venir como un renglón más
    else if (!lineas.some((x) => x.meses && !p.abono && mismo(x.monto, p.monto))) faltan.push(p);
  }
  const otroPago: Comparacion["otroPago"] = [];
  const libres: MsiLeida[] = [...leido.msi];
  const sueltas: LineaCorte[] = [];
  for (const l of lineas.filter((x) => x.meses)) {
    const i = libres.map((p, j) => ({ p, j })).filter(({ p }) => p.m === l.meses && p.mensualidad !== null && Math.abs(p.mensualidad - l.monto) <= 1)
      .sort((a, b) => Number(b.p.n === l.k) - Number(a.p.n === l.k) || parecido(b.p.descripcion, l.texto) - parecido(a.p.descripcion, l.texto))[0]?.j;
    if (i === undefined) { sueltas.push(l); continue; }
    const [p] = libres.splice(i, 1);
    if (p.n === l.k) usadas.add(l.id); else otroPago.push({ id: l.id, texto: l.texto, n: p.n });
  }
  // Dos compras del banco registradas aquí como una sola: mismo plazo y pago, y juntas suman la mensualidad
  for (const l of sueltas) {
    const mias = libres.filter((p) => p.m === l.meses && p.n === l.k && p.mensualidad !== null);
    const a = mias.find((p) => mias.some((q) => q !== p && Math.abs(p.mensualidad! + q.mensualidad! - l.monto) <= 1));
    const b = a && mias.find((q) => q !== a && Math.abs(a.mensualidad! + q.mensualidad! - l.monto) <= 1);
    if (!a || !b) continue;
    libres.splice(libres.indexOf(a), 1); libres.splice(libres.indexOf(b), 1);
    usadas.add(l.id);
  }
  return { coinciden: [...usadas], faltan, faltanMeses: libres.filter((p) => p.mensualidad !== null), enPdf, otroPago };
}
