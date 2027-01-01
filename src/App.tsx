import { Suspense, useEffect, useState } from "react";
import { tarjetaDeRuta } from "./borrador";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "./contexto";
import { sb } from "./supabase";
import { ChartBar, CreditCard, GearSix, HandCoins, Plus } from "./phosphor";
import { Cargando, Entrada, Marca } from "./ui";
import { perezoso } from "./perezoso";
import { useBarraDeEstado, useDesplazamiento } from "./nativo";
// Lo primero que ves al abrir va en la descarga inicial; el resto se descarga al abrir cada pantalla
// (la app instalada las guarda todas, así que también funcionan sin conexión)
import Acceso, { NuevaContrasena } from "./pantallas/Acceso";
import Bienvenida from "./pantallas/Bienvenida";
import Tarjetas from "./pantallas/Tarjetas";
const PersonalizarTarjeta = perezoso(() => import("./pantallas/PersonalizarTarjeta"));
const AparienciaPantalla = perezoso(() => import("./ajustes/Apariencia"));
const Movimientos = perezoso(() => import("./pantallas/Movimientos"));
const Formulario = perezoso(() => import("./pantallas/Formulario"));
const Pendientes = perezoso(() => import("./pantallas/Pendientes"));
const Mas = perezoso(() => import("./pantallas/Mas"));
const Cuenta = perezoso(() => import("./pantallas/Cuenta"));
const VariosGastos = perezoso(() => import("./pantallas/VariosGastos"));
const Analisis = perezoso(() => import("./pantallas/Analisis"));
const Cobros = perezoso(() => import("./pantallas/Cobros"));
const Msi = perezoso(() => import("./pantallas/Msi"));
const RevisarEstado = perezoso(() => import("./pantallas/RevisarEstado"));
const Suscripciones = perezoso(() => import("./pantallas/Suscripciones"));
const Notificaciones = perezoso(() => import("./ajustes/Notificaciones"));
const Cuentas = perezoso(() => import("./ajustes/Cuentas"));
const Categorias = perezoso(() => import("./ajustes/Categorias"));
const Reglas = perezoso(() => import("./ajustes/Reglas"));
const Familiares = perezoso(() => import("./ajustes/Familiares"));
const Llaves = perezoso(() => import("./ajustes/Llaves"));
const Historial = perezoso(() => import("./ajustes/Historial"));
const Perfil = perezoso(() => import("./ajustes/Perfil"));
const NuevaTarjeta = perezoso(() => import("./ajustes/NuevaTarjeta"));

