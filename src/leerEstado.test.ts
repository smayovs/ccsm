import { describe, expect, it } from "vitest";
import { leerEstado, leerFecha, leerImporte } from "./leerEstado";

describe("leerFecha: formatos de los estados de cuenta", () => {
  it("dd/mm/aaaa", () => expect(leerFecha("07/11/2026")).toBe("2026-11-07"));
  it("dd-mmm-aaaa", () => expect(leerFecha("07-NOV-2026")).toBe("2026-11-07"));
  it("dd mmm aa", () => expect(leerFecha(" 7 Dic 26")).toBe("2026-12-07"));
  it("con texto antes", () => expect(leerFecha(": 05-dic-2026 algo")).toBe("2026-12-05"));
  it("7 de noviembre de 2026", () => expect(leerFecha("7 de noviembre de 2026")).toBe("2026-11-07"));
  it("sin fecha", () => expect(leerFecha("sin nada")).toBeNull());
});

describe("leerImporte", () => {
  it("con signo de pesos y comas", () => expect(leerImporte("  $26,521.38 ")).toBe(26521.38));
  it("sin comas", () => expect(leerImporte("1979.93")).toBe(1979.93));
  it("negativo", () => expect(leerImporte("-$1,000.00")).toBe(1000));
});

// Texto como el que sale del PDF: etiquetas y valores a veces en el mismo renglón y a veces en el siguiente
const estado = `ESTADO DE CUENTA
Periodo: 08-oct-2026 al 07-nov-2026
Fecha de corte 07-nov-2026
Fecha límite de pago:
07-dic-2026
Pago para no generar intereses: $26,521.38
Pago mínimo $1,520.00
Saldo deudor total $84,115.62
09-oct 10-oct REFRIGERADOR LIVERPOOL $19,139.40
17-oct 17-oct RESTAURANTE EL FARO 821.10
22-oct 22-oct SU PAGO GRACIAS -$35,233.92
05-nov 05-nov AMAZON MX 1,234.50
COMPRAS A MESES
BOTAS 4,078.30 453.14 2 de 9
GARANTIA 6,060.81 336.71 2 de 18`;

describe("leerEstado: resumen, movimientos y compras a meses", () => {
  const e = leerEstado(estado);
  it("fechas", () => { expect(e.fechaCorte).toBe("2026-11-07"); expect(e.fechaLimite).toBe("2026-12-07"); });
  it("pagos y saldo", () => { expect(e.pagoNoIntereses).toBe(26521.38); expect(e.pagoMinimo).toBe(1520); expect(e.saldoCorte).toBe(84115.62); });
  it("movimientos con año del corte y abonos", () => {
    expect(e.movimientos).toEqual([
      { fecha: "2026-10-09", descripcion: "REFRIGERADOR LIVERPOOL", monto: 19139.4, abono: false },
      { fecha: "2026-10-17", descripcion: "RESTAURANTE EL FARO", monto: 821.1, abono: false },
      { fecha: "2026-10-22", descripcion: "SU PAGO GRACIAS", monto: 35233.92, abono: true },
      { fecha: "2026-11-05", descripcion: "AMAZON MX", monto: 1234.5, abono: false },
    ]);
  });
  it("compras a meses con su pago N de M", () => {
    expect(e.msi).toEqual([
      { descripcion: "BOTAS", n: 2, m: 9, mensualidad: 453.14 },
      { descripcion: "GARANTIA", n: 2, m: 18, mensualidad: 336.71 },
    ]);
  });
  it("un mes de diciembre en un corte de enero es del año anterior", () => {
    expect(leerEstado("Fecha de corte 05/01/2027\n28-dic COMPRA 100.00").movimientos[0].fecha).toBe("2026-12-28");
  });
});

