// Modo discreto: con los montos ocultos, toda cifra formateada se muestra como "$•••" (contexto.tsx lo activa)
let montosOcultos = false;
export const ocultarMontos = (si: boolean) => { montosOcultos = si; };
export const montosEstanOcultos = () => montosOcultos;
// Sin centavos (Apariencia): las cifras se redondean al peso; los formularios siguen aceptando centavos
let conCentavos = true;
export const mostrarCentavos = (si: boolean) => { conCentavos = si; };

export const fmt = (n: number | null | undefined, decimales = true) =>
  montosOcultos ? "$•••" : Number(n ?? 0).toLocaleString("es-MX", {
    style: "currency", currency: "MXN",
    minimumFractionDigits: decimales && conCentavos ? 2 : 0, maximumFractionDigits: decimales && conCentavos ? 2 : 0,
  });

// Cancún no cambia de horario: UTC-5 todo el año
export const hoyISO = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
export const mesISO = (d: string = hoyISO()) => d.slice(0, 7) + "-01";
export const sumarMes = (m: string, k: number) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + k, 1)).toISOString().slice(0, 10);
};
export const masDias = (f: string, k: number) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
// Día d del mes de "mes" (AAAA-MM-…), ajustado a su último día: el 31 en noviembre es el 30
export const conDia = (mes: string, d: number) => {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${mes.slice(0, 8)}${String(Math.min(d, ultimo)).padStart(2, "0")}`;
};
// Compras a meses de antes del periodo [desde, …) cuya mensualidad aún puede caer dentro (hasta 48 meses atrás).
// Movimientos pide todas las compras a meses una vez y elige aquí, en lugar de volver a pedirlas en cada mes.
export const msiAnteriores = <T extends { fecha: string }>(compras: T[], desde: string) => {
  const limite = sumarMes(mesISO(desde), -48);
  return compras.filter((x) => x.fecha < desde && x.fecha >= limite);
};
// Número de mensualidad (1, 2, …) que una compra a meses del día "fecha" factura en el estado de cuenta del mes "m",
// según el día de corte de su tarjeta: lo comprado después del corte entra al corte siguiente. 0 o menos: aún no empieza.
// Con cortes movidos, la compra se compara con la fecha real del corte de su mes.
export const mensualidadEn = (fecha: string, m: string, diaCorte: number, movidos?: CorteMovido[] | null) => {
  const [y, mo] = fecha.split("-").map(Number);
  const [my, mm] = m.split("-").map(Number);
  const desfase = fecha <= fechaCorte(diaCorte, fecha, movidos) ? 0 : 1;
  return (my - y) * 12 + (mm - mo) - desfase + 1;
};
// Cortes de una tarjeta que no cayeron en su día de siempre (cortes_movidos): la fecha real de ese mes
export type CorteMovido = { mes: string; fecha: string };
// Fecha del corte de una tarjeta en el mes de "mes": la movida si la hay, si no la de su día de corte
export const fechaCorte = (dia: number, mes: string, movidos?: CorteMovido[] | null) =>
  movidos?.find((x) => x.mes === mesISO(mes))?.fecha ?? conDia(mesISO(mes), dia);
// Monto de la mensualidad k, como la cobra el banco y la base (_msi_cobrado): todas redondeadas al centavo
// y la primera absorbe los centavos que sobran
export const montoMensualidad = (monto: number, meses: number, k: number) => {
  const r = Math.round((monto / meses) * 100) / 100;
  return k === 1 ? Math.round((monto - r * (meses - 1)) * 100) / 100 : r;
};
export const nombreMes = (m: string) =>
  new Date(m.slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: "UTC" });
export const mesCorto = (m: string) =>
  new Date(m.slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-MX", { month: "short", year: "2-digit", timeZone: "UTC" });
export const fechaLarga = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
export const fechaCorta = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
export const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);

export const TIPOS_MOV: Record<string, string> = {
  gasto: "Gasto", ingreso: "Ingreso", transferencia: "Transferencia", reembolso: "Reembolso", liquidacion: "Liquidación",
};

export function proximoCobro(fechaRef: string | null, frecuencia: number): string | null {
  if (!fechaRef) return null;
  const hoy = hoyISO();
  let [y, m, d] = fechaRef.split("-").map(Number);
  for (let i = 0; i < 600; i++) {
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const f = new Date(Date.UTC(y, m - 1, Math.min(d, ultimo))).toISOString().slice(0, 10);
    if (f >= hoy) return f;
    m += frecuencia; while (m > 12) { m -= 12; y += 1; }
  }
  return null;
}

// Entrega un archivo. En el teléfono "descargar" desde la app instalada no funciona bien: mejor la hoja de compartir.
// Devuelve false si se cerró la hoja sin guardarlo.
export async function entregar(archivo: File): Promise<boolean> {
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: archivo.name }); return true; }
    catch (e) { if ((e as Error).name === "AbortError") return false; }
  }
  const url = URL.createObjectURL(archivo);
  const a = document.createElement("a");
  a.href = url; a.download = archivo.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

// Supabase no lanza los errores, los devuelve: si alguna consulta falló, aquí se lanza para no seguir con datos a medias
export const exigir = (...rs: { error?: unknown }[]) => { const mal = rs.find((x) => x.error); if (mal) throw mal.error; };

export const errorTexto = (e: any) => {
  const m = String(e?.message ?? e ?? "Error");
  if (m.includes("duplicate key")) return "Ya existe uno con ese nombre.";
  if (m.includes("row-level security")) return "No tienes permiso para hacer eso.";
  if (m.includes("violates foreign key") && m.includes("movimientos")) return "Tiene movimientos registrados: desactívala en lugar de borrarla.";
  return m;
};

// Limpia lo que se escribe en un campo de dinero sin borrar el punto decimal.
// Acepta coma como decimal (teclados con región distinta) y quita separadores de miles al pegar "8,450.30".
export function limpiarMonto(v: string) {
  let s = v.replace(/[^\d.,]/g, "");
  if (s.includes(".")) s = s.replace(/,/g, "");
  else if (/,\d{0,2}$/.test(s) && (s.match(/,/g) ?? []).length === 1) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  const i = s.indexOf(".");
  if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, "").slice(0, 2);
  return s;
}

// Fecha en que cae un cargo recurrente dentro de un mes dado (YYYY-MM-01), o null si ese mes no toca
export function cobroEnMes(fechaRef: string | null, frecuencia: number, mes: string): string | null {
  if (!fechaRef || !(frecuencia > 0)) return null;
  const [ry, rm, rd] = fechaRef.split("-").map(Number);
  const [my, mm] = mes.split("-").map(Number);
  const dif = (my - ry) * 12 + (mm - rm);
  if (((dif % frecuencia) + frecuencia) % frecuencia !== 0) return null;
  const ultimo = new Date(Date.UTC(my, mm, 0)).getUTCDate();
  return `${mes.slice(0, 8)}${String(Math.min(rd, ultimo)).padStart(2, "0")}`;
}
