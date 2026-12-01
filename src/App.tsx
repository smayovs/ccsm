import { Suspense, useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "./contexto";
import { sb } from "./supabase";
import { CalendarDots, ChartBar, CheckCircle, CreditCard, GearSix, HandCoins, House, Plus, Receipt, Repeat } from "./phosphor";
import { Bienvenido, Cargando } from "./ui";
import { perezoso } from "./perezoso";
// Lo primero que ves al abrir va en la descarga inicial; el resto se descarga al abrir cada pantalla
// (la app instalada las guarda todas, así que también funcionan sin conexión)
import Acceso, { NuevaContrasena } from "./pantallas/Acceso";
import Bienvenida from "./pantallas/Bienvenida";
import Inicio from "./pantallas/Inicio";
const PersonalizarInicio = perezoso(() => import("./pantallas/PersonalizarInicio"));
const PersonalizarTarjeta = perezoso(() => import("./pantallas/PersonalizarTarjeta"));
const AparienciaPantalla = perezoso(() => import("./ajustes/Apariencia"));
const Movimientos = perezoso(() => import("./pantallas/Movimientos"));
const Formulario = perezoso(() => import("./pantallas/Formulario"));
const Hogar = perezoso(() => import("./pantallas/Hogar"));
const Pendientes = perezoso(() => import("./pantallas/Pendientes"));
const Mas = perezoso(() => import("./pantallas/Mas"));
const Cuenta = perezoso(() => import("./pantallas/Cuenta"));
const VariosGastos = perezoso(() => import("./pantallas/VariosGastos"));
const Analisis = perezoso(() => import("./pantallas/Analisis"));
const Cobros = perezoso(() => import("./pantallas/Cobros"));
const Msi = perezoso(() => import("./pantallas/Msi"));
const RevisarEstado = perezoso(() => import("./pantallas/RevisarEstado"));
const Tarjetas = perezoso(() => import("./pantallas/Tarjetas"));
const Suscripciones = perezoso(() => import("./pantallas/Suscripciones"));
const IngresoProgramado = perezoso(() => import("./pantallas/IngresoProgramado"));
const Notificaciones = perezoso(() => import("./ajustes/Notificaciones"));
const Cuentas = perezoso(() => import("./ajustes/Cuentas"));
const Categorias = perezoso(() => import("./ajustes/Categorias"));
const Reglas = perezoso(() => import("./ajustes/Reglas"));
const Familiares = perezoso(() => import("./ajustes/Familiares"));
const Llaves = perezoso(() => import("./ajustes/Llaves"));
const Perfil = perezoso(() => import("./ajustes/Perfil"));
const CuadrarTarjeta = perezoso(() => import("./ajustes/CuadrarTarjeta"));
const NuevaTarjeta = perezoso(() => import("./ajustes/NuevaTarjeta"));

export default function App() {
  const { session, yo, listo, uid, recuperando, fallo, recargar } = useApp();
  const [reintentando, setReintentando] = useState(false);
  const [pendientes, setPendientes] = useState(0);

  const loc = useLocation();
  // En pantallas anchas (computadora) estas vistas usan varias columnas; formularios y ajustes siguen en una
  const ancha = /^\/(gastos|tarjetas|movimientos|analisis|cobros|revisar(\/[^/]+)?|cuenta\/[^/]+)?$/.test(loc.pathname) || loc.pathname === "/";
  useEffect(() => {
    if (!yo) return;
    // Si abres en Inicio, Inicio ya pide el resumen del mes y avisa (onPendientes): no se pide dos veces
    if (loc.pathname === "/") return;
    sb.rpc("resumen_mes").then(({ data }) => setPendientes(data?.[0]?.por_revisar ?? 0));
  }, [yo, uid]);

  // En la computadora, la tecla N abre "Agregar movimiento" (salvo mientras escribes en un campo)
  const ir = useNavigate();
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      ir("/nuevo");
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [ir]);

  if (!listo) return <main className="app"><Cargando /></main>;
  if (!session) return <Acceso />;
  if (recuperando) return <NuevaContrasena />;
  // Si no se pudo cargar (sin conexión), se avisa en lugar de pedir que crees un hogar
  if (fallo && !yo) return (
    <div className="acceso">
      <Bienvenido />
      <h1>Sin conexión</h1>
      <p>No pude cargar tus datos. Revisa tu internet e inténtalo de nuevo.</p>
      <button className="boton ancho" disabled={reintentando}
        onClick={async () => { setReintentando(true); await recargar(); setReintentando(false); }}>
        {reintentando ? "Un momento…" : "Reintentar"}
      </button>
    </div>
  );
  if (!yo) return <Bienvenida />;

  return (
    <>
      <main className={"app con-nav" + (ancha ? " ancha" : "")}>
        <Suspense fallback={<Cargando />}>
        <Routes>
          <Route path="/" element={<Inicio vista="inicio" onPendientes={setPendientes} />} />
          <Route path="/gastos" element={<Inicio vista="gastos" onPendientes={setPendientes} />} />
          <Route path="/tarjetas" element={<Tarjetas />} />
          <Route path="/inicio/personalizar" element={<PersonalizarInicio />} />
          <Route path="/movimientos" element={<Movimientos />} />
          <Route path="/nuevo" element={<FormularioNuevo />} />
          <Route path="/editar/:id" element={<FormularioNuevo />} />
          <Route path="/hogar" element={<Hogar />} />
          <Route path="/pendientes" element={<Pendientes onCambio={setPendientes} />} />
          <Route path="/mas" element={<Mas pendientes={pendientes} />} />
          <Route path="/cuenta/:id" element={<Cuenta />} />
          <Route path="/revisar" element={<RevisarEstado />} />
          <Route path="/revisar/:id" element={<RevisarEstado />} />
          <Route path="/tarjetas/personalizar" element={<PersonalizarTarjeta />} />
          <Route path="/cuenta/:id/editar" element={<Cuentas />} />
          <Route path="/cuenta/:id/varios" element={<VariosGastos />} />
          <Route path="/analisis" element={<Analisis />} />
          <Route path="/cobros" element={<Cobros />} />
          <Route path="/msi" element={<Msi />} />
          <Route path="/suscripciones" element={<Suscripciones />} />
          <Route path="/ingreso-programado/:id" element={<IngresoProgramado />} />
          <Route path="/ajustes/cuentas" element={<Cuentas />} />
          <Route path="/ajustes/categorias" element={<Categorias />} />
          <Route path="/ajustes/reglas" element={<Reglas />} />
          <Route path="/ajustes/familiares" element={<Familiares />} />
          <Route path="/ajustes/llaves" element={<Llaves />} />
          <Route path="/ajustes/perfil" element={<Perfil />} />
          <Route path="/ajustes/apariencia" element={<AparienciaPantalla />} />
          <Route path="/ajustes/notificaciones" element={<Notificaciones />} />
          <Route path="/ajustes/tarjeta/:id/cuadrar" element={<CuadrarTarjeta />} />
          <Route path="/ajustes/tarjeta-nueva" element={<NuevaTarjeta />} />
          <Route path="*" element={<Inicio vista="inicio" onPendientes={setPendientes} />} />
        </Routes>
        </Suspense>
      </main>
      <nav className="nav" aria-label="Principal">
        <div className="dentro">
          <div className="marca solo-escritorio"><img src={`${import.meta.env.BASE_URL}icono.svg`} alt="" />CCSM</div>
          <NavLink to="/nuevo" className="agregar solo-escritorio"><Plus size={20} weight="bold" />Agregar<kbd>N</kbd></NavLink>
          <NavLink to="/" end>{({ isActive }) => <><House weight={isActive ? "fill" : "regular"} />Inicio</>}</NavLink>
          <NavLink to="/tarjetas">{({ isActive }) => <><CreditCard weight={isActive ? "fill" : "regular"} />Tarjetas</>}</NavLink>
          <NavLink to="/nuevo" className="mas-grande" aria-label="Agregar movimiento"><span className="circulo"><Plus size={26} weight="bold" /></span></NavLink>
          <NavLink to="/suscripciones">{({ isActive }) => <><Repeat weight={isActive ? "fill" : "regular"} />Suscripciones</>}</NavLink>
          <NavLink to="/msi">{({ isActive }) => <><CalendarDots weight={isActive ? "fill" : "regular"} />Meses</>}</NavLink>
          <hr className="solo-escritorio" />
          <NavLink to="/movimientos" className="solo-escritorio">{({ isActive }) => <><Receipt weight={isActive ? "fill" : "regular"} />Movimientos</>}</NavLink>
          <NavLink to="/analisis" className="solo-escritorio">{({ isActive }) => <><ChartBar weight={isActive ? "fill" : "regular"} />Análisis</>}</NavLink>
          <NavLink to="/revisar" className="solo-escritorio">{({ isActive }) => <><CheckCircle weight={isActive ? "fill" : "regular"} />Revisar estado</>}</NavLink>
          <NavLink to="/cobros" className="solo-escritorio">{({ isActive }) => <><HandCoins weight={isActive ? "fill" : "regular"} />Cobros</>}</NavLink>
          <NavLink to="/mas" className="solo-escritorio">{({ isActive }) => <><GearSix weight={isActive ? "fill" : "regular"} />Más y ajustes{pendientes > 0 && <span className="cuenta-pendientes num">{pendientes}</span>}</>}</NavLink>
        </div>
      </nav>
    </>
  );
}

// Cada apertura del formulario empieza limpia (evita que "+" herede los datos de un movimiento que estabas editando)
function FormularioNuevo() {
  const loc = useLocation();
  return <Formulario key={loc.key + loc.pathname + loc.search} />;
}
