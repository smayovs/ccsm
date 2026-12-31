import { describe, expect, it } from "vitest";
import { borrarLineas, corregirReconocido, enRenglones, traducir } from "./pdfTexto";

const t = (x: number, y: number, ancho: number, s: string) => ({ x, y, ancho, t: s });

describe("enRenglones", () => {
  it("junta lo que está casi a la misma altura y separa los renglones", () => {
    expect(enRenglones([t(484, 507.6, 36, "$411.20"), t(33, 507.6, 45, "21-nov"), t(150, 508.9, 82, "AGUA"), t(33, 496.1, 45, "26-nov")])).toEqual(["21-nov AGUA $411.20", "26-nov"]);
  });
  it("no parte las palabras en los acentos", () => {
    expect(enRenglones([t(10, 50, 30, "Fecha l"), t(40, 50, 3, "í"), t(43, 50, 40, "mite")])).toEqual(["Fecha límite"]);
  });
});

describe("traducir (EBCDIC)", () => {
  const rota = (n: number) => "\ufffd".repeat(n);
  it("cambia cada letra rota por la de su código, en orden", () => {
    expect(traducir([t(0, 0, 1, rota(4)), t(9, 0, 1, rota(5))], [0xd7, 0xc1, 0xc7, 0xd6, 0xf1, 0x4b, 0xf5, 0x40, 0xf0])!.map((x) => x.t)).toEqual(["PAGO", "1.5 0"]);
  });
  it("si no cuadran las cuentas, no adivina", () => { expect(traducir([t(0, 0, 1, rota(2))], [0xd7])).toBeNull(); });
});

it("borrarLineas quita los trazos largos y deja las letras", () => {
  const w = 10, g = new Uint8Array(w * w).fill(255);
  for (let i = 0; i < w; i++) g[i * w + 2] = 0;       // línea de la tabla
  for (let i = 3; i < 6; i++) g[i * w + 6] = 0;       // letra
  borrarLineas(g, w, w, 8);
  expect([g[2], g[5 * w + 2], g[4 * w + 6]]).toEqual([255, 255, 0]);
});

it("corregirReconocido arregla confusiones conocidas", () => {
  expect(corregirReconocido("07-Dic-2026 X + $512 08\n1/-Nov-2026 A\n14-Ju-2026 B\n — C")).toBe("07-Dic-2026 X + $512.08\n17-Nov-2026 A\n14-Jul-2026 B\nC");
});
