import type { Cuenta, Familiar } from "./contexto";
import { mesDeCorte } from "./cobros";

// Descarga del historial en CSV (Excel, Numbers o Google Sheets). Lo que se borra se decide en la base: historial_previa y borrar_historial.

// Un texto que empieza con = + - @ lo tomaría la hoja de cálculo como fórmula; los nombres de comercio vienen de fuera
const celda = (v: unknown) => {
  const s = typeof v === "string" && /^[\s]*[=+\-@]/.test(v) ? "'" + v : String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
// La marca del inicio hace que Excel lea bien los acentos
export const aCsv = (filas: unknown[][]) => "\ufeff" + filas.map((f) => f.map(celda).join(",")).join("\r\n") + "\r\n";

export const SELECT_HISTORIAL = `id, fecha, fecha_compra, tipo, monto, meses_msi, descripcion, comercio, origen, cuenta_id,
  cuenta:cuentas!movimientos_cuenta_id_fkey(nombre, tipo), destino:cuentas!movimientos_cuenta_destino_id_fkey(nombre),
  categoria:categorias!movimientos_categoria_id_fkey(nombre, padre:padre_id(nombre)), familiar:familiares!movimientos_familiar_id_fkey(nombre),
  partes:partes_personas(familiar_id, monto)`;

const TIPOS: Record<string, string> = { gasto: "Gasto", ingreso: "Ingreso", transferencia: "Transferencia", reembolso: "Reembolso", liquidacion: "Pago entre ustedes" };

export function filasCargos(movs: any[], cuentas: Pick<Cuenta, "id" | "dia_corte" | "cortes">[], familiares: Pick<Familiar, "id" | "nombre">[]): unknown[][] {
  const cuenta = new Map(cuentas.map((c) => [c.id, c]));
  const persona = new Map(familiares.map((f) => [f.id, f.nombre]));
  return [
    ["Fecha", "Fecha de compra", "Tarjeta o cuenta", "Tipo", "Concepto", "Comercio", "Categoría", "Subcategoría", "Monto", "Meses", "Primer corte", "De quién", "Cuenta destino", "Origen"],
    ...movs.map((m) => {
      const c = cuenta.get(m.cuenta_id);
      const partes = (m.partes ?? []).map((p: any) => `${persona.get(p.familiar_id) ?? "Persona"} ${Number(p.monto).toFixed(2)}`).join("; ");
      return [m.fecha, m.fecha_compra ?? "", m.cuenta?.nombre ?? "", m.tipo === "ingreso" && m.cuenta?.tipo === "credito" ? "Devolución" : TIPOS[m.tipo] ?? m.tipo,
        m.descripcion ?? "", m.comercio ?? "", m.categoria?.padre?.nombre ?? m.categoria?.nombre ?? "", m.categoria?.padre ? m.categoria.nombre : "",
        Number(m.monto).toFixed(2), m.meses_msi ?? "", c?.dia_corte ? mesDeCorte(m.fecha, c.dia_corte, c.cortes).slice(0, 7) : "",
        m.familiar?.nombre ?? partes, m.destino?.nombre ?? "", m.origen ?? ""];
    }),
  ];
}

// Pide todas las páginas: la base entrega 1,000 renglones como máximo por consulta
export async function todasLasPaginas<T>(pedir: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>, tam = 1000): Promise<T[]> {
  const todo: T[] = [];
  for (let i = 0; ; i += tam) {
    const { data, error } = await pedir(i, i + tam - 1);
    if (error) throw error; // un archivo incompleto sería peor que ninguno
    todo.push(...(data ?? []));
    if ((data ?? []).length < tam) return todo;
  }
}

export type Previa = { n: number; total: number; desde: string | null; hasta: string | null; cortes: number; meses: number; te_deben: number; sin_pagar: number };