// Formatos reales de cada banco con comercios y montos inventados
describe("Banamex (Clásica, Costco, Joy)", () => {
  const e = leerEstado(`Fecha de corte: 22-dic-2026
Fecha límite de pago: lunes, 11-ene-2027
Pago para no generar intereses: $1,300.00
3 $2,000.00
Pago mínimo + compras y cargos diferidos a meses:
Pago mínimo: 4 $850.00
Cargos regulares (no a meses) + $300.00
Cargos compras a meses (capital) + $1,000.00
Saldo deudor total: 11 $5,000.00
21-nov-2026 TIENDA UNO ABC 123456AB1 $6,000.00 $5,000.00 $500.00 2 de 12 NA
16-sep-2026 TELEFONO CENTRO XYZ 010203114 $3,200.00 $3,200.00 $0.00 0 de 1 NA
21-nov-2026 23-nov-2026 TIENDA UNO 002 de 012 + $500.00
21-nov-2026 23-nov-2026 MUEBLERIA SOL 003 de 006 + $500.00
26-nov-2026 27-nov-2026 AGUA POTABLE MU ABC 010203XY1 + $300.00
09-dic-2026 09-dic-2026 SU ABONO...GRACIAS - $6,100.50
Total cargos + $1,300.00
ATENCIÓN DE QUEJAS
01-dic-2026 NO DEBE LEERSE + $9.00`);
  it("resumen, sin confundir el pago mínimo con meses", () => {
    expect([e.fechaCorte, e.fechaLimite, e.pagoNoIntereses, e.pagoMinimo, e.saldoCorte]).toEqual(["2026-12-22", "2027-01-11", 1300, 850, 5000]);
  });
  it("+ es cargo y − es abono; la mensualidad repetida no se cuenta dos veces", () => {
    expect(e.movimientos).toEqual([
      { fecha: "2026-11-26", descripcion: "AGUA POTABLE MU", monto: 300, abono: false },
      { fecha: "2026-12-09", descripcion: "SU ABONO...GRACIAS", monto: 6100.5, abono: true },
    ]);
  });
  it("compras a meses, también la que solo viene entre los cargos", () => {
    expect(e.msi).toEqual([
      { descripcion: "TIENDA UNO", n: 2, m: 12, mensualidad: 500, fecha: "2026-11-21", monto: 6000 },
      { descripcion: "MUEBLERIA SOL", n: 3, m: 6, mensualidad: 500 },
    ]);
  });
  it("suma lo mismo que el banco y avisa de lo que se cobra después", () => {
    expect(e.control).toBeUndefined();
    expect(e.avisos).toEqual(["TELEFONO CENTRO por $3,200.00: el banco aún no la cobra en este corte."]);
  });
});

describe("control contra los totales del banco", () => {
  it("si falta un cargo, dice cuánto se leyó y cuánto es", () => {
    const e = leerEstado("Fecha de corte: 22-dic-2026\nCargos regulares (no a meses) + $300.00\n26-nov-2026 27-nov-2026 AGUA + $200.00");
    expect(e.control).toEqual({ cargos: { leido: 200, banco: 300 } });
  });
  it("las comisiones e intereses que vienen como cargo no son error", () => {
    expect(leerEstado("Fecha de corte: 22-dic-2026\nCargos regulares (no a meses) + $200.00\nMonto de comisiones + $100.00\n26-nov-2026 27-nov-2026 AGUA + $200.00\n27-nov-2026 27-nov-2026 COMISION + $100.00").control).toBeUndefined();
  });
});

