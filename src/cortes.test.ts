import { describe, expect, it, vi } from "vitest";
vi.mock("./supabase", () => ({ sb: {} }));
import { compararConPdf, cuadra, totalCorte, type LineaCorte } from "./cortes";

const l = (id: string, fecha: string, monto: number, extra: Partial<LineaCorte> = {}): LineaCorte => ({ id, fecha, monto, entra: false, texto: id, ...extra });
const p = (fecha: string, descripcion: string, monto: number, abono = false) => ({ fecha, descripcion, monto, abono });

describe("compararConPdf", () => {
  it("empareja por importe y fecha cercana, y lista lo que falta", () => {
    const r = compararConPdf({ movimientos: [p("2026-12-02", "OXXO", 80), p("2026-12-03", "AMAZON", 500)], msi: [] }, [l("oxxo", "2026-12-01", 80)]);
    expect(r.coinciden).toEqual(["oxxo"]);
    expect(r.faltan.map((x) => x.descripcion)).toEqual(["AMAZON"]);
  });
  it("dos cargos iguales usan dos líneas; el tercero falta", () => {
    const r = compararConPdf({ movimientos: [p("2026-12-01", "CAFE", 50), p("2026-12-01", "CAFE", 50), p("2026-12-01", "CAFE", 50)], msi: [] },
      [l("a", "2026-12-01", 50), l("b", "2026-12-01", 50)]);
    expect(r.coinciden.sort()).toEqual(["a", "b"]);
    expect(r.faltan).toHaveLength(1);
  });
  it("con el mismo importe prefiere el comercio parecido", () => {
    const r = compararConPdf({ movimientos: [p("2026-12-01", "STARBUCKS CANCUN", 90)], msi: [] },
      [l("a", "2026-12-01", 90, { texto: "Uber" }), l("b", "2026-12-03", 90, { texto: "Starbucks" })]);
    expect(r.coinciden).toEqual(["b"]);
  });
  it("el pago de la tarjeta no cuenta como faltante, una devolución sí", () => {
    const r = compararConPdf({ movimientos: [p("2026-12-01", "SU PAGO GRACIAS", 9000, true), p("2026-12-01", "DEVOLUCION AMAZON", 300, true)], msi: [] }, []);
    expect(r.faltan.map((x) => x.descripcion)).toEqual(["DEVOLUCION AMAZON"]);
  });
  it("una devolución no se empareja con un cargo del mismo importe", () => {
    expect(compararConPdf({ movimientos: [p("2026-12-01", "DEVOLUCION", 300, true)], msi: [] }, [l("a", "2026-12-01", 300)]).coinciden).toEqual([]);
  });
  it("meses: palomea si el número de pago coincide y avisa si no", () => {
    const lineas = [l("botas", "2026-10-01", 453.14, { meses: 9, k: 2 }), l("tele", "2026-10-01", 1000, { meses: 12, k: 3 })];
    const r = compararConPdf({ movimientos: [], msi: [{ descripcion: "BOTAS", n: 2, m: 9, mensualidad: 453.14 }, { descripcion: "TELE", n: 4, m: 12, mensualidad: 1000 }] }, lineas);
    expect(r.coinciden).toEqual(["botas"]);
    expect(r.otroPago).toEqual([{ id: "tele", texto: "tele", n: 4 }]);
  });
});

describe("compras a meses que no están en la app", () => {
  const msi = [{ descripcion: "RACK", n: 2, m: 3, mensualidad: 100 }, { descripcion: "LIBRETA", n: 2, m: 3, mensualidad: 200 }];
  it("salen como faltantes", () => {
    expect(compararConPdf({ movimientos: [], msi }, []).faltanMeses.map((x) => x.descripcion)).toEqual(["RACK", "LIBRETA"]);
  });
  it("dos del banco registradas como una sola coinciden", () => {
    const r = compararConPdf({ movimientos: [], msi }, [l("junta", "2026-10-23", 300, { meses: 3, k: 2 })]);
    expect([r.coinciden, r.faltanMeses]).toEqual([["junta"], []]);
  });
});
it("pagos con otros nombres no cuentan como faltantes; una devolución de Mercado Pago sí", () => {
  const r = compararConPdf({ movimientos: [p("2026-12-01", "PAGOS INTERBANCARIOS", 9, true), p("2026-12-01", "Depósito desde cuenta propia", 9, true), p("2026-12-01", "MERCADO PAGO", 9, true)], msi: [] }, []);
  expect(r.faltan.map((x) => x.descripcion)).toEqual(["MERCADO PAGO"]);
});

describe("suscripciones esperadas", () => {
  it("se reconocen aunque cambie el precio y no salen como faltantes", () => {
    const r = compararConPdf({ movimientos: [p("2026-11-24", "NETFLIX COM", 329)], msi: [] }, [l("s", "2026-11-23", 299, { texto: "Netflix", esperada: true })]);
    expect(r).toEqual({ coinciden: [], faltan: [], faltanMeses: [], enPdf: [{ id: "s", monto: 329, fecha: "2026-11-24" }], otroPago: [] });
  });
});

describe("total del corte", () => {
  it("manda el total del banco si se escribió, aunque sea cero", () => {
    expect(totalCorte({ calculado: 100, total_banco: null })).toBe(100);
    expect(totalCorte({ calculado: 100, total_banco: 0 })).toBe(0);
  });
  it("centavos de redondeo cuadran", () => { expect(cuadra(0.05)).toBe(true); expect(cuadra(-1.2)).toBe(false); });
});
