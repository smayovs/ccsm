import { beforeEach, describe, expect, it, vi } from "vitest";

const fallan = new Set<string>();
vi.mock("./supabase", () => ({ sb: { rpc: (f: string) => Promise.resolve(fallan.has(f) ? { data: null, error: { message: "Failed to fetch" } }
  : { data: f === "msi_detalle" ? [{ movimiento_id: "m1", monto: "900", meses: 9, mensualidad: "100", por_facturar: "600", parte_otros: "300", estado: "Activa" }] : [{ movimiento_id: "m1", persona: "Ana", clave: "a", parte: "300", cobro_completo: false }], error: null }) } }));
const { cargarMsi } = await import("./msi");
beforeEach(() => fallan.clear());

describe("cargarMsi", () => {
  it("con todo bien trae las compras con la parte de otros", async () => {
    expect(await cargarMsi()).toMatchObject([{ movimiento_id: "m1", por_facturar: 600, partes: [{ persona: "Ana", parte: 300 }] }]);
  });
  it.each(["msi_detalle", "msi_partes"])("si falla %s avisa, en vez de decir que no tienes compras a meses", async (f) => {
    fallan.add(f);
    await expect(cargarMsi()).rejects.toMatchObject({ message: "Failed to fetch" });
  });
});