describe("BBVA", () => {
  it("la compra completa del mes en que se hizo a meses no cuenta como cargo", () => {
    const e = leerEstado(`Fecha de corte: 15-dic-2026
Cargos regulares (no a meses) + $1,540.00
Cargos compras a meses (capital) + $800.00
30-nov-2026 SUPER CENTRO ; Tarjeta Digital ***1234 $2,398.00 $1,598.00 $800.00 1 de 3 0.00%
30-nov-2026 01-dic-2026 SUPER CENTRO A 03 MESES S/I + $2,398.00
15-dic-2026 16-dic-2026 01 DE 03 SUPER CENTRO + $800.00
03-dic-2026 04-dic-2026 TREN ; Tarjeta Digital ***1234 + $1,540.00`);
    expect(e.movimientos.map((x) => [x.descripcion, x.monto])).toEqual([["TREN", 1540]]);
    expect(e.msi.map((x) => [x.descripcion, x.n, x.m, x.monto])).toEqual([["SUPER CENTRO", 1, 3, 2398]]);
    expect(e.control).toBeUndefined();
  });
});

describe("Openbank", () => {
  const e = leerEstado(`Emitido por Openbank México, Grupo Financiero Santander México
Fecha de corte 03-12-2026
Fecha límite de pago 1 23-12-2026
Pago para no generar intereses 2 $ 4,100.25
El pago para no generar intereses $ 900.10 Este periodo $ 0.00
08-07-2026 Compra en línea en BOLETOS, $ 1,500.00 $ 500.00 $ 250.00 005 0.0 %
CIUDAD DE MEX,
05-11-2026 06-11-2026 Compra en línea en JUEGOS, MEXICO, - - $ 20.00
07-11-2026 09-11-2026 Devolución de compra en JUEGOS, -, - + $ 20.00
22-11-2026 23-11-2026 Pago de tarjeta de crédito + $ 3,000.50`.normalize("NFD"));
  it("fecha con la nota pegada y total del corte", () => { expect(e.fechaLimite).toBe("2026-12-23"); expect(e.pagoNoIntereses).toBe(4100.25); });
  it("los signos van al revés que en los demás", () => {
    expect(e.movimientos.map((x) => [x.descripcion, x.abono])).toEqual([["JUEGOS", false], ["Devolución JUEGOS", true], ["Pago de tarjeta de crédito", true]]);
  });
  it("no dice de cuántos meses: se calcula", () => { expect(e.msi).toEqual([{ descripcion: "BOLETOS", n: 5, m: 6, mensualidad: 250, fecha: "2026-07-08", monto: 1500 }]); });
});

describe("Plata", () => {
  it("cuenta los pagos hechos, y el importe es el último del renglón", () => {
    const e = leerEstado(`Banco Plata, S.A.
Fecha de corte 30-nov-2026
14-nov-2026 TENIS $1,800.00 $1,800.00 $300.00 0 de 6 0%
02-nov-2026 03-nov-2026 ROPA.COM + 610.40 MXN 1.00 + $610.40
14-nov-2026 14-nov-2026 TENIS + 1,800.00 MXN 1.00 + $1,800.00
22-nov-2026 22-nov-2026 Depósito desde cuenta propia − 2,500.75 MXN 1.00 − $2,500.75`);
    expect(e.msi.map((x) => [x.n, x.m, x.mensualidad])).toEqual([[1, 6, 300.00]]);
    expect(e.movimientos.map((x) => [x.descripcion, x.monto, x.abono])).toEqual([["ROPA.COM", 610.4, false], ["Depósito desde cuenta propia", 2500.75, true]]);
  });
});

