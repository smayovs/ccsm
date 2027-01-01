import { guardarCache, leerCache, quitarCache } from "./cache";

// Lo que llevas escrito en un movimiento nuevo: si sales sin guardar, al volver sigue ahí (un día, en este dispositivo)
export type Borrador = {
  tipo: "gasto" | "ingreso"; monto: string; fecha: string; cuenta: string; categoria: string | null; descripcion: string; familiar: string; meses: string;
  seleccion: string[]; modoDiv: "iguales" | "montos"; conmigo: boolean; montosDiv: Record<string, string>; cobroCompleto: "mes" | "completo";
  aplazado: boolean; fechaCobro: string; esSuscripcion: boolean; frecuencia: number; nPago: string;
};
type Almacen = Parameters<typeof leerCache>[2];
const CLAVE = "borrador-movimiento";
const DURA = 24 * 60 * 60 * 1000;

export function leerBorrador(uid: string, ahora = Date.now(), almacen?: Almacen): Borrador | null {
  const g = leerCache<{ en: number; datos: Borrador }>(uid, CLAVE, almacen);
  return g && ahora - g.en < DURA ? g.datos : null;
}
// Solo hay algo que conservar si ya escribiste el monto o la descripción
export function guardarBorrador(uid: string, b: Borrador, ahora = Date.now(), almacen?: Almacen) {
  if (b.monto || b.descripcion.trim()) guardarCache(uid, CLAVE, { en: ahora, datos: b }, almacen);
  else quitarCache(uid, CLAVE, almacen);
}
export const quitarBorrador = (uid: string, almacen?: Almacen) => quitarCache(uid, CLAVE, almacen);

// La tarjeta que se propone: la primera de la lista que siga activa; si ninguna, la primera de tus tarjetas
export const tarjetaPropuesta = (activas: { id: string }[], ...candidatas: (string | null | undefined)[]) =>
  candidatas.find((x) => x && activas.some((c) => c.id === x)) ?? activas[0]?.id ?? "";

// La tarjeta de la pantalla en la que estás (su detalle o su corte), para que «+» la proponga
export const tarjetaDeRuta = (ruta: string) => /^\/(?:cuenta|revisar)\/([^/]+)/.exec(ruta)?.[1] ?? null;
