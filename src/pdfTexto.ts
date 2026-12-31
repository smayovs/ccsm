// Texto de un estado de cuenta en PDF, por renglones y sin que el archivo salga del dispositivo. Hay tres casos:
// 1. Trae texto normal (la mayoría). 2. Trae letras con el código de computadoras de banco, EBCDIC (Liverpool): se traducen.
// 3. Dibuja las letras como imagen (HSBC, Santander Like U): se reconocen con Tesseract, que se descarga de esta misma app la primera vez.
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

type Trozo = { x: number; y: number; ancho: number; t: string };

// Une los pedazos de cada renglón de izquierda a derecha. Un renglón junta lo que está casi a la misma altura (los bancos suben o bajan
// un poco la fecha y el importe) y solo se pone espacio donde lo hay: BBVA parte las palabras en cada acento.
// "juntos" se apaga donde el ancho de las letras no es confiable (Liverpool).
export function enRenglones(trozos: Trozo[], alto = 3.6, juntos = true): string[] {
  const filas: Trozo[][] = [];
  for (const t of [...trozos].sort((a, b) => b.y - a.y)) {
    const fila = filas[filas.length - 1];
    if (fila && fila[0].y - t.y <= alto) fila.push(t); else filas.push([t]);
  }
  return filas.map((fila) => {
    let s = "", fin = -Infinity;
    for (const t of fila.sort((a, b) => a.x - b.x)) { s += (s && (!juntos || Math.abs(t.x - fin) > 0.6) ? " " : "") + t.t; fin = t.x + t.ancho; }
    return s.replace(/\s+/g, " ").trim();
  }).filter(Boolean);
}

const EBCDIC = (() => {
  const m = new Map<number, string>();
  const tramo = (desde: number, letras: string) => [...letras].forEach((c, i) => m.set(desde + i, c));
  tramo(0x81, "abcdefghi"); tramo(0x91, "jklmnopqr"); tramo(0xa2, "stuvwxyz");
  tramo(0xc1, "ABCDEFGHI"); tramo(0xd1, "JKLMNOPQR"); tramo(0xe2, "STUVWXYZ"); tramo(0xf0, "0123456789");
  for (const [k, c] of [[0x40, " "], [0x4b, "."], [0x6b, ","], [0x60, "-"], [0x61, "/"], [0x5c, "*"], [0x7a, ":"], [0x5b, "$"], [0x4d, "("], [0x5d, ")"], [0x4e, "+"], [0x6c, "%"],
    [0x7d, "'"], [0x7f, "\""], [0x7e, "="], [0x5e, ";"], [0x45, "á"], [0x51, "é"], [0x55, "í"], [0xce, "ó"], [0xde, "ú"], [0x49, "ñ"],
    [0x65, "Á"], [0x71, "É"], [0x75, "Í"], [0xee, "Ó"], [0xfe, "Ú"], [0x69, "Ñ"]] as [number, string][]) m.set(k, c);
  return m;
})();
const ROTA = "\ufffd";

// pdf.js no sabe qué letra es cada código, pero los da en el mismo orden en que salen los trozos de texto
export function traducir(trozos: Trozo[], codigos: number[]): Trozo[] | null {
  const letras = codigos.filter((c) => c !== 0);
  if (trozos.reduce((n, t) => n + [...t.t].filter((c) => c === ROTA).length, 0) !== letras.length) return null;
  let i = 0;
  return trozos.map((t) => ({ ...t, t: [...t.t].map((c) => (c === ROTA ? EBCDIC.get(letras[i++]) ?? "?" : c)).join("") }));
}

async function trozosDe(pagina: PDFPageProxy): Promise<Trozo[]> {
  const { items } = await pagina.getTextContent();
  return (items as { str?: string; transform: number[]; width: number }[]).filter((x) => x.str?.trim())
    .map((x) => ({ x: x.transform[4], y: x.transform[5], ancho: x.width, t: x.str! }));
}

async function codigosDe(pagina: PDFPageProxy, showText: number): Promise<number[]> {
  const { fnArray, argsArray } = await pagina.getOperatorList();
  return fnArray.flatMap((fn: number, i: number) => (fn !== showText ? []
    : (argsArray[i][0] as ({ originalCharCode: number } | number | null)[]).flatMap((g) => (g && typeof g === "object" ? [g.originalCharCode] : []))));
}

