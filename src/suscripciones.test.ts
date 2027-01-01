import { describe, expect, it } from "vitest";
import { delMes, type CargoSus, type Suscripcion } from "./suscripciones";

const s = (id: string, x: Partial<Suscripcion> = {}): Suscripcion => ({ id, servicio: id, monto: 100, frecuencia_meses: 1, fecha_referencia: "2026-01-15", palabra_clave: null, activa: true, ...x });
const c = (fecha: string, x: Partial<CargoSus> = {}): CargoSus => ({ id: fecha, fecha, monto: 120, comercio: null, descripcion: null, ...x });
const ids = (l: { s: Suscripcion }[]) => l.map((x) => x.s.id);

describe("suscripciones del mes", () => {
  it("se cobró si hay un cargo con su palabra clave o su nombre, con el monto real", () => {
    const r = delMes([s("tele", { palabra_clave: "netflix" }), s("Gimnasio"), s("nube")], [c("2026-12-17", { comercio: "NETFLIX.COM" }), c("2026-12-14", { descripcion: " gimnasio " })], [], "2026-12-01");
    expect(ids(r.cobradas)).toEqual(["Gimnasio", "tele"]);
    expect(r.cobradas[1]).toMatchObject({ fecha: "2026-12-17", monto: 120 });
    expect(r.pendientes).toMatchObject([{ fecha: "2026-12-15", monto: 100 }]);
  });
  it("un cargo a más de 10 días no cuenta: es de otro mes", () => {
    expect(ids(delMes([s("a")], [c("2026-12-04", { descripcion: "a" })], [], "2026-12-01").pendientes)).toEqual(["a"]);
    expect(ids(delMes([s("a")], [c("2026-12-05", { descripcion: "a" })], [], "2026-12-01").cobradas)).toEqual(["a"]);
  });
  it("omite las pausadas, las que no tocan este mes, las marcadas como «no cuenta» y las que aún no empiezan", () => {
    const l = [s("pausada", { activa: false }), s("anual", { frecuencia_meses: 12 }), s("omitida"), s("futura", { fecha_referencia: "2027-01-15" }), s("sinfecha", { fecha_referencia: null }), s("sí")];
    expect(ids(delMes(l, [], ["omitida"], "2026-12-01").pendientes)).toEqual(["sí"]);
  });
  it("el día 31 se ajusta al último del mes", () => {
    expect(delMes([s("a", { fecha_referencia: "2026-01-31" })], [], [], "2026-11-01").pendientes[0].fecha).toBe("2026-11-30");
  });
});
