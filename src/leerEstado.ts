// Lee el estado de cuenta en PDF de una tarjeta, en tu dispositivo (el archivo no sale de él). El texto lo saca pdfTexto.ts.
// Los estados de cuenta de tarjetas en México usan las mismas etiquetas y tablas (Banxico/CONDUSEF); lo propio de cada banco está
// en "banco" y en leerLiverpool, que tiene otro formato. Probado con estados reales de Banamex (Clásica, Costco y Joy), BBVA, HSBC,
// Santander Like U, Openbank, Plata y Liverpool. "control" compara lo leído con los totales que imprime el banco: si no suman, falta algo.

export type MovLeido = { fecha: string; descripcion: string; monto: number; abono: boolean };
// fecha y monto son los de la compra completa, si el banco los imprime
export type MsiLeida = { descripcion: string; n: number; m: number; mensualidad: number | null; fecha?: string; monto?: number };
export type Control = { leido: number; banco: number };
export type EstadoLeido = {
  fechaCorte: string | null; fechaLimite: string | null;
  pagoNoIntereses: number | null; pagoMinimo: number | null; saldoCorte: number | null;
  movimientos: MovLeido[]; msi: MsiLeida[];
  control?: { cargos?: Control; meses?: Control };   // solo lo que no suma
  avisos?: string[];                                 // compras que el banco cobra después o canceló
  financiado?: { plan: string; quita: number };      // Liverpool: lo que el "pago para no generar intereses" pide de más para liquidar un plan con intereses
};

const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const NOMBRES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);
const anio = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
// Quita acentos para comparar etiquetas sin importar cómo las escribió el banco
const plano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Fechas: 07/11/2026, 07-11-26, 07-nov-2026, 07 NOV 2026, 7 de noviembre de 2026
const FECHA = new RegExp(`(\\d{1,2})\\s*(?:[/-]|\\s)\\s*(\\d{1,2}|[a-z]{3,4})\\.?\\s*(?:[/-]|\\s)\\s*(\\d{4}|\\d{2})\\b|(\\d{1,2})\\s+de\\s+(${NOMBRES})\\s+(?:de|del)\\s+(\\d{4})`, "i");
export function leerFecha(t: string): string | null {
  // Si lo primero que parece fecha no lo es (la nota "1" pegada a 23-12-2026), se intenta con lo que sigue
  for (let r = plano(t), x = r.match(FECHA); x; r = r.slice(x.index! + 1), x = r.match(FECHA)) {
    const m = x[4] ? MESES[x[5].slice(0, 3)] : /^\d+$/.test(x[2]) ? Number(x[2]) : MESES[x[2].slice(0, 3)];
    const f = m ? iso(x[4] ? Number(x[6]) : anio(x[3]), m, Number(x[4] ?? x[1])) : null;
    if (f) return f;
  }
  return null;
}

const IMPORTE = /-?\$?\s*-?\d{1,3}(?:,\d{3})*(?:\.\d{2})|-?\$?\s*-?\d+\.\d{2}/;
export const leerImporte = (t: string): number | null => {
  const x = t.match(IMPORTE);
  return x ? Math.abs(Number(x[0].replace(/[$,\s]/g, ""))) : null;
};

// El primer valor (fecha o importe) que aparece después de una etiqueta, aunque esté en el renglón siguiente
function despues<T>(texto: string, etiquetas: RegExp, leer: (t: string) => T | null): T | null {
  const p = plano(texto);
  for (const x of p.matchAll(new RegExp(etiquetas.source, "gi"))) {
    const v = leer(texto.slice(x.index! + x[0].length, x.index! + x[0].length + 120));
    if (v !== null) return v;
  }
  return null;
}

// Sin las tasas de interés (70.90%)
const importesDe = (t: string) => [...t.matchAll(new RegExp(`(?:${IMPORTE.source})(?!\\d*\\s*%)`, "g"))].map((x) => ({ v: Math.abs(Number(x[0].replace(/[$,\s]/g, ""))), i: x.index!, fin: x.index! + x[0].length }));
const dos = (x: number) => Math.round(x * 100) / 100;
const sumar = (xs: number[]) => dos(xs.reduce((a, b) => a + b, 0));
const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

// Fecha al inicio de un renglón: 07-nov-26, 07/11/2026, 07 nov 2026 o 07-nov. El año va pegado con / o -, o con espacio solo si es de
// 4 dígitos, para no confundirlo con una segunda fecha.
const FECHA_INICIO = /^(\d{1,2})(?:\s*[/-]\s*|\s+|(?=[a-z]))(\d{1,2}|[a-z]{3})\b(?:\s*[/-]\s*(\d{4}|\d{2})\b|\s+(\d{4})\b)?/;
// RFC del comercio, que no ayuda a reconocer la compra
const RFC = /\b[A-Z&]{3,4}\s?\d{6}\s?[A-Z0-9]{2,3}(?:MX)?\b/g;

