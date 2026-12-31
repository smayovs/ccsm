import { describe, expect, it } from "vitest";
import { masPlazo, repartir } from "./corteInicio";

const k = (mes: string, fecha_pago: string, total: number, pagado = false) => ({ mes, ini: mes, fin: mes, fecha_pago, contado: total, devoluciones: 0, mensualidades: 0, suscripciones: 0, calculado: total, total_banco: null, revisado: false, pagado, total });
const t = (id: string, d: object) => ({ id, d: d as any });

describe("inicio partido por el corte", () => {
  const a = t("a", { proximo_corte: "2027-01-20", cortes: [k("2026-11-01", "2026-12-09", 100), k("2026-12-01", "2027-01-09", 200)] });
  const b = t("b", { proximo_corte: "2027-01-12", cortes: [k("2026-12-01", "2027-01-02", 300)] });
  const c = t("c", { proximo_corte: "2027-01-28", cortes: [k("2026-11-01", "2026-12-18", 40, true), k("2026-12-01", "2027-01-18", 50, true)] });
  const e = t("e", { proximo_corte: "2027-01-05", cortes: [k("2026-12-01", "2026-12-26", 0)] });
  it("cada tarjeta queda de un solo lado", () => {
    const r = repartir([a, b, c, e]);
    expect(r.porPagar.map((x) => [x.t.id, x.k.total, x.ultimo])).toEqual([["a", 100, false], ["b", 300, true], ["a", 200, true]]);
    expect(r.alCorriente.map((x) => [x.t.id, x.pagado?.total])).toEqual([["e", undefined], ["c", 50]]);
  });
  it("con un corte viejo sin pagar no cuenta como al corriente aunque el último esté pagado", () => {
    const r = repartir([t("x", { cortes: [k("2026-11-01", "2026-12-09", 10), k("2026-12-01", "2027-01-09", 20, true)] })]);
    expect(r.porPagar).toHaveLength(1);
    expect(r.alCorriente).toHaveLength(0);
  });
  it("elige la tarjeta que da más días para pagar una compra de hoy", () => {
    const p = [t("a", { ultimo_corte: "2026-12-28", fecha_pago: "2027-01-18", fecha_pago_siguiente: "2027-02-17" }), t("b", { ultimo_corte: "2026-12-05", fecha_pago_siguiente: "2027-01-25" })];
    expect(masPlazo(p, "2026-12-31")).toMatchObject({ t: { id: "a" }, fecha: "2027-02-17", dias: 48 });
    // El día del corte, la compra entra al corte que cierra hoy
    expect(masPlazo(p, "2026-12-28")).toMatchObject({ t: { id: "b" }, fecha: "2027-01-25" });
    expect(masPlazo([t("z", {})], "2026-12-31")).toBeNull();
  });
});
