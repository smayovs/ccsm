import { describe, expect, it } from "vitest";
import { APARIENCIA_INICIAL, normalizar } from "./tema";

describe("normalizar", () => {
  it("la paleta inicial de antes (marino sin color propio) pasa a la de la marca", () => {
    expect(normalizar({ ...APARIENCIA_INICIAL, paleta: "marino" }).paleta).toBe("ccsm");
  });
  it("respeta un color propio y las demás paletas", () => {
    expect(normalizar({ ...APARIENCIA_INICIAL, paleta: "marino", acento: "#1E91FF" }).paleta).toBe("marino");
    expect(normalizar({ ...APARIENCIA_INICIAL, paleta: "azul" }).paleta).toBe("azul");
  });
});

describe("paletas de dos colores", () => {
  it("el texto se lee sobre sus dos colores, en oscuro y en claro", async () => {
    const { PALETAS, contraste, sobre } = await import("./tema");
    for (const p of PALETAS.filter((x) => x.segundo)) {
      for (const c of [p.acento, p.segundo!, p.claro?.acento, p.claro?.segundo]) if (c) expect(contraste(c, sobre(c)), `${p.id} ${c}`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(p.heroe!, "#EEF0F4"), p.id).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("la inicial es Lavanda y plata y no hay identificadores repetidos", async () => {
    const { PALETAS } = await import("./tema");
    expect(PALETAS.find((p) => p.id === APARIENCIA_INICIAL.paleta)?.nombre).toBe("Lavanda y plata");
    expect(new Set(PALETAS.map((p) => p.id)).size).toBe(PALETAS.length);
  });
});