function limpiarNombre(t: string, banco: string): string {
  let d = t.replace(/;?\s*tarjeta digital.*$/i, "").replace(/[—|«»]+/g, " ").trim();
  if (banco === "openbank") d = d.replace(/^(?:(devoluci[oó]n) de )?compra(?: en l[ií]nea| telef[oó]nica)? en /i, (_, x) => (x ? "Devolución " : "")).split(",")[0];
  const sinRfc = d.replace(/\s+\d{2}M\s+S\S*T\s*$/, "").replace(RFC, " ").replace(/\s+/g, " ").trim();
  return (sinRfc || d).replace(/\s+/g, " ").replace(/[\s$:|+\-−–]+$/, "").trim();
}

function queBanco(p: string): string {
  if (/openbank/.test(p)) return "openbank"; // va antes: también menciona a Santander
  if (/banco\s?plata/.test(p)) return "plata";
  if (/liverpool/.test(p) && /resumen de planes/.test(p)) return "liverpool";
  return /hsbc/.test(p) ? "hsbc" : "";
}

export function leerEstado(original: string): EstadoLeido {
  const texto = original.normalize("NFC"); // Openbank trae los acentos como caracteres aparte
  const banco = queBanco(plano(texto));
  const fechaCorte = despues(texto, /fecha\s+(?:de\s+)?corte|fecha\s+del\s+corte/, leerFecha)
    ?? despues(texto, /periodo[^\n]{0,40}?\bal\b/, leerFecha);
  const fechaLimite = despues(texto, /fecha\s+limite\s+(?:de\s+|para\s+(?:realizar\s+)?(?:el\s+|su\s+)?)?pago|pagar\s+antes\s+del/, leerFecha);
  // La etiqueta puede partirse en dos renglones, con algo de la otra columna en medio
  const pagoNoIntereses = despues(texto, /pago\s+para\s+no\s+generar[\s\S]{0,60}?intereses/, leerImporte);
  const pagoMinimo = despues(texto, /pago\s+minimo(?!\s*(?:mas|\+))/, leerImporte);
  const saldoCorte = despues(texto, /saldo\s+deudor\s+total|saldo\s+(?:total\s+)?al\s+corte|saldo\s+total\s+a\s+pagar|saldo\s+actual/, leerImporte);
  const resumen = { fechaCorte, fechaLimite, pagoNoIntereses, pagoMinimo, saldoCorte };
  const y = Number((fechaCorte ?? "").slice(0, 4)) || new Date().getFullYear();
  const mesCorte = Number((fechaCorte ?? "").slice(5, 7)) || 12;
  // Una fecha sin año es del año del corte, o del anterior si su mes es posterior
  const fechaDe = (f: RegExpMatchArray) => {
    const mes = /^\d+$/.test(f[2]) ? Number(f[2]) : MESES[f[2]];
    return mes ? iso(f[3] || f[4] ? anio(f[3] || f[4]) : mes > mesCorte ? y - 1 : y, mes, Number(f[1])) : null;
  };
  const renglones = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (banco === "liverpool") return { ...resumen, ...leerLiverpool(renglones, fechaDe) };

  const cargos: MovLeido[] = [];
  const msi: MsiLeida[] = [];
  const avisos: string[] = [];
  let anterior = "";
  for (const linea of renglones) {
    const l = plano(linea);
    // Lo que sigue es texto legal o cargos en aclaración, que ya vienen arriba
    if (cargos.length + msi.length && /^(?:atencion de quejas|cargos no reconocidos)/.test(l)) break;
    const importes = importesDe(linea);
    const f = l.match(FECHA_INICIO);
    const fecha = f && fechaDe(f);
    const previa = anterior;
    anterior = f ? "" : linea;
    if (!importes.length) continue;
    const ultimo = importes[importes.length - 1];
    if (!f || !fecha) {
      // Compras a meses sin fecha: "… 3 de 12 …" o "… 03/12 …" con importes en el mismo renglón
      const nm = l.match(/\b(\d{1,2})\s*(?:de|\/)\s*(\d{1,2})\b(?!\s*[/-]\s*\d)/);
      if (nm && Number(nm[2]) >= 2 && Number(nm[2]) <= 48 && Number(nm[1]) <= Number(nm[2]) && !/^\d{1,2}[/-]/.test(l)) {
        const m = Number(nm[2]), vs = importes.map((x) => x.v), original = Math.max(...vs);
        const mensualidad = vs.find((v) => Math.abs(v * m - original) <= m) ?? (vs.length > 1 ? Math.min(...vs) : null);
        const descripcion = linea.slice(0, linea.search(/\d/)).replace(/[$:|]+$/, "").trim();
        if (descripcion) msi.push({ descripcion, n: Number(nm[1]), m, mensualidad });
      }
      continue;
    }
    // HSBC parte en dos renglones los nombres largos: la primera mitad queda en el renglón de arriba
    const partido = banco === "hsbc" && /^[A-Z][A-Z0-9 .*'&-]+$/.test(previa) && !/INTERESES|MESES|HSBC|CARGOS|MONTO/.test(previa) ? previa + " " : "";

    // Tabla de compras a meses: fecha, compra, monto original, saldo, (intereses, IVA,) pago requerido y número de pago
    const nm = l.slice(ultimo.fin).match(/^\D{0,3}(\d{1,3})(?:\s*de\s*(\d{1,2}))?\b/);
    if (importes.length >= 3 && nm && (nm[2] || banco === "openbank")) {
      const mensualidad = ultimo.v;
      const impreso = importes[0].v;
      const descripcion = limpiarNombre(partido + linea.slice(f[0].length, importes[0].i), banco);
      if (!mensualidad) { if (!(nm[1] === nm[2])) avisos.push(`${descripcion} por ${pesos(impreso)}: el banco aún no la cobra en este corte.`); continue; }
      const m = nm[2] ? Number(nm[2]) : Math.round(impreso / mensualidad); // Openbank no dice de cuántos
      // Plata imprime los pagos ya hechos (0 de 6 en el primero); los demás, el que cobra este corte
      const n = Number(nm[1]) + (banco === "plata" ? 1 : 0);
      if (m < 2 || m > 60 || n < 1 || n > m) continue;
      msi.push({ descripcion, n, m, mensualidad, fecha, monto: Math.abs(impreso - mensualidad * m) <= m ? impreso : dos(mensualidad * m) });
      continue;
    }

    // Movimientos: fecha (a veces también la de cargo), texto e importe. En "+ 610.40 MXN 1.00 + $610.40" cuenta el último.
    const resto = linea.slice(f[0].length).replace(/^\s*\d{1,2}\s*[/-]?\s*(?:\d{1,2}|[a-z]{3})\b(?:\s*[/-]\s*\d{2,5}\b|\s+\d{4}\b)?/i, "");
    const primero = importesDe(resto)[0];
    if (!primero) continue;
    const previo = resto.slice(0, primero.i);
    const signo = linea.slice(0, ultimo.fin).match(/([+\-−–])\s*\$?\s*-?[\d,]+\.\d{2}$/)?.[1];
    // Openbank pone los signos al revés: + lo que abonas y − lo que compras
    const abono = signo ? (signo === "+") === (banco === "openbank")
      : /(^|\s)(abonos?|pagos?|devolucion|bonificacion)\b|\bcr\b/.test(plano(resto).replace(/mercado\s*pago/g, ""));
    const descripcion = limpiarNombre(partido + previo, banco);
    if (descripcion) cargos.push({ fecha, descripcion, monto: ultimo.v, abono });
  }

  const movimientos = sinMeses(cargos, msi, fechaCorte);
  const cargosBanco = despues(texto, /cargos\s+regulares\s*\(no a meses\)/, leerImporte);
  const mesesBanco = despues(texto, /a\s+meses\s*\(capital/, leerImporte);
  const otros = sumar([/monto\s+de\s+intereses(?!\s+pagados)/, /monto\s+de\s+comisiones(?!\s+totales)/, /iva\s+de\s+intereses\s+y\s+comisiones/].map((x) => despues(texto, x, leerImporte) ?? 0));
  const leidos = sumar(movimientos.filter((x) => !x.abono).map((x) => x.monto)), leidosMeses = sumar(msi.map((x) => x.mensualidad ?? 0));
  const control = {
    ...(cargosBanco !== null && Math.abs(leidos - cargosBanco) > 0.05 && Math.abs(leidos - cargosBanco - otros) > 0.05 && { cargos: { leido: leidos, banco: cargosBanco } }),
    ...(mesesBanco !== null && Math.abs(leidosMeses - mesesBanco) > 0.05 && { meses: { leido: leidosMeses, banco: mesesBanco } }),
  };
  return { ...resumen, movimientos, msi, ...(Object.keys(control).length && { control }), ...(avisos.length && { avisos }) };
}

const pesos = (x: number) => "$" + x.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Varios bancos repiten entre los cargos la mensualidad de cada compra a meses, o la compra completa el mes en que se hizo.
// Ya están en "msi", así que aquí se quitan, una por compra; si solo venía entre los cargos ("004 de 024"), pasa a "msi".
function sinMeses(cargos: MovLeido[], msi: MsiLeida[], corte: string | null): MovLeido[] {
  const cobradas = new Set<MsiLeida>(), completas = new Set<MsiLeida>();
  return cargos.filter((c) => {
    if (c.abono) return true;
    const igual = (x: number | null | undefined) => x != null && Math.abs(x - c.monto) < 0.01;
    const nm = c.descripcion.match(/\b(\d{1,3})\s+de\s+(\d{1,3})\b/i);
    const n = Number(nm?.[1]), m = Number(nm?.[2]);
    const mensual = msi.find((x) => !cobradas.has(x) && igual(x.mensualidad) && (nm ? x.m === m : !!corte && dias(c.fecha, corte) <= 1));
    if (mensual) { cobradas.add(mensual); return false; }
    if (nm && n >= 1 && n <= m && m >= 2) {
      const nueva = { descripcion: c.descripcion.replace(nm[0], "").replace(/\s+/g, " ").trim(), n, m, mensualidad: c.monto };
      msi.push(nueva); cobradas.add(nueva);
      return false;
    }
    const completa = msi.find((x) => !completas.has(x) && igual(x.monto) && !!x.fecha && dias(c.fecha, x.fecha) <= 3);
    if (completa) { completas.add(completa); return false; }
    return true;
  });
}

// Liverpool: movimientos con su plan de financiamiento y, aparte, un resumen por plan (sin el nombre de la compra).
function leerLiverpool(renglones: string[], fechaDe: (f: RegExpMatchArray) => string | null): Pick<EstadoLeido, "movimientos" | "msi" | "avisos" | "financiado"> {
  const movimientos: MovLeido[] = [], msi: MsiLeida[] = [], avisos: string[] = [];
  let parte: "" | "movimientos" | "con" | "sin" = "";
  let financiado: EstadoLeido["financiado"];
  for (const renglon of renglones) {
    // La fecha, el segmento y el concepto suelen venir pegados: 15-NOV044NAVIDAD
    const linea = renglon.replace(/^(\d{1,2}-[A-Z]{3})(?=\d)/, "$1 ").replace(/^(\d{1,2}-[A-Z]{3} \d{3})(?=[A-Z\d])/, "$1 ");
    const l = plano(linea);
    if (/^detalle de movimientos/.test(l)) parte = "movimientos";
    else if (/mensualidades con intereses/.test(l)) parte = "con";
    else if (/mensualidades sin intereses/.test(l)) parte = "sin";
    const f = l.match(FECHA_INICIO), fecha = f && fechaDe(f), importes = importesDe(linea);
    if (!parte || !f || !fecha || !importes.length) continue;
    const medio = linea.slice(f[0].length, importes[0].i).trim();
    const plazo = medio.match(/(\d{2})\s*MENS\b.*$/);
    if (parte === "movimientos") {
      const abono = /-\s*[\d,]+\.\d{2}$/.test(linea);
      const concepto = medio.replace(/^\d{3}\s+/, "");
      const nombre = concepto.replace(/\s*(?:\d{2}\s*MENS\b|PRESUPUESTO).*$/, "").replace(/\s+\d{8,}$/, "").replace(/[\s*-]+$/, "").trim() || concepto;
      const monto = importes[0].v;
      if (/^iva sobre intereses/i.test(nombre)) continue; // va dentro de la mensualidad del plan con intereses
      if (plazo) {
        if (abono && /^dev/i.test(nombre)) avisos.push(`${nombre}: Liverpool canceló una compra a ${Number(plazo[1])} meses de ${pesos(monto)}.`);
      } else if (/PRESUPUESTO\s+DIF/.test(concepto)) avisos.push(`${nombre} por ${pesos(monto)}: es un pago diferido, el banco aún no lo cobra en este corte.`);
      else movimientos.push({ fecha, descripcion: nombre, monto, abono });
      continue;
    }
    // Resumen de planes: segmento, plan, mensualidad a pagar, saldo anterior, cargos, pago y saldo
    const n = Number(medio.match(/\s(\d{1,2})$/)?.[1]), m = Number(plazo?.[1]);
    // "3 mens pague en enero 2027": cuando llega su mes se cobra completo, no en mensualidades
    const difiere = medio.match(/PAGUE EN\s+(.*?)\s\d{1,2}$/);
    if (difiere && importes.length >= 4 && importes[3].v) avisos.push(`La compra «pague en ${difiere[1].toLowerCase()}» entra completa en el total de este corte: ${pesos(importes[3].v)}.`);
    if (!m || !n || importes.length < 4 || difiere) continue;
    const pago = importes[2].v;
    if (!pago) continue;
    const plan = medio.replace(/^\d{3}\s+/, "").replace(/\s\d{1,2}$/, "");
    msi.push({ descripcion: parte === "con" ? plan : `Compra a ${m} meses`, n, m, mensualidad: pago, fecha });
    if (parte === "con") financiado = { plan, quita: dos((financiado?.quita ?? 0) + importes[3].v - pago) };
  }
  return { movimientos, msi, ...(avisos.length && { avisos }), ...(financiado && { financiado }) };
}
