import { Link } from "react-router-dom";
import { useApp } from "../contexto";
import { Cabeza } from "../ui";
import { BellRinging, CalendarDots, CaretRight, CheckCircle, CreditCard, DeviceMobile, DownloadSimple, MagicWand, Palette, Receipt, Repeat, Tag, Tray, Users, type Icon } from "../phosphor";

type Opcion = { to: string; t: string; d: string; I: Icon };

// Opciones agrupadas por lo que vas a hacer. Lo que espera algo de ti (cargos por clasificar) va hasta arriba, en el color de lo pendiente.
const GRUPOS: { t: string; items: Opcion[] }[] = [
  { t: "Revisar", items: [
    { to: "/pendientes", t: "Pendientes", d: "Cargos que entraron sin clasificar", I: Tray },
    { to: "/revisar", t: "Revisar corte", d: "Cuadra cada corte con el estado de cuenta del banco", I: CheckCircle },
    { to: "/movimientos", t: "Movimientos", d: "Todos los cargos, con búsqueda y filtros", I: Receipt },
  ] },
  { t: "Cargos fijos", items: [
    { to: "/suscripciones", t: "Suscripciones", d: "Lo que se cobra solo y en qué tarjeta", I: Repeat },
    { to: "/msi", t: "Meses sin intereses", d: "Cuánto falta de cada compra y cuándo termina", I: CalendarDots },
  ] },
  { t: "Organizar", items: [
    { to: "/ajustes/cuentas", t: "Mis tarjetas", d: "Corte, fecha de pago, límite y orden", I: CreditCard },
    { to: "/ajustes/categorias", t: "Categorías", d: "Nombres, iconos y subcategorías", I: Tag },
    { to: "/ajustes/familiares", t: "Personas", d: "A quién le compras o prestas con tus tarjetas", I: Users },
  ] },
  { t: "Registro automático", items: [
    { to: "/ajustes/reglas", t: "Reglas de Apple Pay", d: "Comercio → categoría", I: MagicWand },
    { to: "/ajustes/llaves", t: "Atajos del iPhone", d: "Llave personal y dirección del atajo", I: DeviceMobile },
  ] },
  { t: "App", items: [
    { to: "/ajustes/apariencia", t: "Apariencia", d: "Colores, modo oscuro y tamaño de letra", I: Palette },
    { to: "/ajustes/notificaciones", t: "Notificaciones", d: "Pagos, cortes, suscripciones y cobros", I: BellRinging },
    { to: "/ajustes/historial", t: "Tu historial", d: "Descárgalo en CSV o borra lo que ya no necesitas", I: DownloadSimple },
  ] },
];

export default function Mas({ pendientes = 0 }: { pendientes?: number }) {
  const { yo } = useApp();
  const fila = (o: Opcion) => (
    <Link className="fila" to={o.to} key={o.to}>
      <span className="ico" aria-hidden="true"><o.I size={20} /></span>
      <div className="cuerpo"><div className="titulo">{o.t}</div><div className="detalle entero">{o.d}</div></div>
      <CaretRight size={16} className="flecha" aria-hidden="true" />
    </Link>
  );
  return (
    <div className="sin-cajas mas">
      <Cabeza titulo="Más" />
      {pendientes > 0 && (
        <Link className="mas-pendientes" to="/pendientes">
          <span><b>{pendientes}</b> {pendientes === 1 ? "cargo por clasificar" : "cargos por clasificar"}</span><CaretRight size={20} aria-hidden="true" />
        </Link>
      )}
      <Link className="fila mas-perfil" to="/ajustes/perfil">
        <span className="avatar" aria-hidden="true">{(yo?.nombre ?? "?").trim().charAt(0).toUpperCase()}</span>
        <div className="cuerpo"><div className="titulo">{yo?.nombre}</div><div className="detalle">Perfil y sesión</div></div>
        <CaretRight size={16} className="flecha" aria-hidden="true" />
      </Link>
      <div className="mas-grupos">
        {GRUPOS.map((g) => <section key={g.t}><h2>{g.t}</h2>{g.items.map(fila)}</section>)}
      </div>
      <p className="nota">Versión {__VERSION__} UTC</p>
    </div>
  );
}
