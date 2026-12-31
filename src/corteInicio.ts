import { diasEntre } from "./util";
import type { Corte } from "./cortes";

// Inicio partido por el corte: cada tarjeta está de un solo lado, "por pagar" o "al corriente".
type Resumen = { cortes?: (Corte & { total: number })[]; ultimo_corte?: string; proximo_corte?: string; fecha_pago?: string; fecha_pago_siguiente?: string };
const conMonto = (k: { total: number }) => Number(k.total) > 0.5;

// Por pagar: un renglón por corte sin pagar (también los de meses anteriores), del que vence antes al que vence después.
// Al corriente: las tarjetas sin nada pendiente, con su último corte pagado si lo hay; primero la que corta antes.
export function repartir<T extends { d: Resumen }>(tarjetas: T[]) {
  const porPagar = tarjetas.flatMap((t) => {
    const faltan = (t.d.cortes ?? []).filter((k) => conMonto(k) && !k.pagado).sort((a, b) => a.mes.localeCompare(b.mes));
    // Lo que llevas se dice una vez por tarjeta: en su corte más reciente
    return faltan.map((k, i) => ({ t, k, ultimo: i === faltan.length - 1 }));
  }).sort((a, b) => (a.k.fecha_pago ?? "9").localeCompare(b.k.fecha_pago ?? "9"));
  const alCorriente = tarjetas.filter((t) => !porPagar.some((x) => x.t === t))
    .map((t) => ({ t, pagado: [...(t.d.cortes ?? [])].sort((a, b) => a.mes.localeCompare(b.mes)).filter((k) => conMonto(k) && k.pagado).pop() }))
    .sort((a, b) => (a.t.d.proximo_corte ?? "9").localeCompare(b.t.d.proximo_corte ?? "9"));
  return { porPagar, alCorriente };
}

// La tarjeta con la que una compra de hoy se paga más tarde. Lo comprado el día del corte entra a ese corte.
export function masPlazo<T extends { d: Resumen }>(tarjetas: T[], hoy: string) {
  return tarjetas.flatMap((t) => {
    const fecha = t.d.ultimo_corte === hoy ? t.d.fecha_pago : t.d.fecha_pago_siguiente;
    return fecha ? [{ t, fecha, dias: diasEntre(hoy, fecha) }] : [];
  }).sort((a, b) => b.dias - a.dias)[0] ?? null;
}
