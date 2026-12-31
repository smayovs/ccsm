import { describe, expect, it } from "vitest";
import { comoCategorias, liberaciones, mesesConHistoria, porPersona, suma, type FilaCorte } from "./analisis";

const f = (x: Partial<FilaCorte>): FilaCorte => ({ cuenta_id: "a", mes: "2026-12-01", clase: "compra", familiar_id: null, monto: 100, categoria_id: "c", categoria: "Comida", icono: null, sub_id: null, sub: null, ...x });

describe("análisis por corte", () => {
  it("la historia empieza en el primer corte con compras, no en las mensualidades viejas", () => {
    const filas = [f({ mes: "2026-06-01", clase: "msi" }), f({ mes: "2026-10-01" }), f({ mes: "2026-12-01" }), f({ mes: "2027-01-01" })];
    expect(mesesConHistoria(filas, "2026-12-01")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(mesesConHistoria([filas[0]], "2026-12-01")).toEqual([]);
  });
  it("lo tuyo más lo de otros da el total del corte, con devoluciones y diferencia del banco", () => {
    const filas = [f({ monto: 500.1 }), f({ familiar_id: "ana", monto: 200.2 }), f({ familiar_id: "luis", monto: 300 }), f({ familiar_id: "ana", clase: "msi", monto: 150 }), f({ clase: "devolucion", monto: -50 }), f({ clase: "banco", monto: 10 })];
    const p = porPersona(filas);
    expect(p.personas).toEqual([{ id: "ana", monto: 350.2 }, { id: "luis", monto: 300 }]);
    expect(p.tuyo + p.otros).toBeCloseTo(suma(filas), 2);
  });
  it("devoluciones y diferencias con el banco no se mezclan con tus categorías", () => {
    expect(comoCategorias([f({ clase: "banco", categoria: null }), f({ clase: "devolucion", categoria: null }), f({ categoria: null }), f({})]).map((x) => x.categoria))
      .toEqual(["Sin detallar", "Devoluciones", "Sin categoría", "Comida"]);
  });
  it("agrupa las compras a meses por su último corte y omite las liquidadas", () => {
    const x = (ultimo_mes: string, mensualidad: number, estado = "Activa") => ({ ultimo_mes, mensualidad, estado });
    expect(liberaciones([x("2027-03-01", 100), x("2027-01-01", 50.5), x("2027-03-01", 20), x("2026-01-01", 9, "Liquidada")]).map((l) => [l.mes, l.monto, l.lista.length]))
      .toEqual([["2027-01-01", 50.5, 1], ["2027-03-01", 120, 2]]);
  });
});
