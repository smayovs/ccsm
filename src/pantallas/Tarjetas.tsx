import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Cargando, Seccion } from "../ui";
import { CaretRight, Eye, EyeSlash, Plus } from "../phosphor";
import { IconoCuenta } from "../iconos";
import { diasEntre, errorTexto, fechaCorta, fmt, hoyISO, mesISO, nombreMes } from "../util";
import { cargarCobros, cuentasDelCorte, type Persona } from "../cobros";
import { guardarCache, leerCache } from "../cache";
import { marcarPagado, type Corte, type MesPorVenir } from "../cortes";

// Lo que la pestaña usa de resumen_tarjeta de cada tarjeta
type Det = {
  saldo: number; limite: number | null; ultimo_corte?: string; proximo_corte?: string; cortes?: (Corte & { total: number })[]; porvenir?: MesPorVenir[];
  periodo_contado?: number; periodo_devoluciones?: number; mensualidades_proximo?: number; suscripciones_proximo?: number;
};

const n = (x: unknown) => Number(x ?? 0);
const enDias = (f: string) => {
  const d = diasEntre(hoyISO(), f);
  return d === 0 ? "hoy" : d === 1 ? "mañana" : d < 0 ? `venció hace ${-d} ${d === -1 ? "día" : "días"}` : `en ${d} días`;
};

