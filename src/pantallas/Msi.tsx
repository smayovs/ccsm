import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Cabeza, Cargando, Seccion } from "../ui";
import { CalendarDots, Handshake } from "../phosphor";
import { useApp } from "../contexto";
import { fmt, mesCorto, mesISO, nombreMes } from "../util";
import { liberaciones } from "../analisis";
import { cargarMsi, CompraMsi, personasMsi, proyeccionMsi } from "../msi";

// Compras a meses partidas por el corte: de un lado lo que debes, del otro cuándo te liberas
export default function Msi() {
  const [cargada, setCargada] = useState<CompraMsi[] | null>(null); // null: todavía no se sabe
  const [fallo, setFallo] = useState(false);
  const [verLiquidadas, setVerLiquidadas] = useState(false);
  const { cuentas } = useApp();
  const tarjetas = cuentas.filter((c) => c.tipo === "credito" && c.activa);
  const cargar = useCallback(() => { setFallo(false); cargarMsi().then(setCargada, () => setFallo(true)); }, []);
  useEffect(cargar, [cargar]);

  const lista = cargada ?? [];
  const mes = mesISO();
  const activas = lista.filter((x) => x.estado === "Activa");
  const debes = activas.reduce((s, x) => s + x.por_facturar, 0);
  const teDeben = activas.reduce((s, x) => s + x.por_facturar * x.fraccionOtros, 0);
  const proy = proyeccionMsi(lista, mes, 24).filter((p, i) => i < 12 || p.total > 0.004);
  const max = Math.max(1, ...proy.map((p) => p.total));
  const personas = personasMsi(lista, mes);
  const visibles = verLiquidadas ? lista : activas;
  const libera = liberaciones(lista);
  const ultimo = libera[libera.length - 1];
  const cifra = fmt(debes, false);

  return (
    <>
      <div className="corte corte-detalle corte-analisis" data-pagada={(cargada && !activas.length) || undefined} style={{ "--x": "58%" } as React.CSSProperties}>
        <section className="corte-pagar" aria-label="Lo que debes a meses">
          <Cabeza titulo="Meses sin intereses" volver />
          {fallo && <div className="corte-aviso" role="alert"><span>No se pudieron cargar tus compras a meses. Revisa tu conexión.</span><button className="boton chico" onClick={cargar}>Reintentar</button></div>}
          {!cargada ? !fallo && <Cargando /> : <>
            <p>{activas.length ? "Debes en compras a meses" : "No debes nada a meses"}</p>
            <p className="corte-cifra" style={{ "--n": cifra.length } as React.CSSProperties}>{cifra}</p>
            {activas.length > 0 && <p>{teDeben > 0.5 ? <>De eso te deben <b>{fmt(teDeben, false)}</b>; a ti te tocan <b>{fmt(debes - teDeben, false)}</b>.</> : "Todo es tuyo: no hay partes de otras personas."}</p>}
          </>}
        </section>
        <section className="corte-listo" aria-label="Cuándo terminas">
          {cargada && (ultimo ? <>
            <h2>Terminas en</h2>
            <p className="corte-media">{nombreMes(ultimo.mes)}</p>
            <p>{activas.length} {activas.length === 1 ? "compra activa" : "compras activas"}. Este mes pagas {fmt(proy[0]?.total ?? 0, false)}.</p>
            <dl className="corte-suma">
              {libera.slice(0, 3).map((x) => <div key={x.mes}><dt>Después de {nombreMes(x.mes)}</dt><dd>−{fmt(x.monto, false)} al mes</dd></div>)}
            </dl>
          </> : <p>Al registrar un gasto, abre «Más opciones» y elige los meses para que aparezca aquí.</p>)}
        </section>
      </div>
      {lista.length > 0 && <div className="corte-abajo">
      {/* En computadora: los meses y las personas a la izquierda, las compras a la derecha */}
      <div className="columnas-2">
      <div>
      <Seccion titulo="Mes a mes" ayuda="Cada mensualidad cuenta en el mes de corte de su tarjeta">
        <div className="lista tabla-msi">
          <div className="tm-fila tm-cabeza"><span>Mes</span><span /><span>Pagas</span><span>Te deben</span></div>
          {proy.map((p) => (
            <div key={p.mes} className="tm-fila">
              <span className="sub capitalizar">{mesCorto(p.mes)}</span>
              <div className="barra doble" aria-hidden="true">
                <span style={{ width: `${((p.total - p.otros) / max) * 100}%` }} />
                <span className="otros" style={{ width: `${(p.otros / max) * 100}%` }} />
              </div>
              <span className="num">{fmt(p.total, false)}</span>
              <span className={"num" + (p.otros > 0.5 ? " positivo" : " tenue")}>{p.otros > 0.5 ? fmt(p.otros, false) : "—"}</span>
            </div>
          ))}
        </div>
        <p className="nota"><i className="punto-serie" /> Tu parte <i className="punto-serie otros ml-10" /> Parte de otros</p>
      </Seccion>
      {personas.length > 0 && (
        <Seccion titulo="Quién te debe" contador={personas.length} ayuda="Su parte de las mensualidades que faltan; lo que ya te pagaron se ve en Cobros">
          <div className="lista">
            {personas.map((p) => (
              <Link key={p.clave} className="fila" to="/cobros">
                <span className="ico cuenta-ahorro" aria-hidden="true"><Handshake size={20} /></span>
                <div className="cuerpo">
                  <div className="titulo">{p.persona}</div>
                  <div className="detalle">{fmt(p.mensual)} este mes · {p.compras} {p.compras === 1 ? "compra" : "compras"}{p.completo ? " · alguna se cobra completa" : ""}</div>
                </div>
                <div className="monto positivo">{fmt(p.falta)}<small>falta</small></div>
              </Link>
            ))}
          </div>
        </Seccion>
      )}
      </div>
      <Seccion titulo="Compras" contador={visibles.length} accion={lista.length > activas.length
        ? <button className="enlace-chico boton-texto" onClick={() => setVerLiquidadas(!verLiquidadas)}>{verLiquidadas ? "Solo activas" : "Ver liquidadas"}</button> : undefined}>
        <div className="lista">
          {visibles.length === 0 && <div className="vacio">Ya liquidaste todas tus compras a meses.</div>}
          {visibles.map((x) => (
            <Link className="fila" key={x.movimiento_id} to={`/editar/${x.movimiento_id}`}>
              <span className="ico" aria-hidden="true"><CalendarDots size={20} /></span>
              <div className="cuerpo">
                <div className="titulo">{x.descripcion || "Compra"}</div>
                <div className="detalle entero">
                  {x.partes.map((p) => <span key={p.clave} className="etiq">{p.persona}{x.fraccionOtros < 0.999 ? ` ${fmt(p.parte, false)}` : ""}</span>)}
                  {x.cuenta} · {x.facturadas} de {x.meses} · termina {mesCorto(x.ultimo_mes)}
                </div>
                <div className="barra"><span style={{ width: `${(x.facturadas / x.meses) * 100}%` }} /></div>
              </div>
              <div className="monto">{fmt(x.mensualidad)}<small>{x.estado === "Activa" ? `faltan ${fmt(x.por_facturar, false)}` : "liquidada"}</small></div>
            </Link>
          ))}
        </div>
      </Seccion>
      </div>
      {tarjetas.length > 0 && (
        <div className="aviso bloque mt-24">
          <span><b>¿No te cuadra una tarjeta?</b> Revisa su corte contra tu estado de cuenta:</span>
          <div className="chips mt-8 mb-0">
            {tarjetas.map((t) => <Link key={t.id} className="boton chico claro" to={`/revisar/${t.id}`}>{t.nombre}</Link>)}
          </div>
        </div>
      )}
      </div>}
    </>
  );
}
