import { cobroEnMes, diasEntre } from "./util";

// Suscripciones de un mes, partidas por el corte: lo que falta por cobrarse y lo que ya se cobró.
// Misma regla que _suscripciones_esperadas en la base: un cargo es el de la suscripción si trae su palabra clave o se llama igual,
// y cae a 10 días o menos de su fecha. Si cambias una, cambia la otra.
export type Suscripcion = { id: string; servicio: string; monto: number | string; frecuencia_meses: number; fecha_referencia: string | null; palabra_clave?: string | null; activa: boolean; cuenta_id?: string | null };
export type CargoSus = { id: string; fecha: string; monto: number | string; comercio: string | null; descripcion: string | null };

export function esCargoDe(m: Pick<CargoSus, "comercio" | "descripcion">, s: Pick<Suscripcion, "servicio" | "palabra_clave">) {
  const clave = (s.palabra_clave ?? "").trim().toUpperCase();
  return (!!clave && `${m.comercio ?? ""} ${m.descripcion ?? ""}`.toUpperCase().includes(clave))
    || (m.descripcion ?? "").trim().toLowerCase() === s.servicio.trim().toLowerCase();
}

export function delMes<T extends Suscripcion>(lista: T[], cargos: CargoSus[], omitidas: string[], mes: string) {
  const pendientes: { s: T; fecha: string; monto: number }[] = [];
  const cobradas: { s: T; fecha: string; monto: number }[] = [];
  for (const s of lista) {
    const f = s.activa ? cobroEnMes(s.fecha_referencia, s.frecuencia_meses, mes) : null;
    if (!f || f < s.fecha_referencia! || omitidas.includes(s.id)) continue;
    const cargo = cargos.filter((m) => Math.abs(diasEntre(f, m.fecha)) <= 10 && esCargoDe(m, s))
      .sort((a, b) => Math.abs(diasEntre(f, a.fecha)) - Math.abs(diasEntre(f, b.fecha)))[0];
    if (cargo) cobradas.push({ s, fecha: cargo.fecha, monto: Number(cargo.monto) });
    else pendientes.push({ s, fecha: f, monto: Number(s.monto) });
  }
  const porFecha = (a: { fecha: string }, b: { fecha: string }) => a.fecha.localeCompare(b.fecha);
  return { pendientes: pendientes.sort(porFecha), cobradas: cobradas.sort(porFecha) };
}
