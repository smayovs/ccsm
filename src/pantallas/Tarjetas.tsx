import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Cargando } from "../ui";
import { Eye, EyeSlash } from "../phosphor";
import { diasEntre, errorTexto, fechaCorta, fmt, hoyISO } from "../util";
import { cargarCobros, totalHoy, type Persona } from "../cobros";
import { guardarCache, leerCache } from "../cache";
import { marcarPagado, type Corte } from "../cortes";
import { masPlazo, porRevisar, repartir } from "../corteInicio";

// Lo que la pestaña usa de resumen_tarjeta de cada tarjeta
type Det = {
  saldo: number; limite: number | null; ultimo_corte?: string; proximo_corte?: string; fecha_pago?: string; fecha_pago_siguiente?: string; cortes?: (Corte & { total: number })[];
  periodo_contado?: number; periodo_devoluciones?: number; mensualidades_proximo?: number; suscripciones_proximo?: number;
};

const n = (x: unknown) => Number(x ?? 0);
const enDias = (f: string) => {
  const d = diasEntre(hoyISO(), f);
  return d === 0 ? "hoy" : d === 1 ? "mañana" : d < 0 ? `venció hace ${-d} ${d === -1 ? "día" : "días"}` : `en ${d} días`;
};

// Inicio partido por el corte: de un lado lo que toca pagar, del otro lo que ya está al corriente. Cada tarjeta está de un solo lado
// y al marcarla pagada cruza. En el teléfono el corte es horizontal; en computadora queda de pie, como en la moneda de la marca.
export default function Tarjetas({ pendientes = 0 }: { pendientes?: number }) {
  const { uid, cuentas, aviso, oculto, setOculto } = useApp();
  const [det, setDet] = useState<Record<string, Det> | null>(() => leerCache(uid, "resumen-tarjetas"));
  const [personas, setPersonas] = useState<Record<string, Persona> | null>(null); // null: no se sabe (cargando o sin conexión)
  const [fallo, setFallo] = useState(false);
  const campo = useRef<HTMLElement>(null);
  const cargar = useCallback(async () => {
    const { data, error } = await sb.rpc("resumen_tarjetas");
    if (error || !data) return setFallo(true);
    setFallo(false); setDet(data as Record<string, Det>);
    guardarCache(uid, "resumen-tarjetas", data);
  }, [uid]);
  const reintentar = useCallback(() => {
    cargar().catch(() => setFallo(true));
    cargarCobros().then((c) => setPersonas(c.personas), () => {});
  }, [cargar]);
  useEffect(reintentar, [reintentar]);

  if (!det) return <><Cabeza titulo="Tarjetas" />{fallo ? <p className="error" role="alert">No se pudieron cargar tus tarjetas. Revisa tu conexión.</p> : <Cargando />}</>;

  const tarjetas = cuentas.filter((c) => c.tipo === "credito" && c.activa && (c.propietario_id === uid || !c.propietario_id) && det[c.id]).map((c) => {
    const d = det[c.id];
    return { c, d, llevas: Math.max(0, n(d.periodo_contado) + n(d.mensualidades_proximo) + n(d.suscripciones_proximo) - n(d.periodo_devoluciones)),
      deuda: Math.max(0, -n(d.saldo)), limite: n(d.limite) };
  });
  const { porPagar, alCorriente } = repartir(tarjetas);
  const suma = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
  const totalPagar = suma(porPagar, (x) => n(x.k.total));
  const totalDeben = personas && totalHoy(personas);
  const revisar = porRevisar(tarjetas);
  const conLimite = tarjetas.filter((t) => t.limite > 0);
  // Qué tanto del total de estos cortes falta: en computadora mueve el corte hacia la izquierda conforme pagas
  const yaPagado = suma(alCorriente, (x) => n(x.pagado?.total));
  const parte = totalPagar > 0 ? totalPagar / (totalPagar + yaPagado) : 0;
  const plazo = masPlazo(tarjetas, hoyISO());
  const total = fmt(totalPagar, false);

  // La casilla responde al instante; si no se puede guardar, regresa como estaba
  async function pagar(cuenta: string, nombre: string, mes: string, si: boolean) {
    const alto = campo.current?.offsetHeight;
    const poner = (v: boolean) => setDet((x) => x && ({ ...x, [cuenta]: { ...x[cuenta], cortes: x[cuenta].cortes?.map((k) => (k.mes === mes ? { ...k, pagado: v } : k)) } }));
    poner(si);
    if (alto) requestAnimationFrame(() => encoger(campo.current, alto));
    const { error } = await marcarPagado(cuenta, mes, si);
    if (error) { poner(!si); return aviso("No se pudo guardar: " + errorTexto(error)); }
    aviso(si ? `${nombre} pagada` : `${nombre} sin pagar`, si ? () => pagar(cuenta, nombre, mes, false) : undefined);
    cargar();
  }
  const llevas = (t: (typeof tarjetas)[number]) => t.d.proximo_corte ? `Llevas ${fmt(t.llevas, false)}, corta el ${fechaCorta(t.d.proximo_corte)}` : "Sin día de corte";

  return (
    <div className="corte corte-inicio" data-vacio={!porPagar.length || undefined} style={{ "--x": `${50 + parte * 11}%` } as React.CSSProperties}>
      <section className="corte-pagar" ref={campo} aria-label="Por pagar">
        <Cabeza titulo="Tarjetas" accion={
          <button className="boton-icono" onClick={() => setOculto(!oculto)} aria-label={oculto ? "Mostrar montos" : "Ocultar montos"} aria-pressed={oculto}>{oculto ? <EyeSlash size={22} /> : <Eye size={22} />}</button>} />
        {fallo && <div className="corte-aviso" role="alert"><span>No se pudo actualizar: ves lo último guardado.</span><button className="boton chico" onClick={reintentar}>Reintentar</button></div>}
        {pendientes > 0 && <Link className="corte-aviso" to="/pendientes"><b>{pendientes} {pendientes === 1 ? "cargo" : "cargos"} por clasificar</b><span aria-hidden="true">›</span></Link>}
        {tarjetas.length > 0 && <>
          <p>{porPagar.length ? "Por pagar para no generar intereses" : "Todo pagado"}</p>
          <p className="corte-cifra" style={{ "--n": total.length } as React.CSSProperties}>{total}</p>
        </>}
        {revisar.length > 0 && <Link className="corte-aviso corte-revisar" to={`/revisar/${revisar[0].c.id}`}>
          <b>{revisar.length === 1 ? `Revisa el corte de ${revisar[0].c.nombre} antes de pagar` : `${revisar.length} cortes por revisar antes de pagar`}</b><span aria-hidden="true">›</span></Link>}
        {porPagar.length > 0 && <div className="corte-filas">
          {porPagar.map(({ t, k, ultimo }) => {
            const d = k.fecha_pago ? diasEntre(hoyISO(), k.fecha_pago) : null;
            return (
              <div key={t.c.id + k.mes} className="corte-fila">
                <label className="corte-casilla"><input type="checkbox" checked={false} aria-label={`Marcar ${t.c.nombre} como pagada, corte del ${fechaCorta(k.fin)}`} onChange={() => pagar(t.c.id, t.c.nombre, k.mes, true)} /></label>
                <Link to={`/cuenta/${t.c.id}`}>
                  <span className="cuerpo">
                    <b>{t.c.nombre}</b>
                    <span className={d !== null && d <= 3 ? "pronto" : undefined}>{k.fecha_pago ? d! < 0 ? `${fechaCorta(k.fecha_pago)}, ${enDias(k.fecha_pago)}` : `Paga el ${fechaCorta(k.fecha_pago)}, ${enDias(k.fecha_pago)}` : `Corte del ${fechaCorta(k.fin)}`}</span>
                    <span>{ultimo ? llevas(t) : `Corte anterior, del ${fechaCorta(k.fin)}`}</span>
                  </span>
                  <strong>{fmt(k.total, false)}</strong>
                </Link>
              </div>
            );
          })}
        </div>}
        {tarjetas.length > 0 && <div className="corte-trio">
          <Link to="/cobros">Te deben<b>{totalDeben === null ? "—" : fmt(totalDeben, false)}</b></Link>
          <p>Debes en total<b>{fmt(suma(tarjetas, (t) => t.deuda), false)}</b></p>
          {conLimite.length > 0 && <p>Disponible<b>{fmt(suma(conLimite, (t) => t.limite - t.deuda), false)}</b></p>}
        </div>}
      </section>
      <section className="corte-listo" aria-label="Al corriente">
        {tarjetas.length === 0 ? <>
          <h2>Agrega tu primera tarjeta</h2>
          <p>Con su día de corte verás qué pagar, cuándo y cuánto llevas.</p>
          <Link className="boton" to="/ajustes/tarjeta-nueva">Agregar tarjeta</Link>
        </> : <>
          <h2>{alCorriente.length ? "Al corriente" : "Aún no pagas ninguna"}</h2>
          {alCorriente.length > 0 && <div className="corte-filas">
            {alCorriente.map(({ t, pagado }) => (
              <div key={t.c.id} className="corte-fila">
                {pagado ? <label className="corte-casilla"><input type="checkbox" checked aria-label={`${t.c.nombre} pagada, corte del ${fechaCorta(pagado.fin)}. Quitar la marca`} onChange={() => pagar(t.c.id, t.c.nombre, pagado.mes, false)} /></label>
                  : <span className="corte-casilla" aria-hidden="true" />}
                <Link to={`/cuenta/${t.c.id}`}><span className="cuerpo"><b>{t.c.nombre}</b><span>{llevas(t)}</span></span></Link>
              </div>
            ))}
          </div>}
          <div className="corte-pie">
            <p>Llevas para los próximos cortes</p>
            <p className="corte-media">{fmt(suma(tarjetas, (t) => t.llevas), false)}</p>
            {plazo && plazo.dias > 0 && <p>Si compras hoy con {plazo.t.c.nombre}, pagas el {fechaCorta(plazo.fecha)}: es la que da más días ({plazo.dias}).</p>}
            <p className="corte-enlaces"><Link to="/analisis">Lo que ya viene</Link><Link to="/ajustes/tarjeta-nueva">Agregar tarjeta</Link></p>
          </div>
        </>}
      </section>
    </div>
  );
}

// En el teléfono, el campo se encoge (o crece) hasta su nuevo tamaño al marcar una tarjeta
function encoger(e: HTMLElement | null, antes: number) {
  const raiz = document.documentElement;
  if (!e || matchMedia("(min-width: 1024px), (prefers-reduced-motion: reduce)").matches || raiz.dataset.movimiento === "reducido") return;
  e.animate([{ height: `${antes}px` }, { height: `${e.offsetHeight}px` }], { duration: 320, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
}
