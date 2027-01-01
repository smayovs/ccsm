// Tus preferencias (apariencia y secciones de Inicio) se piden una sola vez por sesión y las comparten
// quienes las usan (consultas.test.ts). Si no cargan, se lanza el error: guardar encima de «nada» borraría lo que ya tenías.
// Al guardar cambios, olvidarPreferencias() hace que se vuelvan a pedir.
import { sb } from "./supabase";
import { exigir } from "./util";

export type Preferencias = { categorias_hogar?: boolean; apariencia?: Record<string, unknown>; notificaciones?: { pagos?: boolean; cortes?: boolean; suscripciones?: boolean; cobros?: boolean }; inicio?: { secciones?: unknown; gastos?: unknown; meta?: unknown; metaModo?: unknown; ciclo?: unknown; tarjeta?: unknown } } | null;

let actual: { uid: string; p: Promise<Preferencias> } | null = null;

export function cargarPreferencias(uid: string): Promise<Preferencias> {
  if (!actual || actual.uid !== uid) {
    actual = { uid, p: Promise.resolve(sb.from("preferencias").select("apariencia, inicio, notificaciones, categorias_hogar").maybeSingle())
      .then((r) => { exigir(r); return (r.data ?? null) as Preferencias; }) };
    const esta = actual;
    esta.p.catch(() => { if (actual === esta) actual = null; }); // la próxima vez se vuelve a pedir
  }
  return actual.p;
}

export function olvidarPreferencias() { actual = null; }