// Las líneas de las tablas confunden el reconocimiento (un "$" junto a la línea parece un 9): se borran los trazos rectos más largos que una letra
export function borrarLineas(gris: Uint8Array | Uint8ClampedArray, ancho: number, alto: number, largo: number) {
  const borrar = new Uint8Array(ancho * alto);
  const recorrer = (n: number, m: number, en: (i: number, j: number) => number) => {
    for (let i = 0; i < n; i++) for (let j = 0, desde = -1; j <= m; j++) {
      const oscuro = j < m && gris[en(i, j)] < 140;
      if (oscuro && desde < 0) desde = j;
      else if (!oscuro && desde >= 0) { if (j - desde >= largo) for (let k = desde; k < j; k++) borrar[en(i, k)] = 1; desde = -1; }
    }
  };
  recorrer(ancho, alto, (x, y) => y * ancho + x);
  recorrer(alto, ancho, (y, x) => y * ancho + x);
  for (let i = 0; i < borrar.length; i++) if (borrar[i]) gris[i] = 255;
}

// Confusiones frecuentes al reconocer: "$398 37", "1/-Nov-2026", "14-Ju-2026"
export const corregirReconocido = (t: string) => t
  .replace(/(\$\s?\d[\d,]*) (\d{2})(?=\s*$)/gm, "$1.$2")
  .replace(/^(\d)\/-(?=[A-Za-z]{3}-)/gm, "$17-")
  .replace(/^(\d{1,2}-)Ju-/gm, "$1Jul-")
  .replace(/^[\s—|_-]+/gm, "");

const PUNTOS = 300; // resolución a la que estos bancos dibujan las letras

async function crearLector() {
  const [{ createWorker, PSM }, trabajador, nucleo, idioma] = await Promise.all([
    import("tesseract.js"), import("tesseract.js/dist/worker.min.js?url"), import("tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url"),
    import("@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz?url")]);
  const url = (x: { default: string }) => new URL(x.default, location.href).href;
  // Sin errorHandler, un fallo al cargar dejaría la pantalla esperando para siempre
  const w = await new Promise<Awaited<ReturnType<typeof createWorker>>>((listo, fallo) => {
    const errorHandler = () => fallo(new Error("no se pudo cargar el lector de texto. Revisa tu conexión e inténtalo de nuevo."));
    createWorker("spa", 1, { workerPath: url(trabajador), corePath: url(nucleo), langPath: url(idioma).replace(/\/[^/]*$/, ""), workerBlobURL: false, cacheMethod: "none", errorHandler })
      .then(listo, errorHandler);
  });
  await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN });
  return w;
}

async function dibujar(pagina: PDFPageProxy): Promise<HTMLCanvasElement> {
  const vista = pagina.getViewport({ scale: PUNTOS / 72 });
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.ceil(vista.width); lienzo.height = Math.ceil(vista.height);
  const ctx = lienzo.getContext("2d", { willReadFrequently: true })!;
  await pagina.render({ canvasContext: ctx, viewport: vista }).promise;
  const img = ctx.getImageData(0, 0, lienzo.width, lienzo.height), d = img.data;
  const gris = new Uint8Array(lienzo.width * lienzo.height);
  for (let i = 0; i < gris.length; i++) gris[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  borrarLineas(gris, lienzo.width, lienzo.height, Math.round(PUNTOS * 0.23));
  for (let i = 0; i < gris.length; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = gris[i];
  ctx.putImageData(img, 0, 0);
  return lienzo;
}

export async function textoDePdf(archivo: File, avance?: (pagina: number, de: number) => void): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const { default: worker } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const tarea = pdfjs.getDocument({ data: await archivo.arrayBuffer() });
  const doc: PDFDocumentProxy = await tarea.promise.catch((e) => { throw e?.name === "PasswordException" ? new Error("tiene contraseña. Guarda una copia sin contraseña y ábrela aquí.") : e; });
  let lector: Awaited<ReturnType<typeof crearLector>> | null = null;
  try {
    const paginas: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pagina = await doc.getPage(p);
      let trozos: Trozo[] | null = await trozosDe(pagina);
      const letras = trozos.reduce((n, t) => n + t.t.length, 0);
      const rotas = trozos.reduce((n, t) => n + t.t.split(ROTA).length - 1, 0);
      let ebcdic = false;
      if (rotas > letras / 4) { trozos = traducir(trozos, await codigosDe(pagina, pdfjs.OPS.showText)); ebcdic = !!trozos; }
      if (trozos && letras > 40) { paginas.push(enRenglones(trozos, ebcdic ? 5 : 3.6, !ebcdic).join("\n")); continue; }
      // Sin texto que leer. Después de los totales solo hay notas legales: no vale la pena reconocerlas.
      if (/total (?:de )?abonos/i.test(paginas.join("\n"))) break;
      avance?.(p, doc.numPages);
      lector ??= await crearLector();
      const lienzo = await dibujar(pagina);
      paginas.push(corregirReconocido((await lector.recognize(lienzo)).data.text));
      lienzo.width = lienzo.height = 0; // libera la memoria en el iPhone
    }
    return paginas.join("\n");
  } finally { await lector?.terminate(); await tarea.destroy(); }
}
