import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Campo, Cargando, NoCargo, Segmentos, SelectorCategoria } from "../ui";
import { errorTexto, fmt, hoyISO, limpiarMonto } from "../util";
import { IconoCategoria } from "../iconos";
import { CaretDown, CaretRight } from "../phosphor";
import { guardarCache, leerCache } from "../cache";
import { guardarBorrador, leerBorrador, quitarBorrador, tarjetaPropuesta } from "../borrador";
import { SELECT_MOV } from "./Movimientos";
import { facturadas, fechaParaPago, ultimoCorte } from "../ajustes/saldosTarjeta";

// En una tarjeta solo entran cargos y devoluciones. La devolución se guarda como "ingreso" y resta del corte de su fecha.
type Tipo = "gasto" | "ingreso";

export default function Formulario() {
  const { id } = useParams();
  const [qs] = useSearchParams();
  const nav = useNavigate();
  const { uid, cuentas, categorias, familiares, aviso } = useApp();
  const activas = cuentas.filter((c) => c.activa);
  const estado = useLocation().state as { tarjeta?: string } | null;
  // Lo que habías escrito y no guardaste. Un enlace que ya trae los datos del gasto no lo usa
  const conDatos = ["monto", "desc", "fecha", "familiar"].some((k) => qs.has(k));
  const [b] = useState(() => (id || conDatos ? null : leerBorrador(uid)));

  const [cargado, setCargado] = useState(!id);
  const [tipo, setTipo] = useState<Tipo>(b?.tipo ?? "gasto");
  const [monto, setMonto] = useState(b?.monto ?? limpiarMonto(qs.get("monto") ?? ""));
  const [fecha, setFecha] = useState(b?.fecha ?? (/^\d{4}-\d{2}-\d{2}$/.test(qs.get("fecha") ?? "") ? qs.get("fecha")! : hoyISO()));
  const [cuenta, setCuenta] = useState(() => tarjetaPropuesta(activas, qs.get("cuenta"), b?.cuenta, estado?.tarjeta, leerCache<string>(uid, "ultima-tarjeta")));
  const [categoria, setCategoria] = useState<string | null>(b?.categoria ?? null);
  const [descripcion, setDescripcion] = useState(b?.descripcion ?? qs.get("desc") ?? "");
  const [familiar, setFamiliar] = useState(b?.familiar ?? qs.get("familiar") ?? "");
  const [meses, setMeses] = useState(b?.meses ?? "");
  const [seleccion, setSeleccion] = useState<string[]>(b?.seleccion ?? []);
  const [modoDiv, setModoDiv] = useState<"iguales" | "montos">(b?.modoDiv ?? "iguales");
  const [conmigo, setConmigo] = useState(b?.conmigo ?? true);
  const [montosDiv, setMontosDiv] = useState<Record<string, string>>(b?.montosDiv ?? {});
  const [cobroCompleto, setCobroCompleto] = useState<"mes" | "completo">(b?.cobroCompleto ?? "mes");
  const [revisar, setRevisar] = useState(false);
  // Cargo aplazado: compras hoy y el banco lo cobra en una fecha posterior
  const [aplazado, setAplazado] = useState(b?.aplazado ?? false);
  const [fechaCobro, setFechaCobro] = useState(b?.fechaCobro ?? "");
  // Gasto nuevo que también se da de alta como suscripción (se cobra cada mes o cada tantos meses)
  const [esSuscripcion, setEsSuscripcion] = useState(b?.esSuscripcion ?? false);
  const [frecuencia, setFrecuencia] = useState(b?.frecuencia ?? 1);
  // Categorías que más usas (de tus últimos movimientos) como botones de un toque; el resto en "Más categorías"
  const [frecuentes, setFrecuentes] = useState<string[]>([]);
  const [todasCats, setTodasCats] = useState(false);
  // Opciones poco frecuentes (para quién, dividir, meses, aplazado) plegadas
  const [masOpciones, setMasOpciones] = useState(false);
  // Compras a meses que ya empezaron a cobrarse: «pago N de M» del estado de cuenta
  const [nPago, setNPago] = useState(b?.nPago ?? "");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [confirmarBorrar, setConfirmarBorrar] = useState(false);

  useEffect(() => {
    if (id || conDatos) return;
    guardarBorrador(uid, { tipo, monto, fecha, cuenta, categoria, descripcion, familiar, meses, seleccion, modoDiv, conmigo, montosDiv, cobroCompleto,
      aplazado, fechaCobro, esSuscripcion, frecuencia, nPago });
  }, [id, conDatos, uid, tipo, monto, fecha, cuenta, categoria, descripcion, familiar, meses, seleccion, modoDiv, conmigo, montosDiv, cobroCompleto,
    aplazado, fechaCobro, esSuscripcion, frecuencia, nPago]);
  const empezarDeNuevo = () => { quitarBorrador(uid); nav("/nuevo", { replace: true, state: { tarjeta: cuenta } }); };

  // Si el movimiento no carga, no se abre el formulario: guardarlo vacío encimaría el original
  const [fallo, setFallo] = useState<"" | "red" | "no-esta">("");
  const cargar = () => {
    if (!id) return;
    setFallo("");
    sb.from("movimientos").select(SELECT_MOV).eq("id", id).maybeSingle().then(({ data: m, error }) => {
      if (error || !m) return setFallo(error ? "red" : "no-esta");
      setTipo(m.tipo === "gasto" ? "gasto" : "ingreso"); setMonto(String(m.monto)); setFecha(m.fecha); setCuenta(m.cuenta_id ?? "");
      setCategoria(m.categoria_id); setDescripcion(m.descripcion ?? m.comercio ?? "");
      setFamiliar(m.familiar_id ?? (m.partes?.length ? "__dividir" : ""));
      if (m.partes?.length) {
        setSeleccion(m.partes.map((x: any) => x.familiar_id)); setModoDiv("montos");
        setMontosDiv(Object.fromEntries(m.partes.map((x: any) => [x.familiar_id, String(x.monto)])));
      } setMeses(m.meses_msi ? String(m.meses_msi) : ""); setCobroCompleto(m.cobro_completo ? "completo" : "mes"); setRevisar(m.revisar);
      if (m.tipo === "gasto" && (m.fecha_compra || m.fecha > hoyISO())) { setAplazado(true); setFechaCobro(m.fecha); setFecha(m.fecha_compra ?? m.fecha); }
      setCargado(true);
    });
  };
  useEffect(cargar, [id, uid]);

  useEffect(() => {
    if (tipo !== "gasto") return;
    sb.from("movimientos").select("categoria_id").eq("creado_por", uid).eq("tipo", tipo).not("categoria_id", "is", null)
      .order("fecha", { ascending: false }).limit(200).then(({ data }) => {
        const n: Record<string, number> = {};
        for (const x of data ?? []) n[x.categoria_id] = (n[x.categoria_id] ?? 0) + 1;
        setFrecuentes(Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k]) => k)
          .filter((k) => categorias.some((c) => c.id === k && !c.archivada)).slice(0, 8));
      });
  }, [tipo, uid, categorias]);

  const montoNum = Number(String(monto).replace(/[^\d.]/g, ""));
  const dividir = familiar === "__dividir";
  const familiarReal = dividir ? "" : familiar;
  const cuota = Math.floor((montoNum / Math.max(1, seleccion.length + (conmigo ? 1 : 0))) * 100) / 100;
  const partes = dividir ? seleccion.map((f) => ({ familiar_id: f, monto: modoDiv === "iguales" ? cuota : Number(montosDiv[f] || 0) })) : [];
  const sumaPartes = partes.reduce((a, x) => a + x.monto, 0);
  const cuentaSel = cuentas.find((c) => c.id === cuenta);
  const esAplazado = tipo === "gasto" && cuentaSel?.tipo === "credito" && aplazado && !!fechaCobro;
  // Una compra a meses de un corte que ya cerró permite corregir su «pago N de M»
  const antesDelInicio = !!cuentaSel?.dia_corte && fecha <= ultimoCorte(cuentaSel.dia_corte, hoyISO(), cuentaSel.cortes);
  const msiPrevia = !esAplazado && tipo === "gasto" && Number(meses) > 1 && cuentaSel?.tipo === "credito" && !!cuentaSel.dia_corte && antesDelInicio;
  const nCalc = msiPrevia ? facturadas(fecha, cuentaSel!.dia_corte!, Number(meses), hoyISO(), cuentaSel!.cortes) : 0;
  const nEfectivo = nPago !== "" ? Math.min(Number(nPago), Number(meses)) : nCalc;
  const tuParte = Math.round((montoNum - sumaPartes) * 100) / 100;

  const opcionesActivas = !!familiar || Number(meses) > 1 || aplazado || msiPrevia || esSuscripcion;
  const conSuscripcion = !id && tipo === "gasto" && esSuscripcion && !(Number(meses) > 1);
  const verOpciones = masOpciones || opcionesActivas;
  // La categoría elegida se ve como botón aunque no esté entre las frecuentes
  const chipsCats = categoria && !frecuentes.includes(categoria) ? [categoria, ...frecuentes.slice(0, 7)] : frecuentes;
  const nombreCat = (cid: string) => { const c = categorias.find((x) => x.id === cid); return c?.padre_id ? c.nombre : (c?.nombre ?? "").replace(/^Hogar: /, ""); };
  const iconoCat = (cid: string) => { const c = categorias.find((x) => x.id === cid); const p = c?.padre_id ? categorias.find((x) => x.id === c.padre_id) : c; return { nombre: p?.nombre ?? "", icono: p?.icono ?? null }; };
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!(montoNum > 0)) return setError("Escribe un monto mayor a cero.");
    if (!cuenta) return setError("Elige la tarjeta.");
    if (tipo === "gasto" && aplazado && cuentaSel?.tipo === "credito" && !(fechaCobro > fecha)) return setError("La fecha en que se cobra debe ser posterior a la fecha de compra.");
    if (conSuscripcion && !descripcion.trim()) return setError("Escribe el nombre del servicio en la descripción (por ejemplo Netflix).");
    if (tipo === "gasto" && dividir) {
      if (!seleccion.length) return setError("Elige con quién se divide el gasto.");
      if (partes.some((x) => !(x.monto > 0))) return setError("Escribe la parte de cada persona.");
      if (sumaPartes > montoNum + 0.01) return setError("Las partes suman más que el gasto.");
    }
    setOcupado(true);
    const fila: any = {
      tipo, monto: montoNum, fecha, cuenta_id: cuenta,
      cuenta_destino_id: null, categoria_id: categoria,
      descripcion: descripcion.trim() || (tipo === "ingreso" ? "Devolución" : null),
      familiar_id: tipo === "gasto" ? (familiarReal || null) : null,
      meses_msi: tipo === "gasto" && Number(meses) > 1 ? Number(meses) : null,
      cobro_completo: tipo === "gasto" && Number(meses) > 1 && (!!familiarReal || dividir) && cobroCompleto === "completo",
      revisar: false,
      en_saldo_inicial: false, sumar_a_saldo: false,
      fecha_compra: null,
    };
    // Cargo aplazado: el movimiento vive en la fecha en que el banco lo cobra; hasta entonces no suma a la deuda
    if (esAplazado) Object.assign(fila, { fecha: fechaCobro, fecha_compra: fecha });
    const conPartes = tipo === "gasto" && dividir;
    // Si tu estado de cuenta dice otro número de pago, la fecha se ajusta para que las mensualidades cuadren con tu corte
    if (msiPrevia && nPago !== "" && nEfectivo !== nCalc) fila.fecha = fechaParaPago(cuentaSel!.dia_corte!, nEfectivo);
    if (!id) fila.origen = "App";
    // Todo en un solo paso en la base de datos: o se guarda completo o no se guarda nada
    const { error } = await sb.rpc("guardar_movimiento", {
      p_id: id ?? null, p_mov: fila, p_partes: conPartes ? partes : null, p_reparto: null, p_ajuste_saldo: null,
    });
    if (error) { setOcupado(false); return setError(errorTexto(error)); }
    if (!id) { if (!conDatos) quitarBorrador(uid); guardarCache(uid, "ultima-tarjeta", cuenta); }
    if (conSuscripcion) {
      // El gasto ya quedó; la suscripción usa su descripción como servicio, así los siguientes cargos se reconocen solos
      const { error: e2 } = await sb.rpc("guardar_suscripcion", { p_id: null, p_partes: null, p_fila: {
        servicio: descripcion.trim(), monto: montoNum, frecuencia_meses: frecuencia, cuenta_id: cuenta || null, categoria_id: categoria,
        fecha_referencia: fila.fecha, palabra_clave: null, activa: true, propietario_id: uid,
      } });
      if (e2) { setOcupado(false); aviso("El gasto se guardó, pero no la suscripción"); return nav("/suscripciones"); }
    }
    setOcupado(false);
    aviso(id ? "Cambios guardados" : conSuscripcion ? "Gasto y suscripción guardados" : "Movimiento guardado");
    nav(-1);
  }

  async function borrar() {
    setOcupado(true);
    const { error } = await sb.from("movimientos").delete().eq("id", id!);
    setOcupado(false);
    if (error) return setError(errorTexto(error));
    aviso("Movimiento borrado"); nav(-1);
  }

  if (!cargado) return (
    <>
      <Cabeza titulo="Editar movimiento" volver />
      {fallo === "red" ? <NoCargo onReintentar={cargar}>No se pudo cargar este movimiento. Revisa tu conexión.</NoCargo>
        : fallo ? <div className="aviso mt-0" role="alert">Este movimiento ya no existe.</div> : <Cargando />}
    </>
  );

  return (
    <>
      <form onSubmit={guardar}>
      {/* El monto va en el color de su lado: un gasto suma a lo que pagas; una devolución lo baja */}
      <section className="monto-campo" data-devolucion={tipo === "ingreso" || undefined}>
        <Cabeza titulo={id ? "Editar movimiento" : "Nuevo movimiento"} volver />
        {/* El pago de una tarjeta no se registra: se marca con su casilla en Tarjetas */}
        <Segmentos etiqueta="Tipo" valor={tipo} onCambio={(v) => { setTipo(v); if (v === "ingreso") setCategoria(null); }} opciones={[{ v: "gasto", t: "Gasto" }, { v: "ingreso", t: "Devolución" }]} />
        <label className="monto-entrada" style={{ "--n": Math.max(monto.length, 4) + 1 } as React.CSSProperties}>
          <span className="solo-lector">Monto</span><span aria-hidden="true">$</span>
          <input inputMode="decimal" placeholder="0" value={monto} onChange={(e) => setMonto(limpiarMonto(e.target.value))} autoFocus={!id} />
        </label>
      </section>
        {b && <div className="aviso mt-0 mb-14"><span>Es lo que habías escrito sin guardar. <button type="button" className="enlace" onClick={empezarDeNuevo}>Empezar de nuevo</button></span></div>}
        {revisar && <div className="aviso rojo mt-0 mb-14">Este movimiento entró sin clasificar. Revisa la tarjeta y la categoría.</div>}
        {tipo === "ingreso" && <p className="nota mt-0 mb-14">Lo que el banco o la tienda te regresó a la tarjeta: resta del corte de su fecha. El pago de la tarjeta no va aquí; márcalo con su casilla en Tarjetas.</p>}
        <div className="dos">
          <Campo etiqueta="Tarjeta">
            <select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
              <option value="">Elige…</option>
              {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Fecha"><input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></Campo>
        </div>

        {tipo === "gasto" && (
          <>
            {chipsCats.length > 0 && (
              <>
                <div className="campo mb-6"><span>Categoría</span></div>
                <div className="cats-rapidas" role="radiogroup" aria-label="Categorías que más usas">
                  {chipsCats.map((cid) => (
                    <button type="button" key={cid} role="radio" aria-checked={categoria === cid} onClick={() => setCategoria(categoria === cid ? null : cid)}>
                      <IconoCategoria nombre={iconoCat(cid).nombre} icono={iconoCat(cid).icono} tam={18} />
                      <span>{nombreCat(cid)}</span>
                    </button>
                  ))}
                </div>
                <button type="button" className="enlace-chico boton-texto mb-14" aria-expanded={todasCats} onClick={() => setTodasCats(!todasCats)}>
                  {todasCats ? "Ocultar categorías" : "Más categorías"}
                </button>
              </>
            )}
            {(todasCats || chipsCats.length === 0) && (
              <SelectorCategoria cats={categorias} tipo={tipo} valor={categoria} onCambio={setCategoria} uid={uid} />
            )}
          </>
        )}

        <Campo etiqueta="Descripción"><input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder={tipo === "gasto" ? "Comercio o nota" : ""} /></Campo>

        {tipo === "gasto" && (
          <>
            <button type="button" className="mas-opciones-boton" aria-expanded={verOpciones} disabled={opcionesActivas} onClick={() => setMasOpciones(!masOpciones)}>
              {verOpciones ? <CaretDown size={16} aria-hidden="true" /> : <CaretRight size={16} aria-hidden="true" />}
              <span>Más opciones</span><span className="sub">Para quién, dividir, meses sin intereses{cuentaSel?.tipo === "credito" ? ", aplazado" : ""}{id ? "" : ", suscripción"}</span>
            </button>
            {verOpciones && (
              <div className="mas-opciones">
            <div className="dos">
              <Campo etiqueta="¿Para quién?" ayuda="Lo de otras personas se carga a tu tarjeta igual, no cuenta en tus gastos y se va a Cobros.">
                <select value={familiar} onChange={(e) => setFamiliar(e.target.value)}>
                  <option value="">Para mí</option>
                  {familiares.filter((f) => f.activo).map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
                  {familiares.some((f) => f.activo) && <option value="__dividir">Dividir…</option>}
                </select>
              </Campo>
              <Campo etiqueta="Meses sin intereses">
                <select value={meses} onChange={(e) => setMeses(e.target.value)}>
                  <option value="">Sin meses</option>
                  {[3, 6, 9, 10, 12, 13, 18, 24].map((n) => <option key={n} value={n}>{n} meses</option>)}
                </select>
              </Campo>
            </div>
            {Number(meses) > 1 && montoNum > 0 && <p className="nota mt-n6 mb-14">{Number(meses)} mensualidades de {fmt(montoNum / Number(meses))}. Registra el total de la compra.</p>}
            {cuentaSel?.tipo === "credito" && (
              <>
                <label className="casilla"><input type="checkbox" checked={aplazado} onChange={(e) => setAplazado(e.target.checked)} /> Cargo aplazado (el banco lo cobra después)</label>
                {aplazado && (
                  <>
                    <Campo etiqueta={Number(meses) > 1 ? "Fecha del primer cargo" : "Fecha en que se cobra"}><input type="date" value={fechaCobro} min={fecha} onChange={(e) => setFechaCobro(e.target.value)} /></Campo>
                    <p className="nota mt-n6 mb-14">Hasta esa fecha no suma a tu deuda ni a tu pago; lo verás en {cuentaSel.nombre} como cargo aplazado.{Number(meses) > 1 ? " Las mensualidades empiezan a contar desde ese cargo." : ""}</p>
                  </>
                )}
              </>
            )}
            {!id && !(Number(meses) > 1) && (
              <>
                <label className="casilla"><input type="checkbox" checked={esSuscripcion} onChange={(e) => setEsSuscripcion(e.target.checked)} /> Es una suscripción (se repite)</label>
                {esSuscripcion && (
                  <>
                    <Campo etiqueta="Se cobra">
                      <select value={frecuencia} onChange={(e) => setFrecuencia(Number(e.target.value))}>
                        {[[1, "Cada mes"], [2, "Cada 2 meses"], [3, "Cada 3 meses"], [6, "Cada 6 meses"], [12, "Cada año"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                      </select>
                    </Campo>
                    <p className="nota mt-n6 mb-14">También se agrega a Suscripciones con la descripción como nombre del servicio. Ahí puedes dividirla o ponerle la palabra del cargo.</p>
                  </>
                )}
              </>
            )}
            {msiPrevia && (
              <div className="caja-dividir">
                <div className="sub mb-8">Compra que ya empezó a cobrarse en {cuentaSel!.nombre}</div>
                <p className="nota mt-0 mb-14">Según tu día de corte ({cuentaSel!.dia_corte}), llevas <b>{nCalc} de {meses}</b> mensualidades cobradas. Si tu estado de cuenta dice otro número, corrígelo:</p>
                <Campo etiqueta="Pago número en tu estado de cuenta">
                  <input inputMode="numeric" value={nPago === "" ? String(nCalc) : nPago} onChange={(e) => setNPago(e.target.value.replace(/\D/g, ""))} />
                </Campo>
              </div>
            )}
            {dividir && (
              <div className="caja-dividir">
                <div className="sub mb-8">¿Entre quiénes?</div>
                <div className="chips">
                  <button type="button" aria-pressed={conmigo} onClick={() => setConmigo(!conmigo)} disabled={modoDiv === "montos"}>Yo</button>
                  {familiares.filter((f) => f.activo || seleccion.includes(f.id)).map((f) => (
                    <button type="button" key={f.id} aria-pressed={seleccion.includes(f.id)}
                      onClick={() => setSeleccion(seleccion.includes(f.id) ? seleccion.filter((x) => x !== f.id) : [...seleccion, f.id])}>{f.nombre}</button>
                  ))}
                </div>
                <Segmentos etiqueta="Cómo dividir" valor={modoDiv} onCambio={(v) => {
                  if (v === "montos") setMontosDiv(Object.fromEntries(seleccion.map((f) => [f, montosDiv[f] || (cuota ? String(cuota) : "")])));
                  setModoDiv(v);
                }} opciones={[{ v: "iguales", t: "Partes iguales" }, { v: "montos", t: "Por monto" }]} />
                {seleccion.length > 0 && (
                  <div className="lista">
                    {seleccion.map((f) => (
                      <div className="fila" key={f}>
                        <div className="cuerpo"><div className="titulo">{familiares.find((x) => x.id === f)?.nombre}</div></div>
                        {modoDiv === "iguales"
                          ? <div className="monto">{fmt(cuota)}</div>
                          : <input className="monto-chico" inputMode="decimal" aria-label={`Parte de ${familiares.find((x) => x.id === f)?.nombre}`} value={montosDiv[f] ?? ""}
                              onChange={(e) => setMontosDiv({ ...montosDiv, [f]: limpiarMonto(e.target.value) })} placeholder="$0" />}
                      </div>
                    ))}
                    <div className="fila"><div className="cuerpo"><div className="titulo">Tu parte</div><div className="detalle">Cuenta en tus gastos</div></div>
                      <div className={"monto" + (tuParte < -0.01 ? " negativo" : "")}>{fmt(tuParte)}</div></div>
                  </div>
                )}
                <p className="nota">Cada parte se va a Cobros de esa persona y entra en su mensaje de WhatsApp.</p>
              </div>
            )}
            {Number(meses) > 1 && (familiarReal || dividir) && (
              <>
                <Segmentos etiqueta="¿Cómo se lo cobras?" valor={cobroCompleto} onCambio={setCobroCompleto} opciones={[
                  { v: "mes", t: "Por mensualidad" }, { v: "completo", t: "Todo en un pago" }]} />
                <p className="nota mt-n6 mb-14">
                  {cobroCompleto === "completo"
                    ? (dividir ? "Cada quien te debe su parte completa desde hoy. Tú sigues pagando la tarjeta a meses."
                      : `${familiares.find((f) => f.id === familiar)?.nombre ?? "Esta persona"} te debe ${montoNum > 0 ? fmt(montoNum) : "el total"} desde hoy. Tú sigues pagando la tarjeta a meses.`)
                    : dividir ? "Cada quien te debe su parte de cada mensualidad conforme te la factura el banco." : "Te debe cada mensualidad conforme te la factura el banco."}
                </p>
              </>
            )}

              </div>
            )}
          </>
        )}

        <div className="acciones guardar-fijo">
          <button className="boton" disabled={ocupado}>{ocupado ? "Guardando…" : id ? "Guardar cambios" : "Guardar"}</button>
        </div>
        {id && (
          <div className="acciones">
            {confirmarBorrar
              ? <><button type="button" className="boton claro" onClick={() => setConfirmarBorrar(false)}>Cancelar</button>
                  <button type="button" className="boton peligro" onClick={borrar} disabled={ocupado}>Sí, borrar</button></>
              : <button type="button" className="boton peligro" onClick={() => setConfirmarBorrar(true)}>Borrar movimiento</button>}
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      {!id && <p className="nota mt-18">Los pagos con Apple Pay se registran solos con tu atajo; aquí va lo demás.</p>}
    </>
  );
}
