import { describe, expect, it } from "vitest";
import { aCsv, filasCargos, todasLasPaginas } from "./historial";

describe("aCsv", () => {
  it("protege comas, comillas, saltos de línea y acentos", () => {
    expect(aCsv([["Café, \"Uno\"", "a\nb", 12.5, null]])).toBe("\ufeff\"Café, \"\"Uno\"\"\",\"a\nb\",12.5,\r\n");
  });
  it("un comercio no puede volverse fórmula", () => {
    expect(aCsv([["=HYPERLINK(1)", "+52", "-X", "@a"]])).toBe("\ufeff'=HYPERLINK(1),'+52,'-X,'@a\r\n");
  });
});

describe("filasCargos", () => {
  const cuentas = [{ id: "t", dia_corte: 10, cortes: [] }];
  const f = (m: object) => filasCargos([{ fecha: "2026-11-11", tipo: "gasto", monto: "100", cuenta_id: "t", cuenta: { nombre: "Azul", tipo: "credito" }, ...m }], cuentas, [{ id: "a", nombre: "Ana" }])[1];
  it("lo comprado después del corte va en el mes siguiente", () => { expect(f({})[10]).toBe("2026-12"); });
  it("un ingreso en tarjeta es una devolución", () => { expect(f({ tipo: "ingreso" })[3]).toBe("Devolución"); });
  it("categoría, subcategoría y partes de cada persona", () => {
    const x = f({ categoria: { nombre: "Súper", padre: { nombre: "Comida" } }, partes: [{ familiar_id: "a", monto: 40 }] });
    expect([x[6], x[7], x[8], x[11]]).toEqual(["Comida", "Súper", "100.00", "Ana 40.00"]);
  });
  it("todas las filas tienen las mismas columnas", () => { expect(f({})).toHaveLength(filasCargos([], [], [])[0].length); });
});

describe("todasLasPaginas", () => {
  const datos = Array.from({ length: 25 }, (_, i) => i);
  it("trae más de una página", async () => {
    expect(await todasLasPaginas(async (a, b) => ({ data: datos.slice(a, b + 1), error: null }), 10)).toEqual(datos);
  });
  it("si una página falla no entrega un archivo incompleto", async () => {
    await expect(todasLasPaginas(async (a) => (a ? { data: null, error: new Error("red") } : { data: datos.slice(0, 10), error: null }), 10)).rejects.toThrow("red");
  });
});
