import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Campo, Cargando, Segmentos } from "../ui";
import { conDia, errorTexto, fechaCorta, fechaCorte, fmt, hoyISO, masDias, mensualidadEn, mesISO, montoMensualidad, sumarMes } from "../util";
import { lineaMov, SELECT_MOV, textoCategoria, type Mov } from "./Movimientos";
import { CalendarDots, FilePdf, PencilSimple, Plus } from "../phosphor";

type Det = { ultimo_corte?: string; proximo_corte?: string; dia_corte: number | null };
type Verif = { movimiento_id: string; monto: number; fecha: string };
// Una línea del estado de cuenta: un cargo o abono, o la mensualidad de una compra a meses en este corte
type Linea = { mov: Mov; fecha: string; monto: number; entra: boolean; msiK?: number };

const igual = (a: number, b: number) => Math.abs(a - b) < 0.005;

// Revisar estado de cuenta: los cargos, abonos y mensualidades de un corte, cada uno con su casilla para palomearlo
// cuando lo encuentras en el estado de cuenta del banco. Lo palomeado se guarda (verificaciones) y lo ve todo el hogar;
// si después cambias el monto o la fecha del movimiento, vuelve a pedirse.
export default function RevisarEstado() {
  const { id: idRuta } = useParams();
  const { cuentas, uid, otros, yo, aviso, recargar } = useApp();
  const nav = useNavigate();
  const tarjetas = cuentas.filter((c) => c.tipo === "credito" && c.activa && c.dia_corte && (c.propietario_id === uid || !c.propietario_id));
  const id = idRuta && tarjetas.some((t) => t.id === idRuta) ? idRuta : tarjetas[0]?.id ?? "";
  const tarjeta = tarjetas.find((t) => t.id === id);
  const nombres = useMemo(() => Object.fromEntries([...otros, ...(yo ? [yo] : [])].map((m) => [m.user_id, m.nombre])), [otros, yo]);

  const movidos = tarjeta?.cortes;
  const [d, setD] = useState<Det | null>(null);
  // Mes del corte que se revisa; al abrir, el último que ya cerró (el del último estado de cuenta)
  const [mesFin, setMesFin] = useState<string | null>(null);
  // Ajustar el periodo: "ini" es su primer día (el día después del corte anterior) y "fecha" el corte; el corte puede
  // aplicar solo a este mes o desde aquí en adelante (cambia el día de corte)
  const [ajuste, setAjuste] = useState<{ ini: string; fecha: string; alcance: "uno" | "siguientes" } | null>(null);
  const [guardandoCorte, setGuardandoCorte] = useState(false);
  const [version, setVersion] = useState(0);
  const [movs, setMovs] = useState<Mov[] | null>(null);
  const [comprasMsi, setComprasMsi] = useState<Mov[]>([]);
  const [verifs, setVerifs] = useState<Record<string, Verif>>({});
  const [orden, setOrden] = useState<"asc" | "desc">("asc");
  const [ver, setVer] = useState<"todos" | "pendientes">("todos");
  const [pdf, setPdf] = useState<{ url: string; nombre: string } | null>(null);
  const [fallo, setFallo] = useState("");

  useEffect(() => { setMesFin(null); setD(null); setFallo(""); setAjuste(null); }, [id]);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  useEffect(() => {
    if (!id) return;
    sb.rpc("detalle_cuenta", { p_cuenta: id }).then(({ data, error }) => {
      if (error) return setFallo(errorTexto(error));
      setD(data as Det);
      setMesFin((m) => m ?? ((data as Det).ultimo_corte ? mesISO((data as Det).ultimo_corte!) : null));
    });
  }, [id, version]);
  useEffect(() => {
    if (!id) return;
    sb.from("movimientos").select(SELECT_MOV).eq("tipo", "gasto").eq("cuenta_id", id).not("meses_msi", "is", null)
      .then(({ data }) => setComprasMsi(data ?? []));
  }, [id]);

  // Periodo (ini, fin]: entre dos cortes, con su fecha real si alguno se movió
  const periodo = useMemo(() => {
    if (!d?.dia_corte || !mesFin) return null;
    return { ini: fechaCorte(d.dia_corte, sumarMes(mesFin, -1), movidos), fin: fechaCorte(d.dia_corte, mesFin, movidos) };
  }, [d, mesFin, movidos]);

  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    setMovs(null);
    Promise.all([
      sb.from("movimientos").select(SELECT_MOV).or(`cuenta_id.eq.${id},cuenta_destino_id.eq.${id}`)
        .gt("fecha", periodo.ini).lte("fecha", periodo.fin).order("fecha").order("created_at"),
      sb.from("verificaciones").select("movimiento_id, monto, fecha").eq("cuenta_id", id).eq("corte", periodo.fin),
    ]).then(([m, v]) => {
      if (!vigente) return;
      if (m.error) return setFallo(errorTexto(m.error));
      setMovs(m.data ?? []);
      setVerifs(Object.fromEntries(((v.data ?? []) as Verif[]).map((x) => [x.movimiento_id, x])));
    });
    return () => { vigente = false; };
  }, [id, periodo]);

  if (!tarjetas.length) return (<><Cabeza titulo="Revisar estado de cuenta" volver /><p className="vacio">Aún no tienes tarjetas de crédito con día de corte.</p></>);
  if (fallo && !d) return (<><Cabeza titulo="Revisar estado de cuenta" volver /><p className="error" role="alert">{fallo}</p></>);

  // Las compras a meses no se listan como cargo completo: en su lugar va la mensualidad que factura este corte
  const lineas: Linea[] = (movs ?? [])
    .filter((m) => m.origen !== "Saldo inicial" && m.tipo !== "liquidacion" && !(m.tipo === "gasto" && m.meses_msi))
    .map((m) => ({ mov: m, fecha: m.fecha, monto: Number(m.monto), entra: m.cuenta_destino_id === id || ["ingreso", "reembolso"].includes(m.tipo) }));
  const mensualidades: Linea[] = periodo && d?.dia_corte ? comprasMsi.flatMap((x) => {
    if (x.fecha > periodo.fin) return [];
    const k = mensualidadEn(x.fecha, mesISO(periodo.fin), d.dia_corte!, movidos);
    return k >= 1 && k <= x.meses_msi ? [{ mov: x, fecha: x.fecha, monto: montoMensualidad(Number(x.monto), x.meses_msi, k), entra: false, msiK: k }] : [];
  }) : [];

  // Palomeado solo si sigue igual a como se palomeó
  const estado = (l: Linea): "si" | "no" | "cambio" => {
    const v = verifs[l.mov.id];
    if (!v) return "no";
    return igual(Number(v.monto), l.monto) && v.fecha === l.fecha ? "si" : "cambio";
  };
  const todas = [...lineas, ...mensualidades];
  const hechas = todas.filter((l) => estado(l) === "si").length;
  const suma = (ls: Linea[]) => ls.reduce((s, l) => s + l.monto, 0);
  const cargos = lineas.filter((l) => !l.entra), abonos = lineas.filter((l) => l.entra);

  async function palomear(l: Linea) {
    if (!periodo) return;
    const quitar = estado(l) === "si";
    const antes = verifs;
    const nuevo = { ...verifs };
    if (quitar) delete nuevo[l.mov.id]; else nuevo[l.mov.id] = { movimiento_id: l.mov.id, monto: l.monto, fecha: l.fecha };
    setVerifs(nuevo);
    const { error } = quitar
      ? await sb.from("verificaciones").delete().eq("movimiento_id", l.mov.id).eq("corte", periodo.fin)
      : await sb.from("verificaciones").upsert({ cuenta_id: id, movimiento_id: l.mov.id, corte: periodo.fin, monto: l.monto, fecha: l.fecha },
          { onConflict: "movimiento_id,corte" });
    if (error) { setVerifs(antes); aviso("No se pudo guardar: " + errorTexto(error)); }
  }

  // El periodo empieza el día después del corte anterior, que debe quedar en el mes anterior; el corte, en su mes
  const mesAnt = mesFin ? sumarMes(mesFin, -1) : "";
  const errorPeriodo = !ajuste || !mesFin ? "" : !ajuste.ini || !ajuste.fecha ? "Elige las dos fechas."
    : mesISO(masDias(ajuste.ini, -1)) !== mesAnt ? "El periodo debe empezar después de un corte del mes anterior."
    : mesISO(ajuste.fecha) !== mesFin ? "La fecha de corte debe quedar en el mismo mes."
    : ajuste.ini > ajuste.fecha ? "El inicio debe ser antes del corte." : "";

  async function guardarCorte() {
    if (!ajuste || !periodo || !d?.dia_corte || !mesFin || errorPeriodo) return;
    setGuardandoCorte(true);
    const dia = Number(ajuste.fecha.slice(8, 10));
    const corteAnt = masDias(ajuste.ini, -1);
    // El inicio mueve el corte anterior (solo ese mes)
    const r0 = corteAnt !== periodo.ini ? await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesAnt, p_fecha: corteAnt }) : { error: null };
    // Desde aquí en adelante: cambia el día de corte (los cortes anteriores conservan su fecha) y este corte queda en la fecha elegida
    const r1 = r0.error ? r0 : ajuste.alcance === "siguientes" ? await sb.rpc("cambiar_dia_corte", { p_cuenta: id, p_dia: dia, p_desde: mesFin }) : { error: null };
    const r2 = r1.error ? r1 : await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesFin, p_fecha: ajuste.fecha });
    setGuardandoCorte(false);
    if (r2.error) { await recargar(); setVersion((v) => v + 1); return aviso("No se pudo cambiar: " + errorTexto(r2.error)); }
    aviso(ajuste.alcance === "siguientes" ? `Ahora corta el día ${dia}` : `Periodo del ${fechaCorta(ajuste.ini)} al ${fechaCorta(ajuste.fecha)} guardado`);
    setAjuste(null);
    await recargar();
    setVersion((v) => v + 1);
  }
  async function volverARegla() {
    if (!mesFin || !periodo || !d?.dia_corte) return;
    const r1 = periodo.ini !== conDia(mesAnt, d.dia_corte) ? await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesAnt, p_fecha: null }) : { error: null };
    const { error } = r1.error ? r1 : await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesFin, p_fecha: null });
    if (error) return aviso("No se pudo cambiar: " + errorTexto(error));
    aviso(`El periodo vuelve a cortar el día ${d.dia_corte}`);
    setAjuste(null);
    await recargar();
    setVersion((v) => v + 1);
  }

  const ordenar = (ls: Linea[]) => [...ls]
    .filter((l) => ver === "todos" || estado(l) !== "si")
    .sort((a, b) => (orden === "asc" ? a.fecha.localeCompare(b.fecha) : b.fecha.localeCompare(a.fecha)));

  const lista = (ls: Linea[], vacio: string) => {
    const fs = ordenar(ls);
    return (
      <div className="lista">
        {fs.length === 0 && <div className="vacio">{movs === null ? "Cargando…" : ls.length ? "Todo está palomeado." : vacio}</div>}
        {fs.map((l) => {
          const e = estado(l);
          const t = lineaMov(l.mov, uid, nombres);
          const cat = textoCategoria(l.mov);
          return (
            <div className={"fila revisar-fila" + (e === "si" ? " hecha" : "")} key={l.mov.id}>
              <label className="revisar-check">
                <input type="checkbox" checked={e === "si"} onChange={() => palomear(l)} />
                <span className="cuerpo">
                  <span className="titulo">{t.titulo}</span>
                  <span className="detalle">
                    {l.msiK && <span className="etiq">{l.msiK} de {l.mov.meses_msi}</span>}
                    {e === "cambio" && <span className="etiq ambar">Cambió, revísalo</span>}
                    {fechaCorta(l.fecha)}{l.msiK ? ` · compra de ${fmt(l.mov.monto)}` : cat ? ` · ${cat}` : t.detalle ? ` · ${t.detalle}` : ""}
                  </span>
                </span>
                <span className={"monto" + (l.entra ? " positivo" : "")}>{l.entra ? "+" : ""}{fmt(l.monto)}</span>
              </label>
              <Link className="boton-icono chico" to={`/editar/${l.mov.id}`} aria-label={`Editar ${t.titulo}`}><PencilSimple size={18} /></Link>
            </div>
          );
        })}
      </div>
    );
  };

  const elegirPdf = (f: File | undefined) => {
    if (!f) return;
    if (pdf) URL.revokeObjectURL(pdf.url);
    setPdf({ url: URL.createObjectURL(f), nombre: f.name });
  };
  // El cargo que falta se registra con una fecha dentro del periodo y se palomea al guardarlo
  const fechaFalta = periodo ? (hoyISO() < periodo.fin ? hoyISO() : periodo.fin) : hoyISO();

  return (
    <div className={"revisar" + (pdf ? " con-pdf" : "")}>
      <div className="revisar-lista">
        <Cabeza titulo="Revisar estado de cuenta" volver />
        {tarjetas.length > 1 && (
          <div className="filtros-desliza mb-12">
            <Segmentos etiqueta="Tarjeta" opciones={tarjetas.map((t) => ({ v: t.id, t: t.nombre }))} valor={id}
              onCambio={(v) => nav(`/revisar/${v}`, { replace: true })} />
          </div>
        )}
        {!d || !periodo || !mesFin ? <Cargando /> : (<>
          <div className="selector-mes">
            <button onClick={() => { setMesFin(sumarMes(mesFin, -1)); setAjuste(null); }} disabled={!!d.ultimo_corte && mesFin <= sumarMes(mesISO(d.ultimo_corte), -36)} aria-label="Corte anterior">‹</button>
            <span>{periodo.fin > hoyISO() ? `Periodo abierto · corta el ${fechaCorta(periodo.fin)}` : `Corte del ${fechaCorta(periodo.fin)}`}</span>
            <button onClick={() => { setMesFin(sumarMes(mesFin, 1)); setAjuste(null); }} disabled={!d.proximo_corte || mesFin >= mesISO(d.proximo_corte)} aria-label="Corte siguiente">›</button>
          </div>
          <div className="flex-entre revisar-corte">
            <p className="nota mt-0">
              {tarjeta?.nombre} · del {fechaCorta(masDias(periodo.ini, 1))} al {fechaCorta(periodo.fin)}
              {(periodo.fin !== conDia(mesFin, d.dia_corte!) || periodo.ini !== conDia(mesAnt, d.dia_corte!)) && <> · <span className="etiq ambar">Periodo ajustado</span></>}
            </p>
            {!ajuste && <button className="enlace-chico" onClick={() => setAjuste({ ini: masDias(periodo.ini, 1), fecha: periodo.fin, alcance: "uno" })}>
              <CalendarDots size={16} aria-hidden="true" /> Cambiar periodo</button>}
          </div>
          {ajuste && (
            <section className="revisar-avance" aria-label="Cambiar periodo">
              <div className="dos">
                <Campo etiqueta="Desde">
                  <input type="date" value={ajuste.ini} min={masDias(mesAnt, 1)} max={mesFin} onChange={(e) => setAjuste({ ...ajuste, ini: e.target.value })} />
                </Campo>
                <Campo etiqueta="Hasta (fecha de corte)">
                  <input type="date" value={ajuste.fecha} min={mesFin} max={conDia(mesFin, 31)} onChange={(e) => setAjuste({ ...ajuste, fecha: e.target.value })} />
                </Campo>
              </div>
              <p className="nota mt-0">Como viene en tu estado de cuenta. Normalmente corta el día {d.dia_corte}; el inicio es el día después del corte anterior.</p>
              <Segmentos etiqueta="A qué cortes aplica la fecha de corte" valor={ajuste.alcance} onCambio={(alcance) => setAjuste({ ...ajuste, alcance })}
                opciones={[{ v: "uno", t: "Solo este corte" }, { v: "siguientes", t: "Este y los siguientes" }]} />
              <p className="nota">{ajuste.alcance === "uno"
                ? "Por un fin de semana o festivo: los demás cortes siguen el día de siempre."
                : `La tarjeta pasará a cortar el día ${Number(ajuste.fecha.slice(8, 10)) || "—"}. Los cortes anteriores no cambian.`}
                {ajuste.ini && masDias(ajuste.ini, -1) !== periodo.ini && !errorPeriodo && ` El corte anterior queda el ${fechaCorta(masDias(ajuste.ini, -1))}.`}
                {" "}Las palomitas de este corte se conservan.</p>
              {errorPeriodo && <p className="error" role="alert">{errorPeriodo}</p>}
              <div className="acciones mt-12">
                <button className="boton" disabled={guardandoCorte || !!errorPeriodo} onClick={guardarCorte}>{guardandoCorte ? "Guardando…" : "Guardar"}</button>
                <button className="boton claro" onClick={() => setAjuste(null)}>Cancelar</button>
              </div>
              {(periodo.fin !== conDia(mesFin, d.dia_corte!) || periodo.ini !== conDia(mesAnt, d.dia_corte!)) && (
                <p className="nota"><button className="enlace-chico" onClick={volverARegla}>Regresar el periodo al día {d.dia_corte}</button></p>
              )}
            </section>
          )}

          <section className="revisar-avance" aria-label="Avance de la revisión">
            <div className="flex-entre">
              <b>{hechas === todas.length && todas.length ? "Todo verificado" : `${hechas} de ${todas.length} verificados`}</b>
              <label className="enlace-chico revisar-pdf-boton">
                <FilePdf size={18} aria-hidden="true" /> {pdf ? "Cambiar PDF" : "Abrir PDF del banco"}
                <input type="file" accept="application/pdf" hidden onChange={(e) => { elegirPdf(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            </div>
            <div className="barra"><span style={{ width: `${todas.length ? (hechas / todas.length) * 100 : 0}%` }} /></div>
            <div className="comp-total mt-12">
              <div><div className="k">Cargos</div><div className="v num">{fmt(suma(cargos))}</div></div>
              <div><div className="k">Mensualidades</div><div className="v num">{fmt(suma(mensualidades))}</div></div>
              <div><div className="k">Pagos y abonos</div><div className="v num positivo">{fmt(suma(abonos))}</div></div>
            </div>
            {pdf && <a className="enlace-chico solo-movil" href={pdf.url} target="_blank" rel="noreferrer">Ver {pdf.nombre}</a>}
          </section>

          <div className="revisar-controles">
            <Segmentos etiqueta="Orden" valor={orden} onCambio={setOrden} opciones={[{ v: "asc", t: "Más antiguos" }, { v: "desc", t: "Más recientes" }]} />
            <Segmentos etiqueta="Mostrar" valor={ver} onCambio={setVer} opciones={[{ v: "todos", t: "Todos" }, { v: "pendientes", t: "Por verificar" }]} />
          </div>

          <h2>Cargos y abonos <span className="contador">{lineas.length}</span></h2>
          {lista(lineas, "Sin cargos en este periodo.")}
          <Link className="boton claro ancho mt-12" to={`/nuevo?cuenta=${id}&fecha=${fechaFalta}&verificar=${periodo.fin}`}>
            <Plus size={18} aria-hidden="true" /> Agregar cargo que falta
          </Link>

          <h2>Meses sin intereses <span className="contador">{mensualidades.length}</span></h2>
          {lista(mensualidades, "Sin mensualidades en este corte.")}
          <p className="nota">Cada compra a meses aparece con la mensualidad que cobra este corte. Si cambias el monto o la fecha de algo ya palomeado, vuelve a pedirse.</p>
        </>)}
      </div>
      {pdf ? (
        <aside className="revisar-visor" aria-label="Estado de cuenta en PDF">
          <div className="flex-entre revisar-visor-cabeza">
            <span className="sub">{pdf.nombre}</span>
            <button className="enlace-chico" onClick={() => setPdf(null)}>Cerrar</button>
          </div>
          <iframe src={pdf.url} title="Estado de cuenta" />
        </aside>
      ) : (
        // En pantallas anchas el lugar del PDF queda listo: se abre con el botón o arrastrando el archivo
        <label className="revisar-visor sin-pdf" onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f?.type === "application/pdf") elegirPdf(f); }}>
          <FilePdf size={40} aria-hidden="true" />
          <b>Abre aquí el PDF del banco</b>
          <span className="nota">Haz clic o arrástralo para revisarlo junto a tus movimientos. No se sube a ningún lado.</span>
          <input type="file" accept="application/pdf" hidden onChange={(e) => { elegirPdf(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      )}
    </div>
  );
}