// Pestaña Tarjetas: qué pagar y cuándo, con su casilla de pagada; cómo va el periodo abierto y lo que ya viene en los próximos cortes
export default function Tarjetas({ pendientes = 0 }: { pendientes?: number }) {
  const { uid, cuentas, familiares, aviso, oculto, setOculto } = useApp();
  const [det, setDet] = useState<Record<string, Det> | null>(() => leerCache(uid, "resumen-tarjetas"));
  const [personas, setPersonas] = useState<Record<string, Persona>>({});
  const [fallo, setFallo] = useState(false);
  const cargar = useCallback(async () => {
    const { data, error } = await sb.rpc("resumen_tarjetas");
    if (error || !data) return setFallo(true);
    setFallo(false); setDet(data as Record<string, Det>);
    guardarCache(uid, "resumen-tarjetas", data);
  }, [uid]);
  useEffect(() => {
    cargar().catch(() => setFallo(true));
    cargarCobros().then((c) => setPersonas(c.personas), () => {});
  }, [cargar]);

  if (!det) return <><Cabeza titulo="Tarjetas" />{fallo ? <p className="error" role="alert">No se pudieron cargar tus tarjetas. Revisa tu conexión.</p> : <Cargando />}</>;

  const tarjetas = cuentas.filter((c) => c.tipo === "credito" && c.activa && (c.propietario_id === uid || !c.propietario_id) && det[c.id]).map((c) => {
    const d = det[c.id];
    const llevas = Math.max(0, n(d.periodo_contado) + n(d.mensualidades_proximo) + n(d.suscripciones_proximo) - n(d.periodo_devoluciones));
    const deAbierto = d.proximo_corte ? cuentasDelCorte(personas, c.id, mesISO(d.proximo_corte)) : [];
    return { c, d, llevas, deudaTotal: Math.max(0, -n(d.saldo)), limite: n(d.limite),
      otrosAbierto: deAbierto.reduce((a, x) => a + x.total, 0), quienes: deAbierto.map((x) => familiares.find((f) => f.id === x.id)?.nombre ?? "Otra persona") };
  });
  // Un renglón por corte: los que faltan de pagar (también los de meses anteriores) y el último de cada tarjeta ya pagado
  const cortes = tarjetas.flatMap((t) => (t.d.cortes ?? []).filter((k) => n(k.total) > 0.5).map((k) => ({
    c: t.c, k, deben: cuentasDelCorte(personas, t.c.id, k.mes).reduce((a, x) => a + x.falta, 0) })))
    .sort((a, b) => (a.k.fecha_pago ?? "").localeCompare(b.k.fecha_pago ?? ""));
  const porPagar = cortes.filter((x) => !x.k.pagado), pagadas = cortes.filter((x) => x.k.pagado);
  const abiertos = tarjetas.filter((t) => t.d.proximo_corte).sort((a, b) => a.d.proximo_corte!.localeCompare(b.d.proximo_corte!));
  const totalPagar = porPagar.reduce((a, x) => a + n(x.k.total), 0);
  const totalDeben = porPagar.reduce((a, x) => a + x.deben, 0);
  const deuda = tarjetas.reduce((a, t) => a + t.deudaTotal, 0);
  const conLimite = tarjetas.filter((t) => t.limite > 0);
  const disponible = conLimite.reduce((a, t) => a + t.limite - t.deudaTotal, 0);
  // Lo comprometido por mes de corte, sumando todas las tarjetas
  const porMes: Record<string, { compras: number; mensualidades: number; suscripciones: number }> = {};
  for (const t of tarjetas) for (const p of t.d.porvenir ?? []) {
    const m = (porMes[p.mes] ??= { compras: 0, mensualidades: 0, suscripciones: 0 });
    m.compras += n(p.compras); m.mensualidades += n(p.mensualidades); m.suscripciones += n(p.suscripciones);
  }
  const proximos = Object.entries(porMes).map(([mes, m]) => ({ mes, ...m, total: m.compras + m.mensualidades + m.suscripciones })).sort((a, b) => a.mes.localeCompare(b.mes)).slice(0, 6);
  const mayor = Math.max(1, ...proximos.map((p) => p.total));

  // La casilla responde al instante; si no se puede guardar, regresa como estaba
  async function pagar(cuenta: string, nombre: string, mes: string, si: boolean) {
    const antes = det;
    setDet((x) => x && ({ ...x, [cuenta]: { ...x[cuenta], cortes: x[cuenta].cortes?.map((k) => (k.mes === mes ? { ...k, pagado: si } : k)) } }));
    const { error } = await marcarPagado(cuenta, mes, si);
    if (error) { setDet(antes); return aviso("No se pudo guardar: " + errorTexto(error)); }
    aviso(si ? `${nombre} pagada` : `${nombre} sin pagar`);
    cargar();
  }
  const filaCorte = ({ c, k, deben }: (typeof cortes)[number]) => {
    const d = k.fecha_pago ? diasEntre(hoyISO(), k.fecha_pago) : null;
    return (
      <div key={c.id + k.mes} className={"fila" + (k.pagado ? " pagada" : "")}>
        <label className="casilla-pagada"><input type="checkbox" checked={k.pagado} aria-label={`${c.nombre} pagada, corte del ${fechaCorta(k.fin)}`} onChange={(e) => pagar(c.id, c.nombre, k.mes, e.target.checked)} /></label>
        <Link className="fila-enlace" to={`/cuenta/${c.id}`}>
          <div className="cuerpo">
            <div className="titulo">{c.nombre}</div>
            <div className="detalle">{k.pagado ? <span className="etiq verde">Pagada</span>
              : k.fecha_pago && <span className={"etiq" + (d! <= 3 ? " roja" : "")}>{d! < 0 ? enDias(k.fecha_pago) : `Paga ${enDias(k.fecha_pago)}`} · {fechaCorta(k.fecha_pago)}</span>}</div>
            {!k.pagado && deben > 0.5 && <div className="detalle">Te deben <b className="positivo">{fmt(deben, false)}</b></div>}
          </div>
          <div className="monto">{fmt(k.total, false)}<small>corte {fechaCorta(k.fin)}</small></div>
          <CaretRight size={16} className="flecha" aria-hidden="true" />
        </Link>
      </div>
    );
  };

  return (
    <>
      <Cabeza titulo="Tarjetas" accion={<div className="flex gap-8">
        <button className="boton-icono" onClick={() => setOculto(!oculto)} aria-label={oculto ? "Mostrar montos" : "Ocultar montos"} aria-pressed={oculto}>{oculto ? <EyeSlash size={22} /> : <Eye size={22} />}</button>
        <Link to="/ajustes/tarjeta-nueva" className="boton-icono acento" aria-label="Agregar tarjeta"><Plus size={22} /></Link>
      </div>} />
      {fallo && <div className="aviso rojo mt-0 mb-14" role="alert"><span>No se pudo actualizar: ves lo último guardado.</span><button className="boton chico" onClick={() => cargar()}>Reintentar</button></div>}
      <section className="tablero" aria-label="Resumen de tus tarjetas">
        <div className="etiqueta">Por pagar para no generar intereses</div>
        <div className="cifra">{fmt(totalPagar, false)}</div>
        <div className="sub">{porPagar.length ? <>{porPagar[0].k.fecha_pago && porPagar[0].k.fecha_pago < hoyISO() ? "Sin marcar" : "La próxima"}: <b>{porPagar[0].c.nombre}</b>{porPagar[0].k.fecha_pago && <> {enDias(porPagar[0].k.fecha_pago)} ({fechaCorta(porPagar[0].k.fecha_pago)})</>}</> : "Todas tus tarjetas están pagadas."}</div>
        <div className="tablero-trio">
          <div><div className="k">Te deben de esos cortes</div><div className="v pos">{fmt(totalDeben, false)}</div></div>
          <div><div className="k">Debes en total</div><div className="v">{fmt(deuda, false)}</div></div>
          <div><div className="k">Disponible</div><div className="v">{conLimite.length ? fmt(disponible, false) : "—"}</div></div>
        </div>
      </section>

      {pendientes > 0 && (
        <Link className="aviso" to="/pendientes"><span><strong>{pendientes} {pendientes === 1 ? "cargo" : "cargos"} por clasificar</strong></span></Link>
      )}

      {/* En computadora: lo que toca pagar y los periodos abiertos lado a lado */}
      <div className="columnas-2">
      <div>
      {porPagar.length > 0 && (
        <Seccion titulo="Por pagar" contador={porPagar.length} ayuda="Marca la casilla cuando pagues la tarjeta">
          <div className="lista">{porPagar.map(filaCorte)}</div>
        </Seccion>
      )}
      {pagadas.length > 0 && (
        <Seccion titulo="Pagadas" contador={pagadas.length} ayuda="El último corte de cada una">
          <div className="lista">{pagadas.map(filaCorte)}</div>
        </Seccion>
      )}
      {proximos.some((p) => p.total > 0) && (
        <Seccion titulo="Próximos cortes" ayuda="Lo que ya tienes comprometido, por mes de corte">
          <div className="lista">
            {proximos.map((p) => (
              <div className="fila" key={p.mes}>
                <div className="cuerpo">
                  <div className="titulo">{nombreMes(p.mes)}</div>
                  <div className="detalle entero">{[p.compras > 0.5 && `Compras ${fmt(p.compras, false)}`, p.mensualidades > 0.5 && `Meses ${fmt(p.mensualidades, false)}`, p.suscripciones > 0.5 && `Suscripciones ${fmt(p.suscripciones, false)}`].filter(Boolean).join(" · ") || "Nada todavía"}</div>
                  <div className="barra"><span style={{ width: `${Math.max(0, p.total / mayor) * 100}%` }} /></div>
                </div>
                <div className="monto">{fmt(p.total, false)}</div>
              </div>
            ))}
          </div>
        </Seccion>
      )}
      </div>

      <Seccion titulo="Periodos abiertos" ayuda="Lo que llevas en cada tarjeta para su próximo corte, de la que cierra antes a la que cierra después">
        <div className="lista">
          {abiertos.length === 0 && <div className="vacio">Agrega tus tarjetas con su día de corte para ver sus periodos. <Link to="/ajustes/tarjeta-nueva">Agregar tarjeta</Link></div>}
          {abiertos.map((t) => {
            const d = diasEntre(hoyISO(), t.d.proximo_corte!);
            return (
              <Link key={t.c.id} className="fila" to={`/cuenta/${t.c.id}`}>
                <IconoCuenta tipo="credito" conjunta={!t.c.propietario_id} />
                <div className="cuerpo">
                  <div className="titulo">{t.c.nombre}</div>
                  <div className="detalle"><span className={"etiq" + (d <= 3 ? " roja" : "")}>Corta {enDias(t.d.proximo_corte!)} · {fechaCorta(t.d.proximo_corte!)}</span></div>
                  <div className="detalle">{t.otrosAbierto > 0.5 ? <>De otros <b className="positivo">{fmt(t.otrosAbierto, false)}</b> · {t.quienes.join(", ")}</> : "Todo es tuyo"}</div>
                  {t.limite > 0 && <div className="barra"><span className={t.deudaTotal / t.limite > 0.8 ? "alerta" : ""} style={{ width: `${Math.min(100, (t.deudaTotal / t.limite) * 100)}%` }} /></div>}
                </div>
                <div className="monto">{fmt(t.llevas, false)}<small>llevas</small></div>
                <CaretRight size={16} className="flecha" aria-hidden="true" />
              </Link>
            );
          })}
        </div>
        <p className="nota">«Llevas» suma las compras de contado, las mensualidades y las suscripciones de este corte, menos devoluciones. La barra es cuánto usas del límite.</p>
      </Seccion>
      </div>
    </>
  );
}
