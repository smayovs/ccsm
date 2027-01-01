import { describe, expect, it } from "vitest";
import { coincideRegla, palabraDeComercio } from "./reglas";

describe("regla para un comercio", () => {
  it("quita el número de sucursal del final", () => {
    expect(palabraDeComercio("Oxxo  Reforma 1234")).toBe("OXXO REFORMA");
    expect(palabraDeComercio("STARBUCKS #0087")).toBe("STARBUCKS");
    expect(palabraDeComercio("7-ELEVEN")).toBe("7-ELEVEN");
    expect(palabraDeComercio("99 123")).toBe("99 123");
  });
  it("reconoce la palabra en el comercio o la descripción", () => {
    expect(coincideRegla({ comercio: "Oxxo Centro", descripcion: null }, "oxxo")).toBe(true);
    expect(coincideRegla({ comercio: null, descripcion: "Café en Oxxo" }, "OXXO")).toBe(true);
    expect(coincideRegla({ comercio: "OXXO" }, "OX")).toBe(false);
    expect(coincideRegla({ comercio: "OXXO" }, "")).toBe(false);
  });
});