describe("HSBC y Santander (texto reconocido de la imagen)", () => {
  it("etiqueta partida, nombre en dos renglones y tasa que no es importe", () => {
    const e = leerEstado(`HSBC VIVA
b) Fecha de corte: 18-Dic-2026
e) PAGO PARA NO GENERAR
NUMERO DE CUENTA: 1111 2222 3333 4444 INTERESES: 2 $ 12,345.67
VUELOS DEL SUR
19-Sep-2026 LEON NL $1,500.00   $500.00  $0.00 $0.00     $500.00      03de 03 70.90%
NUBE SUB CIUDAD UNO CA
07-Dic-2026 07-Dic-2026 MONEDA EXTRANJERA: 20.00 USD TC: 20.0000 DEL 07 DE DICIEMBRE + $400.00
11-Dic-2026 14-Dic-20268 ESTACIONAMIENTO + $31.00`);
    expect(e.pagoNoIntereses).toBe(12345.67);
    expect(e.msi.map((x) => [x.descripcion, x.n, x.m, x.mensualidad])).toEqual([["VUELOS DEL SUR LEON NL", 3, 3, 500]]);
    expect(e.movimientos.map((x) => [x.descripcion, x.monto])).toEqual([["NUBE SUB CIUDAD UNO CA MONEDA EXTRANJERA", 400], ["ESTACIONAMIENTO", 31]]);
  });
  it("Santander cobra las mensualidades el día del corte, sin decir cuál pago es", () => {
    const e = leerEstado(`Fecha de corte: 11-dic-26
09-Sep-2026 LIBROS 12M S/INT $ 600.00 $ 400.00 $ 50.00 04 DE 12 0%
09-Sep-2026 LIBROS 12M S/INT $ 600.00 $ 400.00 $ 50.00 04 DE 12 0%
11-Dic-2026 11-Dic-2026 LIBROS + $ 50.00
11-Dic-2026 11-Dic-2026 LIBROS + $ 50.00
11-Dic-2026 11-Dic-2026 LIBROS + $ 50.00`);
    expect(e.msi.map((x) => x.descripcion)).toEqual(["LIBROS", "LIBROS"]);
    expect(e.movimientos).toHaveLength(1);
  });
});

describe("Liverpool", () => {
  const e = leerEstado(`DETALLE DE MOVIMIENTOS DEL 08-NOV-2026 AL 07-DIC-2026
15-NOV043JUGUETES 09 MENS S/INTERESES 900.00
15-NOV044JUGUETES PRESUPUESTO DIF FEBR 640.00
05-DIC 001CAFETERIA PRESUPUESTO 210.00
05-DIC 001GRACIAS POR SU PAGO PRESUPUESTO -2,000.00
05-DIC 035GRACIAS POR SU PAGO 06 MENS S/INTERESES -150.00
06-DIC 043DEV JUGUETES* 09 MENS S/INTERESES -900.00
07-DIC IVA SOBRE INTERESES 80.00
07-DIC 033INTERESES FINANCIEROS 24 MENS LIVERCASH 320.00
RESUMEN DE PLANES
MENSUALIDADES CON INTERESES
17-MAR 033 24 MENS LIVERCASH 9 20,000.00 400.00 1,500.00 18,900.00
9-OCT 04003 MENS PAGUE EN ENERO 2027 1 9,600.00 0.00 4,800.00 9,600.00
MENSUALIDADES SIN INTERESES
18-JUN 035 06 MENS S/INTERESES 6 300.00 0.00 150.00 150.00
15-NOV 043 09 MENS S/INTERESES 1 0.00 900.00 0.00 0.00
FECHA DE CORTE 07-DIC-2026
PAGO PARA NO GENERAR INTERESES40,000.00
Distribuidora Liverpool`);
  it("solo lo de contado queda como cargo", () => {
    expect(e.pagoNoIntereses).toBe(40000);
    expect(e.movimientos.map((x) => [x.fecha, x.descripcion, x.monto, x.abono])).toEqual([["2026-12-05", "CAFETERIA", 210, false], ["2026-12-05", "GRACIAS POR SU PAGO", 2000, true]]);
  });
  it("planes a meses, y lo que se pide de más por liquidar el que tiene intereses", () => {
    expect(e.msi.map((x) => [x.descripcion, x.n, x.m, x.mensualidad])).toEqual([["24 MENS LIVERCASH", 9, 24, 1500], ["Compra a 6 meses", 6, 6, 150]]);
    expect(e.financiado).toEqual({ plan: "24 MENS LIVERCASH", quita: 17400 });
  });
  it("avisa de diferidos, cancelaciones y lo que entra completo", () => { expect(e.avisos).toHaveLength(3); });
});
