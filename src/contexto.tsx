import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";
import { APARIENCIA_INICIAL, aparienciaGuardada, aplicarApariencia } from "./tema";
import { ocultarMontos, type CorteMovido } from "./util";
import { borrarCache, guardarCache, leerCache } from "./cache";
import { cargarPreferencias, olvidarPreferencias } from "./preferencias";

export type Cuenta = {
  id: string; nombre: string; tipo: string; propietario_id: string | null; saldo_inicial: number;
  fecha_saldo_inicial: string; dia_corte: number | null; dia_pago: number | null; limite_credito: number | null;
  nombre_wallet: string | null; visibilidad: string; activa: boolean; orden: number; pago_mensual?: number | null;
  // Tarjetas: deuda calculada desde el corte fecha_saldo_inicial y regla de la fecha límite de pago
  cortes?: CorteMovido[];
  cortes_desde?: string | null; // primer mes que se sigue con la casilla de pagada; los anteriores cuentan como pagados
  saldo_calculado?: boolean; pago_regla?: "fijo" | "dias" | "corte"; pago_dias?: number | null; pago_habil?: "no" | "antes" | "despues";
  banco_incluye_msi?: boolean;
};
export type Categoria = {
  id: string; nombre: string; tipo: "gasto" | "ingreso"; padre_id: string | null; propietario_id: string | null;
  presupuesto_mensual: number; orden: number; archivada: boolean; icono?: string | null;
};
export type Familiar = { id: string; nombre: string; activo: boolean };
export type Miembro = { user_id: string; nombre: string; rol: string; hogar_id: string; color: string | null };

type Catalogos = { miembros: Miembro[]; cuentas: Cuenta[]; categorias: Categoria[]; familiares: Familiar[]; verHogar?: boolean };

type Ctx = {
  session: Session | null;
  recuperando: boolean;
  terminarRecuperacion: () => void;
  uid: string;
  yo: Miembro | null;
  otros: Miembro[];
  cuentas: Cuenta[];        // mis tarjetas de crédito
  categorias: Categoria[];  // mías y, si verHogar, las del hogar
  verHogar: boolean;        // preferencias.categorias_hogar: cada quien decide si las ve
  familiares: Familiar[];
  listo: boolean;
  fallo: boolean;           // la última carga de catálogos falló (sin conexión)
  recargar: () => Promise<void>;
  aviso: (t: string, deshacer?: () => void) => void; // con deshacer, el aviso lleva su botón y dura más
  oculto: boolean;          // modo discreto: montos ocultos ahora mismo
  setOculto: (si: boolean) => void;
};

const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

