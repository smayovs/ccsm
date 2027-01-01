import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp, nombreCategoria } from "../contexto";
import { Cabeza, Campo, Cargando, ConfirmarBorrar, Interruptor, SelectorCategoria, Seccion, useUnaVez } from "../ui";
import { CaretRight, Handshake, Plus, Repeat } from "../phosphor";
import { cargarCobros, deudasDe } from "../cobros";
import { diasEntre, errorTexto, exigir, fechaCorta, fmt, hoyISO, limpiarMonto, masDias, mesISO, nombreMes, proximoCobro, sumarMes } from "../util";
import { delMes, type CargoSus } from "../suscripciones";
import { divisionVacia, partesDe, SelectorDivision, type Division } from "../division";

const FREC: Record<number, string> = { 1: "Mensual", 2: "Bimestral", 3: "Trimestral", 6: "Semestral", 12: "Anual" };
const vacia = { id: "", servicio: "", monto: "", frecuencia_meses: 1, cuenta_id: "", categoria_id: null as string | null, fecha_referencia: hoyISO(), palabra_clave: "", activa: true };

const cuandoEs = (f: string) => {
  const d = diasEntre(hoyISO(), f);
  return d < 0 ? `Se esperaba el ${fechaCorta(f)} y no hay cargo` : `${d === 0 ? "Hoy" : d === 1 ? "Mañana" : `En ${d} días`}, ${fechaCorta(f)}`;
};