export default function App() {
  const { session, yo, cuentas, listo, uid, recuperando, fallo, recargar } = useApp();
  const [reintentando, setReintentando] = useState(false);
  const [pendientes, setPendientes] = useState(0);

  const loc = useLocation();
  // «+» propone la tarjeta que estás viendo
  const tarjeta = tarjetaDeRuta(loc.pathname) ?? loc.state?.tarjeta ?? null;
  useDesplazamiento();
  useBarraDeEstado();
  // En pantallas anchas (computadora) estas vistas usan varias columnas; formularios y ajustes siguen en una
  const ancha = /^\/(movimientos|analisis|cobros|msi|suscripciones|mas|revisar(\/[^/]+)?|cuenta\/[^/]+)?$/.test(loc.pathname) || loc.pathname === "/";
  // Formularios y ajustes: una columna, sin cajas
  const trabajo = /^\/(nuevo|pendientes|editar\/|ajustes\/|tarjetas\/personalizar|cuenta\/[^/]+\/(editar|varios))/.test(loc.pathname);
  useEffect(() => {
    if (!yo) return;
    // Cargos sin clasificar de tus tarjetas (o que entraron sin tarjeta reconocida)
    sb.from("movimientos").select("cuenta_id").eq("creado_por", uid).eq("revisar", true)
      .then(({ data }) => { if (data) setPendientes(data.filter((m) => !m.cuenta_id || cuentas.some((c) => c.id === m.cuenta_id)).length); });
  }, [yo, uid, cuentas, loc.pathname === "/"]);

  // En la computadora, la tecla N abre "Agregar movimiento" (salvo mientras escribes en un campo)
  const ir = useNavigate();
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      ir("/nuevo", { state: { tarjeta } });
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [ir, tarjeta]);

  if (!listo) return <main className="app"><Cargando /></main>;
  if (!session) return <Acceso />;
  if (recuperando) return <NuevaContrasena />;
  // Si no se pudo cargar (sin conexión), se avisa en lugar de mostrar la bienvenida
  if (fallo && !yo) return (
    <Entrada>
      <h1>Sin conexión</h1>
      <p>No pude cargar tus datos. Revisa tu internet e inténtalo de nuevo.</p>
      <button className="boton ancho" disabled={reintentando}
        onClick={async () => { setReintentando(true); await recargar(); setReintentando(false); }}>
        {reintentando ? "Un momento…" : "Reintentar"}
      </button>
    </Entrada>
  );
  if (!yo) return <Bienvenida />;

  return (
    <>
      <main className={"app con-nav" + (ancha ? " ancha" : "") + (trabajo ? " sin-cajas formulario" : "")}>
        <Suspense fallback={<Cargando />}>
        <Routes>
          <Route path="/" element={<Tarjetas pendientes={pendientes} />} />
          <Route path="/movimientos" element={<Movimientos />} />
          <Route path="/nuevo" element={<FormularioNuevo />} />
          <Route path="/editar/:id" element={<FormularioNuevo />} />
          <Route path="/pendientes" element={<Pendientes onCambio={setPendientes} />} />
          <Route path="/mas" element={<Mas pendientes={pendientes} />} />
          <Route path="/cuenta/:id" element={<Cuenta />} />
          <Route path="/revisar" element={<RevisarEstado />} />
          <Route path="/revisar/:id" element={<RevisarEstado />} />
          <Route path="/tarjetas/personalizar" element={<PersonalizarTarjeta />} />
          <Route path="/cuenta/:id/editar" element={<Cuentas key="editar" />} />
          <Route path="/cuenta/:id/varios" element={<VariosGastos />} />
          <Route path="/analisis" element={<Analisis />} />
          <Route path="/cobros" element={<Cobros />} />
          <Route path="/msi" element={<Msi />} />
          <Route path="/suscripciones" element={<Suscripciones />} />
          <Route path="/ajustes/cuentas" element={<Cuentas />} />
          <Route path="/ajustes/categorias" element={<Categorias />} />
          <Route path="/ajustes/reglas" element={<Reglas />} />
          <Route path="/ajustes/familiares" element={<Familiares />} />
          <Route path="/ajustes/llaves" element={<Llaves />} />
          <Route path="/ajustes/historial" element={<Historial />} />
          <Route path="/ajustes/perfil" element={<Perfil />} />
          <Route path="/ajustes/apariencia" element={<AparienciaPantalla />} />
          <Route path="/ajustes/notificaciones" element={<Notificaciones />} />
          <Route path="/ajustes/tarjeta-nueva" element={<NuevaTarjeta />} />
          {/* Direcciones de antes (/tarjetas, /gastos, /hogar…) y enlaces viejos: a Tarjetas */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>
      <nav className="nav" aria-label="Principal" onClick={(e) => {
        // Tocar la pestaña en la que ya estás regresa hasta arriba, como en las apps del iPhone
        if ((e.target as HTMLElement).closest("a.active")) window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }}>
        <div className="dentro">
          <div className="marca solo-escritorio"><Marca tam={26} />CCSM</div>
          <NavLink to="/" end>{({ isActive }) => <><CreditCard weight={isActive ? "fill" : "regular"} />Tarjetas</>}</NavLink>
          <NavLink to="/cobros">{({ isActive }) => <><HandCoins weight={isActive ? "fill" : "regular"} />Cobros</>}</NavLink>
          <NavLink to="/nuevo" state={{ tarjeta }} className="mas-grande" aria-label="Agregar cargo"><span className="circulo"><Plus size={26} weight="bold" /></span></NavLink>
          <NavLink to="/analisis">{({ isActive }) => <><ChartBar weight={isActive ? "fill" : "regular"} />Análisis</>}</NavLink>
          <NavLink to="/movimientos" className="solo-escritorio">Movimientos</NavLink>
          <NavLink to="/suscripciones" className="solo-escritorio amplio">Suscripciones</NavLink>
          <NavLink to="/msi" className="solo-escritorio amplio">Meses</NavLink>
          <NavLink to="/mas" className="nav-mas">{({ isActive }) => <><GearSix weight={isActive ? "fill" : "regular"} />Más{pendientes > 0 && <span className="cuenta-pendientes num" aria-label={`${pendientes} por clasificar`}>{pendientes}</span>}</>}</NavLink>
          <NavLink to="/revisar" className="solo-escritorio al-final">Revisar corte</NavLink>
          <NavLink to="/nuevo" state={{ tarjeta }} className="agregar solo-escritorio" title="Tecla N">Agregar</NavLink>
        </div>
      </nav>
    </>
  );
}

// Cada apertura del formulario empieza limpia (evita que "+" herede los datos de un movimiento que estabas editando)
function FormularioNuevo() {
  const loc = useLocation();
  const { cuentas } = useApp();
  // Sin tarjetas no hay dónde registrar: primero se agrega una
  if (loc.pathname === "/nuevo" && !cuentas.some((c) => c.activa)) return <Navigate to="/ajustes/tarjeta-nueva" replace />;
  return <Formulario key={loc.key + loc.pathname + loc.search} />;
}