export function Proveedor({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [recuperando, setRecuperando] = useState(false);
  const [inicio, setInicio] = useState(false);
  const [yo, setYo] = useState<Miembro | null>(null);
  const [otros, setOtros] = useState<Miembro[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [verHogar, setVerHogar] = useState(true);
  const [familiares, setFamiliares] = useState<Familiar[]>([]);
  const [listo, setListo] = useState(false);
  // Con el modo discreto en Apariencia, la app abre con los montos ocultos; el ojo de Tarjetas los muestra un rato
  const [oculto, setOculto] = useState(() => !!aparienciaGuardada().discreto);
  ocultarMontos(oculto);
  const [fallo, setFallo] = useState(false);
  const [toast, setToast] = useState<{ id: number; texto: string; saliendo: boolean; deshacer?: () => void } | null>(null);
  const ultimoAviso = useRef(0);

  useEffect(() => {
    const limpiarUrl = () => {
      // los enlaces de los correos regresan con los datos de sesión en la URL; se quitan una vez leídos
      if (/access_token|error_description|type=/.test(location.hash)) history.replaceState(null, "", location.pathname + "#/");
    };
    if (/type=recovery/.test(location.hash)) setRecuperando(true);
    sb.auth.getSession().then(({ data }) => { setSession(data.session); setInicio(true); limpiarUrl(); });
    const { data } = sb.auth.onAuthStateChange((e, s) => {
      // Al cerrar sesión no quedan tus datos guardados en el dispositivo
      if (e === "SIGNED_OUT") { borrarCache(); olvidarPreferencias(); }
      setSession(s);
      if (e === "PASSWORD_RECOVERY") setRecuperando(true);
      limpiarUrl();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const uid = session?.user.id ?? "";

  const aplicar = useCallback((x: Catalogos) => {
    setYo(x.miembros.find((m) => m.user_id === uid) ?? null);
    setOtros(x.miembros.filter((m) => m.user_id !== uid));
    // La app da seguimiento a tarjetas: las cuentas de débito, ahorro o deudas de antes siguen en la base, pero no se muestran
    setCuentas(x.cuentas.filter((c) => c.tipo === "credito" && (c.propietario_id === uid || c.propietario_id === null)));
    const hogar = x.verHogar !== false;
    setVerHogar(hogar);
    setCategorias(hogar ? x.categorias : x.categorias.filter((c) => c.propietario_id !== null));
    setFamiliares(x.familiares);
  }, [uid]);

  const recargar = useCallback(async () => {
    if (!uid) { setListo(true); return; }
    // Tu apariencia guardada (colores, letra); si falla se queda la de este dispositivo
    // (la misma consulta trae las secciones de tus tarjetas: preferencias.ts la comparte)
    cargarPreferencias(uid).then((p) => {
      const ap = p?.apariencia;
      if (ap && Object.keys(ap).length) { aplicarApariencia({ ...APARIENCIA_INICIAL, ...ap }); setOculto(!!ap.discreto); }
    }, () => {});
    const r = await Promise.all([
      sb.from("miembros").select("*"),
      sb.from("cuentas").select("*, cortes:cortes_movidos(mes, fecha)").order("orden").order("nombre"),
      sb.from("categorias").select("*").order("orden").order("nombre"),
      sb.from("familiares").select("*").order("nombre"),
      cargarPreferencias(uid).then((data) => ({ data, error: null }), (error) => ({ data: null, error })),
    ]).catch(() => null);
    // Sin conexión no se borra lo que ya había: sin miembros la app creería que no tienes hogar
    if (!r || r.some((x) => x.error)) { setFallo(true); setListo(true); return; }
    setFallo(false);
    const [m, c, cat, f, pref] = r;
    const catalogos: Catalogos = { miembros: (m.data ?? []) as Miembro[], cuentas: (c.data ?? []) as Cuenta[], categorias: (cat.data ?? []) as Categoria[], familiares: (f.data ?? []) as Familiar[], verHogar: pref.data?.categorias_hogar !== false };
    aplicar(catalogos);
    guardarCache(uid, "catalogos", catalogos);
    setListo(true);
  }, [uid, aplicar]);

  useEffect(() => {
    if (!inicio) return;
    // Lo último que viste se muestra al instante y se actualiza por detrás
    const guardado = leerCache<Catalogos>(uid, "catalogos");
    if (guardado) { aplicar(guardado); setListo(true); } else setListo(false);
    recargar();
  }, [inicio, uid, recargar, aplicar]);

  // Cada aviso lleva su número: así un aviso nuevo no se cierra con el temporizador del anterior
  const aviso = useCallback((texto: string, deshacer?: () => void) => {
    const id = ++ultimoAviso.current;
    const dura = deshacer ? 7000 : 2600;
    setToast({ id, texto, saliendo: false, deshacer });
    window.setTimeout(() => setToast((x) => (x?.id === id ? { ...x, saliendo: true } : x)), dura);
    window.setTimeout(() => setToast((x) => (x?.id === id ? null : x)), dura + 150);
  }, []);

  // «Deshacer» es de la pantalla donde hiciste el cambio: al pasar a otra se cierra
  const { pathname } = useLocation();
  useEffect(() => setToast((x) => (x?.deshacer ? null : x)), [pathname]);

  return (
    <C.Provider value={{ session, recuperando, terminarRecuperacion: () => setRecuperando(false), uid, yo, otros, cuentas, categorias, verHogar, familiares, listo: inicio && listo, fallo, recargar, aviso, oculto, setOculto }}>
      {children}
      {/* La zona que VoiceOver escucha siempre existe; el aviso se monta dentro para que entre con animación */}
      <div role="status" aria-live="polite">
        {toast && <div key={toast.id} className="toast" data-saliendo={toast.saliendo || undefined}>{toast.texto}{toast.deshacer && <button type="button" onClick={() => { setToast(null); toast.deshacer!(); }}>Deshacer</button>}</div>}
      </div>
    </C.Provider>
  );
}

// Utilidades sobre catálogos
export function nombreCategoria(cats: Categoria[], id: string | null | undefined) {
  if (!id) return "";
  const c = cats.find((x) => x.id === id);
  if (!c) return "";
  const p = c.padre_id ? cats.find((x) => x.id === c.padre_id) : null;
  return p ? `${p.nombre} › ${c.nombre}` : c.nombre;
}
export function padreDe(cats: Categoria[], id: string | null | undefined) {
  const c = cats.find((x) => x.id === id);
  return c ? (c.padre_id ?? c.id) : "";
}