// Suscripciones del mes partidas por el corte: lo que falta por cobrarse y lo que ya se cobró
export default function Suscripciones() {
  const { uid, cuentas, categorias, aviso, familiares } = useApp();
  const [partes, setPartes] = useState<Record<string, { familiar_id: string; monto: number }[]>>({});
  const [div, setDiv] = useState<Division>(divisionVacia);
  const unaVez = useUnaVez();
  const [cargada, setCargada] = useState<any[] | null>(null); // null: todavía no se sabe
  const [cargos, setCargos] = useState<CargoSus[]>([]);
  const [omitidas, setOmitidas] = useState<string[]>([]);
  const [fallo, setFallo] = useState(false);
  const [edit, setEdit] = useState<typeof vacia | null>(null);
  // Lo que te deben de suscripciones divididas (solo se pide si alguna está dividida)
  const [deben, setDeben] = useState<{ id: string; hoy: number; despues: number }[] | null>([]); // null: no se pudo cargar
  const conPartes = Object.keys(partes).length > 0;
  const cargarDeben = useCallback(() => { cargarCobros().then((c) => setDeben(deudasDe(c.personas, "suscripcion")), () => setDeben(null)); }, []);
  useEffect(() => { if (conPartes) cargarDeben(); }, [conPartes, cargarDeben]);
  const [error, setError] = useState("");
  const mes = mesISO();
  const cargar = useCallback(async () => {
    setFallo(false);
    try {
      // Los cargos del mes (con 10 días de margen) dicen cuáles ya se cobraron
      const [s, p, m, o] = await Promise.all([
        sb.from("suscripciones").select("*").order("servicio"),
        sb.from("suscripcion_partes").select("suscripcion_id, familiar_id, monto"),
        sb.from("movimientos").select("id, fecha, monto, comercio, descripcion").eq("tipo", "gasto").gte("fecha", masDias(mes, -10)).lte("fecha", masDias(sumarMes(mes, 1), 10)),
        sb.from("suscripciones_omitidas").select("suscripcion_id").eq("mes", mes),
      ]);
      exigir(s, p, m, o);
      const ps: Record<string, { familiar_id: string; monto: number }[]> = {};
      for (const x of (p.data ?? []) as any[]) (ps[x.suscripcion_id] ??= []).push({ familiar_id: x.familiar_id, monto: Number(x.monto) });
      setPartes(ps); setCargos((m.data ?? []) as CargoSus[]); setOmitidas(((o.data ?? []) as any[]).map((x) => x.suscripcion_id)); setCargada(s.data ?? []);
    } catch { setFallo(true); }
  }, [mes]);
  useEffect(() => { cargar(); }, [cargar]);
  function abrir(e: typeof vacia) {
    const ps = e.id ? partes[e.id] ?? [] : [];
    setDiv(ps.length ? { activa: true, seleccion: ps.map((x) => x.familiar_id), modo: "montos", conmigo: true, montos: Object.fromEntries(ps.map((x) => [x.familiar_id, String(x.monto)])) } : divisionVacia);
    setEdit(e);
    window.scrollTo(0, 0); // el formulario se abre en la misma pantalla: empieza desde arriba
  }
  const miParte = (s: any) => Number(s.monto) - (partes[s.id] ?? []).reduce((a, x) => a + x.monto, 0);

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!edit) return; setError("");
    const fila: any = {
      servicio: edit.servicio.trim(), monto: Number(edit.monto), frecuencia_meses: edit.frecuencia_meses, cuenta_id: edit.cuenta_id || null,
      categoria_id: edit.categoria_id, fecha_referencia: edit.fecha_referencia || null, palabra_clave: edit.palabra_clave.trim().toUpperCase() || null,
      activa: edit.activa, propietario_id: uid,
    };
    if (!fila.servicio || !(fila.monto > 0)) return setError("Escribe el servicio y el monto.");
    const ps = partesDe(div, fila.monto);
    if (div.activa) {
      if (!ps.length) return setError("Elige con quién se divide.");
      if (ps.some((x) => !(x.monto > 0))) return setError("Escribe la parte de cada persona.");
      if (ps.reduce((a, x) => a + x.monto, 0) > fila.monto + 0.01) return setError("Las partes suman más que el monto.");
    }
    // La suscripción y su división se guardan en un solo paso: o todo o nada
    const { error } = await sb.rpc("guardar_suscripcion", { p_id: edit.id || null, p_fila: fila, p_partes: ps.length ? ps : null });
    if (error) return setError(errorTexto(error));
    aviso("Suscripción guardada"); setEdit(null); cargar();
  }
  async function registrarCobro() {
    if (!edit?.id) return; setError("");
    if (!edit.cuenta_id) return setError("Elige la tarjeta donde te lo cobran y guarda primero.");
    const monto = Number(edit.monto);
    const ps = partes[edit.id] ?? [];
    // El cobro y su división se guardan en un solo paso: si algo falla no queda un gasto a medias ni se duplica al reintentar
    const { error } = await sb.rpc("guardar_movimiento", {
      p_id: null,
      p_mov: { tipo: "gasto", monto, fecha: hoyISO(), cuenta_id: edit.cuenta_id, categoria_id: edit.categoria_id, descripcion: edit.servicio.trim(), origen: "Suscripción" },
      p_partes: ps.length ? ps.map((x) => ({ familiar_id: x.familiar_id, monto: x.monto })) : null,
    });
    if (error) return setError(errorTexto(error));
    aviso(ps.length ? "Cobro registrado y dividido" : "Cobro registrado"); setEdit(null); cargar();
  }
  async function borrar(id: string) {
    const { error } = await sb.from("suscripciones").delete().eq("id", id);
    if (error) return setError(errorTexto(error));
    setEdit(null); cargar();
  }

  const lista = cargada ?? [];
  const activas = lista.filter((s) => s.activa);
  const alMes = activas.reduce((s, x) => s + Number(x.monto) / x.frecuencia_meses, 0);
  const miAlMes = activas.reduce((s, x) => s + miParte(x) / x.frecuencia_meses, 0);

  if (edit) return (
    <div className="sin-cajas formulario">
      <Cabeza titulo={edit.id ? "Editar suscripción" : "Nueva suscripción"} />
      <form onSubmit={(e) => { e.preventDefault(); unaVez(guardar)(e); }}>
        <section className="panel mt-0">
          <div className="panel-titulo">Servicio</div>
          <Campo etiqueta="Nombre"><input value={edit.servicio} onChange={(e) => setEdit({ ...edit, servicio: e.target.value })} placeholder="Netflix" /></Campo>
          <div className="dos">
            <Campo etiqueta="Monto por cobro"><input inputMode="decimal" value={edit.monto} onChange={(e) => setEdit({ ...edit, monto: limpiarMonto(e.target.value) })} /></Campo>
            <Campo etiqueta="Frecuencia">
              <select value={edit.frecuencia_meses} onChange={(e) => setEdit({ ...edit, frecuencia_meses: Number(e.target.value) })}>
                {Object.entries(FREC).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </Campo>
          </div>
          <div className="dos">
            <Campo etiqueta="Fecha de un cobro" ayuda="Cualquier fecha real en que te cobraron."><input type="date" value={edit.fecha_referencia} onChange={(e) => setEdit({ ...edit, fecha_referencia: e.target.value })} /></Campo>
            <Campo etiqueta="Tarjeta">
              <select value={edit.cuenta_id} onChange={(e) => setEdit({ ...edit, cuenta_id: e.target.value })}>
                <option value="">—</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </Campo>
          </div>
        </section>
        <section className="panel">
          <div className="panel-titulo">Clasificación</div>
          <SelectorCategoria cats={categorias} tipo="gasto" uid={uid} valor={edit.categoria_id} onCambio={(id) => setEdit({ ...edit, categoria_id: id })} />
          <Campo etiqueta="Palabra en el cargo" ayuda="Texto que aparece en el comercio (ej. NETFLIX). Clasifica solo el cargo de Apple Pay y te avisa si cambió el precio.">
            <input value={edit.palabra_clave} onChange={(e) => setEdit({ ...edit, palabra_clave: e.target.value })} autoCapitalize="characters" autoCorrect="off" />
          </Campo>
        </section>
        <div className="lista mt-14">
          <Interruptor titulo="La pago entre varias personas" detalle={familiares.some((f) => f.activo) ? "Cada parte se va a Cobros" : "Agrega personas en Más › Personas"}
            checked={div.activa} disabled={!familiares.some((f) => f.activo)} onCambio={(si) => setDiv({ ...div, activa: si })} />
          <Interruptor titulo="Activa" detalle="Apágala para pausarla sin borrarla" checked={edit.activa} onCambio={(si) => setEdit({ ...edit, activa: si })} />
        </div>
        {div.activa && <div className="mt-14"><SelectorDivision d={div} onCambio={setDiv} total={Number(edit.monto) || 0}
          nota="Cada vez que llegue el cargo por tu atajo se divide solo, y cada parte se va a Cobros. Si el precio cambia, las partes se ajustan en proporción." /></div>}
        <div className="acciones">
          <button type="button" className="boton claro" onClick={() => setEdit(null)}>Cancelar</button>
          <button className="boton">Guardar</button>
        </div>
        {edit.id && (
          <>
            <div className="acciones">
              <button type="button" className="boton claro" onClick={unaVez(registrarCobro)}>Registrar el cobro de hoy</button>
            </div>
            <p className="nota">Úsalo solo si el cargo no llegó por tu atajo de Apple Pay, para no registrarlo dos veces.</p>
            <div className="acciones"><ConfirmarBorrar etiqueta="Borrar suscripción" pregunta="Los cobros ya registrados se conservan." onConfirmar={() => borrar(edit.id)} /></div>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </div>
  );

  const editar = (s: any) => abrir({
    id: s.id, servicio: s.servicio, monto: String(s.monto), frecuencia_meses: s.frecuencia_meses, cuenta_id: s.cuenta_id ?? "",
    categoria_id: s.categoria_id, fecha_referencia: s.fecha_referencia ?? hoyISO(), palabra_clave: s.palabra_clave ?? "", activa: s.activa,
  });
  const { pendientes, cobradas } = delMes(lista, cargos, omitidas, mes);
  const suma = (l: { monto: number }[]) => l.reduce((t, x) => t + x.monto, 0);
  const falta = suma(pendientes), cobrado = suma(cobradas);
  const cifra = fmt(falta, false), esteMes = nombreMes(mes).split(" ")[0];
  // Lo que se cobra en los próximos 7 días y ya es del mes que entra
  const prox = activas.flatMap((x) => { const f = proximoCobro(x.fecha_referencia, x.frecuencia_meses); return f && mesISO(f) > mes && diasEntre(hoyISO(), f) <= 7 ? [{ ...x, f }] : []; })
    .sort((x, y) => x.f.localeCompare(y.f));
  const nombreCuenta = (id: string | null) => cuentas.find((c) => c.id === id)?.nombre;
  const conLado = prox.length > 0 || deben === null || deben.length > 0;
  const fila = (x: (typeof pendientes)[number], detalle: string, tarde?: boolean) => (
    <div key={x.s.id} className="cobro">
      <button className="fila" onClick={() => editar(x.s)} aria-label={`${x.s.servicio}, ${fmt(x.monto)}. ${detalle}. Editar`}>
        <div className="cuerpo"><div className="titulo">{x.s.servicio}</div>
          <div className={"detalle entero" + (tarde ? " pronto" : "")}>{detalle}{nombreCuenta((x.s as any).cuenta_id) ? ` · ${nombreCuenta((x.s as any).cuenta_id)}` : ""}</div></div>
        <div className="monto">{fmt(x.monto)}</div>
      </button>
    </div>
  );

  return (
    <>
      <div className="corte corte-detalle corte-analisis" data-pagada={(cargada && !pendientes.length) || undefined}
        style={{ "--x": `${44 + (falta + cobrado > 0 ? falta / (falta + cobrado) : 0.5) * 18}%` } as React.CSSProperties}>
        <section className="corte-pagar" aria-label="Falta por cobrarse">
          <Cabeza titulo="Suscripciones" volver accion={<button className="boton-icono" aria-label="Agregar suscripción" onClick={() => abrir({ ...vacia })}><Plus size={22} /></button>} />
          {fallo && <div className="corte-aviso" role="alert"><span>{cargada ? "No se pudo actualizar: ves lo último que cargó." : "No se pudieron cargar tus suscripciones. Revisa tu conexión."}</span><button className="boton chico" onClick={cargar}>Reintentar</button></div>}
          {!cargada ? !fallo && <Cargando /> : <>
            <p>{pendientes.length ? `Falta por cobrarse en ${esteMes}` : activas.length ? `Nada más por cobrarse en ${esteMes}` : "Sin suscripciones activas"}</p>
            <p className="corte-cifra" style={{ "--n": cifra.length } as React.CSSProperties}>{cifra}</p>
            {pendientes.length > 0 && <div className="cobros-personas">{pendientes.map((x) => fila(x, cuandoEs(x.fecha), x.fecha < hoyISO()))}</div>}
          </>}
        </section>
        <section className="corte-listo" aria-label="Ya se cobró">
          {cargada && (lista.length === 0 ? <>
            <h2>Agrega tu primera suscripción</h2>
            <p>Streaming, gimnasio, apps o seguros: verás cuándo se cobra cada una y en qué tarjeta.</p>
          </> : <>
            <h2>{cobradas.length ? `Ya se cobró en ${esteMes}` : `Nada cobrado todavía en ${esteMes}`}</h2>
            {cobradas.length > 0 && <>
              <p className="corte-media">{fmt(cobrado, false)}</p>
              <div className="cobros-personas">{cobradas.map((x) => fila(x, `Cargo del ${fechaCorta(x.fecha)}`))}</div>
            </>}
            <div className="corte-pie">
              <div className="corte-trio">
                <p>{miAlMes < alMes - 0.5 ? "Tu parte al mes" : "En promedio al mes"}<b>{fmt(miAlMes, false)}</b></p>
                <p>Al año<b>{fmt(miAlMes * 12, false)}</b></p>
                {miAlMes < alMes - 0.5 && <p>Con lo de otros<b>{fmt(alMes, false)} al mes</b></p>}
              </div>
            </div>
          </>)}
        </section>
      </div>
      {lista.length > 0 && <div className="corte-abajo">
      <div className={conLado ? "columnas-2" : undefined}>
      <Seccion titulo="Servicios" contador={lista.length}>
        <div className="lista">
          {lista.map((s) => {
            const prox = s.activa ? proximoCobro(s.fecha_referencia, s.frecuencia_meses) : null;
            const d = prox ? diasEntre(hoyISO(), prox) : null;
            return (
              <button className="fila" key={s.id} onClick={() => editar(s)}>
                <span className="ico" aria-hidden="true"><Repeat size={20} /></span>
                <div className="cuerpo">
                  <div className="titulo">{s.servicio}</div>
                  <div className="detalle entero">
                    {!s.activa && <span className="etiq">Pausada</span>}
                    {d !== null && d <= 3 && <span className="etiq roja">{d <= 0 ? "Hoy" : `En ${d} días`}</span>}
                    {FREC[s.frecuencia_meses]}{prox ? ` · próximo ${fechaCorta(prox)}` : ""}
                    {s.categoria_id ? ` · ${nombreCategoria(categorias, s.categoria_id)}` : ""}
                    {(partes[s.id] ?? []).length > 0 && <> · <span className="etiq">Dividida</span>tu parte {fmt(miParte(s))}</>}
                  </div>
                </div>
                <div className="monto">{fmt(s.monto)}{s.frecuencia_meses > 1 && <small>{fmt(Number(s.monto) / s.frecuencia_meses)} al mes</small>}</div>
                <CaretRight size={16} className="flecha" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </Seccion>
      {conLado && <div>
      {prox.length > 0 && (
        <Seccion titulo={`Primeros días de ${nombreMes(sumarMes(mes, 1)).split(" ")[0]}`} ayuda={<>Se cobran {fmt(prox.reduce((t, x) => t + Number(x.monto), 0), false)} en los próximos 7 días</>}>
          <div className="lista">
            {prox.map((x) => (
              <div className="fila" key={x.id}>
                <span className="ico" aria-hidden="true"><Repeat size={20} /></span>
                <div className="cuerpo"><div className="titulo">{x.servicio}</div>
                  <div className="detalle">{cuandoEs(x.f)}{nombreCuenta(x.cuenta_id) ? ` · ${nombreCuenta(x.cuenta_id)}` : ""}</div></div>
                <div className="monto">{fmt(x.monto)}</div>
              </div>
            ))}
          </div>
        </Seccion>
      )}
      {deben === null && <Seccion titulo="Quién te debe"><div className="lista"><div className="vacio" role="alert">No se pudo cargar quién te debe. <button className="enlace" onClick={cargarDeben}>Reintentar</button></div></div></Seccion>}
      {deben && deben.length > 0 && (
        <Seccion titulo="Quién te debe" contador={deben.length} ayuda="Su parte de las suscripciones divididas; marca lo pagado en Cobros">
          <div className="lista">
            {deben.map((x) => (
              <Link key={x.id} className="fila" to="/cobros">
                <span className="ico cuenta-ahorro" aria-hidden="true"><Handshake size={20} /></span>
                <div className="cuerpo"><div className="titulo">{familiares.find((f) => f.id === x.id)?.nombre ?? "Otra persona"}</div>
                  {x.despues > 0.5 && <div className="detalle">Más {fmt(x.despues, false)} del próximo cobro</div>}</div>
                <div className="monto positivo">{fmt(x.hoy)}<small>hoy</small></div>
              </Link>
            ))}
          </div>
        </Seccion>
      )}
      </div>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      </div>}
    </>
  );
}
