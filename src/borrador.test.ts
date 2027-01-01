import { describe, expect, it } from "vitest";
import { guardarBorrador, leerBorrador, quitarBorrador, tarjetaDeRuta, tarjetaPropuesta, type Borrador } from "./borrador";

function almacen() {
  const d = new Map<string, string>();
  return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => { d.set(k, v); }, removeItem: (k: string) => { d.delete(k); },
    key: (i: number) => [...d.keys()][i] ?? null, get length() { return d.size; } };
}
const b: Borrador = { tipo: "gasto", monto: "1250.5", fecha: "2027-01-01", cuenta: "b", categoria: null, descripcion: "", familiar: "", meses: "3", seleccion: [],
  modoDiv: "iguales", conmigo: true, montosDiv: {}, cobroCompleto: "mes", aplazado: false, fechaCobro: "", esSuscripcion: false, frecuencia: 1, nPago: "" };

describe("borrador de un movimiento nuevo", () => {
  it("se conserva un día y solo para quien lo escribió", () => {
    const a = almacen();
    guardarBorrador("u1", b, 0, a);
    expect(leerBorrador("u1", 1000, a)).toEqual(b);
    expect(leerBorrador("u2", 1000, a)).toBeNull();
    expect(leerBorrador("u1", 25 * 3600_000, a)).toBeNull();
  });
  it("se quita al guardar el movimiento o al vaciar lo escrito", () => {
    const a = almacen();
    guardarBorrador("u1", b, 0, a); quitarBorrador("u1", a);
    expect(leerBorrador("u1", 1, a)).toBeNull();
    guardarBorrador("u1", b, 0, a); guardarBorrador("u1", { ...b, monto: "" }, 1, a);
    expect(leerBorrador("u1", 2, a)).toBeNull();
  });
});

describe("tarjeta que se propone", () => {
  const activas = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("la que estás viendo, luego la última usada, luego la primera", () => {
    expect(tarjetaPropuesta(activas, "b", "c")).toBe("b");
    expect(tarjetaPropuesta(activas, null, "c")).toBe("c");
    expect(tarjetaPropuesta(activas, "cancelada", null)).toBe("a");
    expect(tarjetaPropuesta([], "a")).toBe("");
  });
  it("sale del detalle de la tarjeta o de su corte", () => {
    expect(tarjetaDeRuta("/cuenta/b")).toBe("b");
    expect(tarjetaDeRuta("/cuenta/b/varios")).toBe("b");
    expect(tarjetaDeRuta("/revisar/c")).toBe("c");
    expect(tarjetaDeRuta("/revisar")).toBeNull();
    expect(tarjetaDeRuta("/cobros")).toBeNull();
  });
});
