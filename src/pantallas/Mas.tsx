import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza } from "../ui";
import { BellRinging, CalendarDots, CaretRight, CheckCircle, CreditCard, DeviceMobile, DownloadSimple, MagicWand, Palette, Receipt, Repeat, Tag, Tray, Users, type Icon } from "../phosphor";
import { descargar } from "../util";
import { SELECT_MOV, textoCategoria } from "./Movimientos";

type Opcion = { to: string; t: string; d: string; I: Icon; insignia?: number };

// Opciones agrupadas por lo que vas a hacer. Las de seguimiento llevan ícono rosa; los ajustes, gris.
const grupos = (pendientes: number): { t: string; gris?: boolean; items: Opcion[] }[] => [
  { t: "Revisar", items: [
    { to: "/pendientes", t: "Pendientes", d: "Cargos que entraron sin clasificar", I: Tray, insignia: pendientes },
    { to: "/revisar", t: "Revisar corte", d: "Cuadra cada corte con el estado de cuenta del banco", I: CheckCircle },
    { to: "/movimientos", t: "Movimientos", d: "Todos los cargos, con búsqueda y filtros", I: Receipt },
  ] },
  { t: "Cargos fijos", items: [
    { to: "/suscripciones", t: "Suscripciones", d: "Lo que se cobra solo y en qué tarjeta", I: Repeat },
    { to: "/msi", t: "Meses sin intereses", d: "Cuánto falta de cada compra y cuándo termina", I: CalendarDots },
  ] },
  { t: "Organizar", gris: true, items: [
    { to: "/ajustes/cuentas", t: "Mis tarjetas", d: "Corte, fecha de pago, límite y orden", I: CreditCard },
    { to: "/ajustes/categorias", t: "Categorías", d: "Nombres, iconos y subcategorías", I: Tag },
    { to: "/ajustes/familiares", t: "Personas", d: "A quién le compras o prestas con tus tarjetas", I: Users },
  ] },
  { t: "Registro automático", gris: true, items: [
    { to: "/ajustes/reglas", t: "Reglas de Apple Pay", d: "Comercio → categoría", I: MagicWand },
    { to: "/ajustes/llaves", t: "Atajos del iPhone", d: "Llave personal y dirección del atajo", I: DeviceMobile },
  ] },
];

export default function Mas({ pendientes = 0 }: { pendientes?: number }) {
  const { uid, yo } = useApp();
  async function exportar() {
    const { data } = await sb.from("movimientos").select(SELECT_MOV).eq("creado_por", uid).order("fecha");
    const filas = [["Fecha", "Tipo", "Monto", "Cuenta", "Cuenta destino", "Categoría", "Descripción", "MSI", "Familiar", "Parte de tu pareja", "Origen"]];
    for (const m of data ?? []) {
      const parte = (m.repartos ?? []).reduce((s: number, r: any) => s + Number(r.monto), 0);
      filas.push([m.fecha, m.tipo, m.monto, m.cuenta?.nombre ?? "", m.destino?.nombre ?? "", textoCategoria(m), m.descripcion ?? m.comercio ?? "",
        m.meses_msi ?? "", m.familiar?.nombre ?? "", parte || "", m.origen]);
    }
    const csv = filas.map((f) => f.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    descargar(`ccsm-movimientos-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }
  const fila = (o: Opcion, gris?: boolean) => (
    <>
      <span className={"ico" + (gris ? " gris" : "")} aria-hidden="true"><o.I size={20} /></span>
      <div className="cuerpo"><div className="titulo">{o.t}</div><div className="detalle">{o.d}</div></div>
      {!!o.insignia && <span className="insignia" aria-label={`${o.insignia} por revisar`}>{o.insignia}</span>}
      <CaretRight size={16} className="flecha" aria-hidden="true" />
    </>
  );
  return (
    <>
      <Cabeza titulo="Más" />
      <Link className="perfil-tarjeta" to="/ajustes/perfil">
        <span className={"avatar r-" + (yo?.color ?? "gris")} aria-hidden="true">{(yo?.nombre ?? "?").trim().charAt(0).toUpperCase()}</span>
        <div className="cuerpo">
          <div className="nombre">{yo?.nombre}</div>
          <div className="detalle">Perfil y sesión</div>
        </div>
        <CaretRight size={16} className="flecha" aria-hidden="true" />
      </Link>
      {grupos(pendientes).map((g) => (
        <section key={g.t} className="menu-grupo">
          <h2>{g.t}</h2>
          <div className="lista">
            {g.items.map((o) => <Link className="fila" to={o.to} key={o.to}>{fila(o, g.gris)}</Link>)}
          </div>
        </section>
      ))}
      <section className="menu-grupo">
        <h2>App</h2>
        <div className="lista">
          <Link className="fila" to="/ajustes/apariencia">{fila({ to: "", t: "Apariencia", d: "Colores, modo oscuro y tamaño de letra", I: Palette }, true)}</Link>
          <Link className="fila" to="/ajustes/notificaciones">{fila({ to: "", t: "Notificaciones", d: "Pagos, cortes, suscripciones y cobros", I: BellRinging }, true)}</Link>
          <button className="fila" onClick={exportar}>{fila({ to: "", t: "Descargar mis movimientos", d: "Archivo CSV para Excel o Google Sheets", I: DownloadSimple }, true)}</button>
        </div>
      </section>
      <p className="nota texto-centro mt-24">Versión {__VERSION__} UTC</p>
    </>
  );
}
