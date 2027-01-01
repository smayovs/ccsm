import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Cargando, Segmentos, SelectorCategoria, SelectorMes } from "../ui";
import type { Corte } from "../cortes";
import { FilaDeslizable } from "../deslizar";
import { cobroEnMes, conDia, exigir, fechaCorta, fechaCorte, fechaLarga, fmt, hoyISO, masDias, mensualidadEn, mesISO, montoMensualidad, msiAnteriores, nombreMes, sumarMes, TIPOS_MOV, type CorteMovido } from "../util";
import { ArrowsLeftRight, CalendarDots, HandCoins, Handshake, MagnifyingGlass, SlidersHorizontal } from "../phosphor";
import { IconoCategoria } from "../iconos";

export const SELECT_MOV = `*, cuenta:cuentas!movimientos_cuenta_id_fkey(nombre), destino:cuentas!movimientos_cuenta_destino_id_fkey(nombre),
  categoria:categorias!movimientos_categoria_id_fkey(nombre, icono, padre:padre_id(nombre, icono)), familiar:familiares!movimientos_familiar_id_fkey(nombre),
  repartos(user_id, modo, valor, monto, estado, nota, categoria_id), partes:partes_personas(familiar_id, monto)`;

export type Mov = any;

export function textoCategoria(m: Mov) {
  if (!m.categoria) return "";
  return m.categoria.padre ? `${m.categoria.padre.nombre} › ${m.categoria.nombre}` : m.categoria.nombre;
}

// Cómo afecta este movimiento a la persona que lo ve
export function lineaMov(m: Mov, uid: string, nombres: Record<string, string>) {
  const mio = m.creado_por === uid;
  const miParte = (m.repartos ?? []).find((r: any) => r.user_id === uid);
  const partesOtros = (m.repartos ?? []).reduce((s: number, r: any) => s + Number(r.monto), 0)
    + (m.partes ?? []).reduce((s: number, r: any) => s + Number(r.monto), 0);
  let signo = 0; let monto = Number(m.monto); let nota = "";
  if (m.tipo === "gasto") {
    signo = -1;
    if (!mio && miParte) { monto = Number(miParte.monto); nota = `Tu parte de ${fmt(m.monto)} · pagó ${nombres[m.creado_por] ?? "tu pareja"}`; }
    else if (partesOtros > 0) nota = `Tu parte ${fmt(Number(m.monto) - partesOtros)}`;
  } else if (m.tipo === "ingreso" || m.tipo === "reembolso") signo = 1;
  else if (m.tipo === "liquidacion") signo = m.liq_para === uid ? 1 : -1;
  const titulo = m.descripcion || m.comercio || textoCategoria(m) || TIPOS_MOV[m.tipo];
  const partes: string[] = [];
  if (m.tipo === "transferencia") partes.push(`${m.cuenta?.nombre ?? "?"} → ${m.destino?.nombre ?? "?"}`);
  else if (m.tipo === "liquidacion") partes.push(m.liq_para === uid ? `${nombres[m.liq_de] ?? "Tu pareja"} te pagó` : `Le pagaste a ${nombres[m.liq_para] ?? "tu pareja"}`);
  else {
    const cat = textoCategoria(m); if (cat && cat !== titulo) partes.push(cat);
    if (m.cuenta?.nombre) partes.push(m.cuenta.nombre);
  }
  return { titulo, detalle: partes.join(" · "), signo, monto, nota, mio, miParte };
}

// Fecha de corte del periodo que contiene "f" (el corte en o después de f)
const corteQueCierra = (f: string, corte: number, movidos?: CorteMovido[]) => { const c = fechaCorte(corte, f, movidos); return f <= c ? c : fechaCorte(corte, sumarMes(mesISO(f), 1), movidos); };

type Modo = "mes" | "rango" | "corte";

export default function Movimientos() {
  const { uid, otros, yo, cuentas, categorias, aviso } = useApp();
  const hoy = hoyISO();
  // Otras pantallas pueden abrir esta con su periodo y filtros (?mes=, ?desde=&hasta=, ?cuenta=, ?filtro=, ?q=)
  const [params] = useSearchParams();
  const pDesde = params.get("desde"), pHasta = params.get("hasta"), pMes = params.get("mes");
  const [cuentaFiltro, setCuentaFiltro] = useState(params.get("cuenta") ?? "");
  const [subs, setSubs] = useState<any[]>([]);
  const [todasMsi, setTodasMsi] = useState<Mov[]>([]);
  const [modo, setModo] = useState<Modo>(pDesde && pHasta ? "rango" : params.get("cuenta") && !pMes ? "corte" : "mes");
  const [mes, setMes] = useState(pMes ? mesISO(pMes) : mesISO());
  const [rDesde, setRDesde] = useState(pDesde ?? sumarMes(mesISO(), -2));
  const [rHasta, setRHasta] = useState(pHasta ?? hoy);
  const [corteFin, setCorteFin] = useState<string | null>(null);
  const [movs, setMovs] = useState<Mov[]>([]);
  // Acciones al deslizar una fila: cambiar la categoría ahí mismo o borrar (con un segundo toque para confirmar)
  const [catEdit, setCatEdit] = useState<{ id: string; tipo: "gasto" | "ingreso"; valor: string | null } | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);
  async function guardarCategoria() {
    if (!catEdit) return;
    const { error } = await sb.from("movimientos").update({ categoria_id: catEdit.valor }).eq("id", catEdit.id);
    if (error) return aviso("No se pudo cambiar la categoría");
    const cat = categorias.find((c) => c.id === catEdit.valor);
    const padre = cat?.padre_id ? categorias.find((c) => c.id === cat.padre_id) : null;
    setMovs((ms) => ms.map((x) => x.id === catEdit.id ? { ...x, categoria_id: catEdit.valor, categoria: cat ? { ...cat, padre: padre ?? null } : null } : x));
    setCatEdit(null); aviso("Categoría cambiada");
  }
  async function borrarMov(id: string) {
    if (borrando !== id) return setBorrando(id);
    setBorrando(null);
    const { error } = await sb.from("movimientos").delete().eq("id", id);
    if (error) return aviso("No se pudo borrar");
    setMovs((ms) => ms.filter((x) => x.id !== id)); aviso("Movimiento borrado");
  }
  const [cargandoMovs, setCargandoMovs] = useState(true);
  // Las compras a meses y las suscripciones completan la lista y los totales: sin ellas el total saldría incompleto
  const [extras, setExtras] = useState<"cargando" | "listas" | "fallo">("cargando");
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  const cargando = cargandoMovs || (extras === "cargando" && !fallo);
  const [q, setQ] = useState(params.get("q") ?? "");
  // Controles secundarios plegados: el buscador detrás de la lupa y cuenta/periodo en un panel
  const [buscando, setBuscando] = useState(!!params.get("q"));
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [filtro, setFiltro] = useState<"todo" | "gasto" | "mensualidad" | "suscripcion" | "devolucion">(params.get("filtro") === "gasto" ? "gasto" : "todo");

  const listaCuentas = cuentas.filter((c) => c.activa || c.id === cuentaFiltro).sort((a, b) => a.orden - b.orden);
  const cuentaSel = cuentas.find((c) => c.id === cuentaFiltro);
  const diaCorte = cuentaSel?.tipo === "credito" ? cuentaSel.dia_corte : null;
  const enCorte = modo === "corte" && !!diaCorte;
  const movidos = cuentaSel?.cortes;
  const finCorte = enCorte ? corteFin ?? corteQueCierra(hoy, diaCorte!, movidos) : null;
  const iniCorte = finCorte ? masDias(fechaCorte(diaCorte!, sumarMes(mesISO(finCorte), -1), movidos), 1) : null;

  // Periodo [desde, hasta) que se muestra
  const [desde, hasta] = enCorte ? [iniCorte!, masDias(finCorte!, 1)]
    : modo === "rango" ? [rDesde <= rHasta ? rDesde : rHasta, masDias(rDesde <= rHasta ? rHasta : rDesde, 1)]
    : [mes, sumarMes(mes, 1)];
  // Meses que toca el periodo (para mensualidades y suscripciones)
  const mesesPeriodo = useMemo(() => {
    if (enCorte) return [mesISO(finCorte!)];
    const r: string[] = []; for (let m = mesISO(desde); m < hasta && r.length < 60; m = sumarMes(m, 1)) r.push(m);
    return r;
  }, [desde, hasta, enCorte, finCorte]);

  useEffect(() => {
    // Si cambias de periodo antes de que llegue la respuesta, la vieja se descarta: no pisa al periodo que ves
    let vigente = true;
    setCargandoMovs(true);
    sb.from("movimientos").select(SELECT_MOV).in("tipo", ["gasto", "ingreso", "reembolso"]).gte("fecha", desde).lt("fecha", hasta)
      .order("fecha", { ascending: false }).order("created_at", { ascending: false }).limit(3000)
      .then(({ data, error }) => {
        if (!vigente) return;
        setMovs(data ?? []); setFallo(!!error); setCargandoMovs(false);
      });
    return () => { vigente = false; };
  }, [desde, hasta, intento]);
  // Todas las compras a meses se piden una sola vez; al cambiar de periodo se eligen aquí (msiAnteriores)
  const cargarExtras = useCallback(async () => {
    setExtras("cargando");
    try {
      const [m, s] = await Promise.all([
        sb.from("movimientos").select(SELECT_MOV).eq("tipo", "gasto").not("meses_msi", "is", null),
        sb.from("suscripciones").select("id, servicio, monto, frecuencia_meses, fecha_referencia, cuenta_id, palabra_clave, categoria_id").eq("activa", true),
      ]);
      exigir(m, s);
      setTodasMsi(m.data ?? []); setSubs(s.data ?? []); setExtras("listas");
    } catch { setExtras("fallo"); }
  }, []);
  useEffect(() => { cargarExtras(); }, [cargarExtras]);
  const reintentar = () => { if (fallo || falloCorte) setIntento((x) => x + 1); if (extras === "fallo") cargarExtras(); };
  // Compras a meses de antes del periodo cuya mensualidad cae dentro
  const msiPrevias = useMemo(() => msiAnteriores(todasMsi, desde), [todasMsi, desde]);

  // ¿Este movimiento es el cargo de una suscripción?
  const subDe = (m: Mov) => m.tipo === "gasto" ? subs.find((s) => {
    const t = `${m.comercio ?? ""} ${m.descripcion ?? ""}`.toUpperCase();
    return (s.palabra_clave && t.includes(String(s.palabra_clave).toUpperCase())) || (m.descripcion ?? "").trim().toLowerCase() === String(s.servicio).trim().toLowerCase();
  }) : undefined;
  // En un corte, las suscripciones que faltan de cobrarse son las que calcula la base: las mismas que suma la tarjeta
  const claveCorte = enCorte ? `${cuentaFiltro}|${mesISO(finCorte!)}` : "";
  const [resumen, setResumen] = useState<{ clave: string; corte: Corte | null } | null>(null);
  useEffect(() => {
    if (!claveCorte) return;
    let vigente = true;
    const [p_cuenta, p_mes] = claveCorte.split("|");
    sb.rpc("resumen_corte", { p_cuenta, p_mes }).then(({ data, error }) => { if (vigente) setResumen({ clave: claveCorte, corte: error ? null : (data as Corte) }); });
    return () => { vigente = false; };
  }, [claveCorte, intento]);
  const delCorte = enCorte && resumen?.clave === claveCorte ? resumen : null;
  const corte = delCorte?.corte ?? null;
  const falloCorte = !!delCorte && !corte;

  // Cargos de suscripciones que tocan en el periodo (de este mes en adelante) y todavía no se registran
  const programadas: Mov[] = enCorte ? (corte?.esperadas ?? []).map((s) => ({ id: `sub-${s.suscripcion_id}-${s.fecha}`, programada: true, fecha: s.fecha, tipo: "gasto", monto: s.monto,
    descripcion: s.servicio, cuenta_id: cuentaFiltro, cuenta: { nombre: cuentaSel?.nombre }, repartos: [] })) : subs.flatMap((s) => mesesPeriodo.filter((m) => m >= mesISO()).flatMap((m) => {
    const f = cobroEnMes(s.fecha_referencia, s.frecuencia_meses, m);
    if (!f || f < desde || f >= hasta || movs.some((x) => subDe(x)?.id === s.id && mesISO(x.fecha) === m)) return [];
    return [{ id: `sub-${s.id}-${m}`, programada: true, fecha: f, tipo: "gasto", monto: s.monto, descripcion: s.servicio, cuenta_id: s.cuenta_id,
      cuenta: { nombre: cuentas.find((c) => c.id === s.cuenta_id)?.nombre }, repartos: [] }];
  }));

  const nombres = useMemo(() => Object.fromEntries([...otros, ...(yo ? [yo] : [])].map((m) => [m.user_id, m.nombre])), [otros, yo]);

  // Mensualidad k de una compra a meses en el mes "m", según el día de corte de su tarjeta (igual que el banco y el resto de la app)
  const kEn = (x: Mov, m: string) => { const c = cuentas.find((c) => c.id === x.cuenta_id); return mensualidadEn(x.fecha, m, c?.dia_corte ?? 31, c?.cortes); };
  const comprasMsi = [...msiPrevias, ...movs.filter((m) => m.meses_msi && m.tipo === "gasto")];
  // Mensualidades de compras anteriores: en el modo corte, las que factura ese estado de cuenta (al día de corte)
  const cuotas: Mov[] = enCorte
    ? msiPrevias.flatMap((x) => { const k = kEn(x, mesesPeriodo[0]); return k >= 1 && k <= x.meses_msi ? [{ ...x, id: `${x.id}-${k}`, movId: x.id, msiK: k, fecha: finCorte }] : []; })
    : mesesPeriodo.flatMap((m) => comprasMsi.flatMap((x) => {
      if (x.fecha >= m) return [];
      const k = kEn(x, m);
      const f = conDia(m, Number(x.fecha.slice(8, 10)));
      if (k < 1 || k > x.meses_msi || f < desde || f >= hasta) return [];
      return [{ ...x, id: `${x.id}-${k}`, movId: x.id, msiK: k, fecha: f }];
    }));
  // Solo lo de tus tarjetas (y lo que entró sin tarjeta reconocida, para clasificarlo)
  const propios = movs.filter((m) => !(enCorte && m.origen === "Saldo inicial")).filter((m) => !m.cuenta_id || cuentas.some((c) => c.id === m.cuenta_id)).map((m) => (m.meses_msi && m.tipo === "gasto"
    ? { ...m, movId: m.id, msiK: kEn(m, enCorte ? mesesPeriodo[0] : mesISO(m.fecha)), compra: true } : m));
  const filtrados = [...propios, ...cuotas, ...programadas].sort((a, b) => b.fecha.localeCompare(a.fecha)).filter((m) => {
    if (cuentaFiltro && m.cuenta_id !== cuentaFiltro) return false;
    const esSub = m.programada || !!subDe(m);
    if (filtro === "gasto" && (m.tipo !== "gasto" || m.movId || esSub)) return false;
    if (filtro === "mensualidad" && !(m.msiK >= 1)) return false;
    if (filtro === "suscripcion" && !esSub) return false;
    if (filtro === "devolucion" && m.tipo === "gasto") return false;
    if (q) {
      const t = `${m.descripcion ?? ""} ${m.comercio ?? ""} ${textoCategoria(m)} ${m.cuenta?.nombre ?? ""} ${m.familiar?.nombre ?? ""}`.toLowerCase();
      if (!t.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  // Lo mismo que se ve en cada fila: tu parte y, si es a meses, la mensualidad
  const montoMostrado = (m: Mov) => { const v = lineaMov(m, uid, nombres).monto; return m.movId ? v / m.meses_msi : v; };
  const grupos: [string, Mov[]][] = [];
  for (const m of filtrados) {
    const g = grupos.find((x) => x[0] === m.fecha);
    if (g) g[1].push(m); else grupos.push([m.fecha, [m]]);
  }
  // Lo que suma al corte, con las mismas reglas que la base (_corte_montos): montos completos, cada mensualidad por su parte
  // y las suscripciones esperadas. En el periodo abierto, lo que tiene fecha futura todavía no suma.
  const sumaAlCorte = (m: Mov) => m.movId ? (m.msiK < 1 ? 0 : montoMensualidad(Number(m.monto), m.meses_msi, m.msiK)) : !m.programada && m.fecha > hoy ? 0 : Number(m.monto);
  const cargos = enCorte ? filtrados.filter((m) => m.tipo === "gasto").reduce((a, m) => a + sumaAlCorte(m), 0) : 0;
  const abonos = enCorte ? filtrados.filter((m) => m.tipo !== "gasto").reduce((a, m) => a + sumaAlCorte(m), 0) : 0;
  const esperado = enCorte ? filtrados.filter((m) => m.programada).reduce((a, m) => a + Number(m.monto), 0) : 0;
  const textoPeriodo = enCorte ? `${fechaCorta(iniCorte!)} – ${fechaCorta(finCorte!)}` : modo === "rango" ? `${fechaCorta(desde)} – ${fechaCorta(masDias(hasta, -1))}` : nombreMes(mes);
  const elegirCuenta = (id: string) => {
    setCuentaFiltro(id);
    const c = cuentas.find((x) => x.id === id);
    // Una tarjeta se ve por corte, para que su total sea el mismo que en Tarjetas; si elegiste fechas, se respetan
    if (modo !== "rango") setModo(c?.dia_corte ? "corte" : "mes");
    setCorteFin(null);
  };
  const preset = (d: string, h: string) => { setRDesde(d); setRHasta(h); };
  // Lo que suma cada fila tal como se ve (tu parte; las mensualidades por su parte). No cuentan los programados
  // ni las compras a meses cuya primera mensualidad cae el mes siguiente.
  const valor = (m: Mov) => ((m.programada && !enCorte) || (enCorte && !m.movId && !m.programada && m.fecha > hoy) || (m.movId && m.msiK < 1) ? 0 : lineaMov(m, uid, nombres).signo * montoMostrado(m));
  const entro = filtrados.reduce((a, m) => a + Math.max(0, valor(m)), 0);
  const salio = filtrados.reduce((a, m) => a + Math.max(0, -valor(m)), 0);
  const nomCuenta = cuentas.find((c) => c.id === cuentaFiltro)?.nombre;
  const resumenFiltros = [nomCuenta ?? "Todas las tarjetas", enCorte ? "Periodo de corte" : modo === "rango" ? "Por fechas" : "Por mes"];
  const filtrada = filtro !== "todo" || !!q || (!!cuentaFiltro && !enCorte);
  const cuantos = filtrados.filter((m) => !m.programada).length;
  const devuelto = enCorte ? abonos : entro;
  const cifra = fmt(enCorte ? (filtrada ? cargos - abonos : Math.max(0, cargos - abonos)) : salio - entro, false);
  const conFiltros = !!cuentaFiltro || modo !== "mes";

  return (
    <>
      <Cabeza titulo="Movimientos" volver accion={
        <button className="boton-icono" aria-label={buscando ? "Cerrar búsqueda" : "Buscar movimientos"} aria-expanded={buscando}
          onClick={() => { if (buscando) setQ(""); setBuscando(!buscando); }}><MagnifyingGlass size={22} /></button>
      } />
      {/* En computadora: búsqueda, filtros y resumen en una columna fija a la izquierda; la lista a la derecha */}
      <div className="mov-rejilla sin-cajas">
      <div className="mov-controles">
      {buscando && <input className="buscador" type="search" enterKeyHint="search" autoFocus aria-label="Buscar movimientos" onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} placeholder="Buscar comercio, categoría, tarjeta…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="filtros-inicio">
        <button type="button" className={"filtros-resumen" + (conFiltros ? " activos" : "")} aria-expanded={filtrosAbiertos} onClick={() => setFiltrosAbiertos(!filtrosAbiertos)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>{resumenFiltros[0]}</span><span className="sep">·</span><span>{resumenFiltros[1]}</span>
        </button>
        {filtrosAbiertos && (
          <div className="filtros-panel">
            <div className="sub">Tarjeta</div>
            <div className="chips-filtro">
              <button type="button" aria-pressed={!cuentaFiltro} onClick={() => elegirCuenta("")}>Todas</button>
              {listaCuentas.map((c) => <button type="button" key={c.id} aria-pressed={cuentaFiltro === c.id} onClick={() => elegirCuenta(c.id)}>{c.nombre}</button>)}
            </div>
            <div className="sub">Periodo</div>
            <Segmentos etiqueta="Periodo" valor={enCorte ? "corte" : modo === "corte" ? "mes" : modo} onCambio={(v) => { setModo(v); setCorteFin(null); }} opciones={[
              { v: "mes", t: "Por mes" }, { v: "rango", t: "Por fechas" }, ...(diaCorte ? [{ v: "corte" as const, t: "Periodo de corte" }] : []),
            ]} />
            {!diaCorte && <p className="nota mt-n6">Elige una tarjeta de crédito para ver sus periodos de corte.</p>}
          </div>
        )}
      </div>
      {enCorte ? (
        <>
          <div className="selector-mes">
            <button onClick={() => setCorteFin(fechaCorte(diaCorte!, sumarMes(mesISO(finCorte!), -1), movidos))} aria-label="Periodo anterior">‹</button>
            <span>{textoPeriodo}</span>
            <button onClick={() => setCorteFin(fechaCorte(diaCorte!, sumarMes(mesISO(finCorte!), 1), movidos))} aria-label="Periodo siguiente">›</button>
          </div>
          <p className="nota mt-n6">{finCorte! >= hoy ? `Periodo abierto: cierra el ${fechaLarga(finCorte!)}.` : `Estado de cuenta con corte el ${fechaLarga(finCorte!)}.`} Incluye las mensualidades que se facturan en ese corte.</p>
        </>
      ) : modo === "rango" ? (
        <>
          <div className="dos">
            <label className="campo"><span>Desde</span><input type="date" value={rDesde} max={rHasta} onChange={(e) => e.target.value && setRDesde(e.target.value)} /></label>
            <label className="campo"><span>Hasta</span><input type="date" value={rHasta} min={rDesde} onChange={(e) => e.target.value && setRHasta(e.target.value)} /></label>
          </div>
          <div className="chips mt-n6 mb-12">
            <button className="boton chico claro" onClick={() => preset(masDias(hoy, -6), hoy)}>7 días</button>
            <button className="boton chico claro" onClick={() => preset(masDias(hoy, -29), hoy)}>30 días</button>
            <button className="boton chico claro" onClick={() => preset(sumarMes(mesISO(), -2), hoy)}>3 meses</button>
            <button className="boton chico claro" onClick={() => preset(sumarMes(mesISO(), -5), hoy)}>6 meses</button>
            <button className="boton chico claro" onClick={() => preset(`${hoy.slice(0, 4)}-01-01`, hoy)}>Este año</button>
          </div>
        </>
      ) : <SelectorMes mes={mes} onCambio={setMes} />}
      <div className="filtros-desliza"><Segmentos etiqueta="Filtrar" valor={filtro} onCambio={setFiltro} opciones={[
        { v: "todo", t: "Todo" }, { v: "gasto", t: "Gastos" }, { v: "mensualidad", t: "Mensualidades" }, { v: "suscripcion", t: "Suscripciones" }, { v: "devolucion", t: "Devoluciones" },
      ]} /></div>
      {/* Con algo sin cargar no se muestra el total: saldría incompleto */}
      {!cargando && !fallo && extras === "listas" && (!enCorte || corte) && grupos.length > 0 && (
        <section className="mov-total" aria-label={`Resumen de ${textoPeriodo}`}>
          <p>{enCorte && !filtrada ? finCorte! >= hoy ? `Llevas para el ${fechaCorta(finCorte!)}` : `Corte del ${fechaCorta(finCorte!)}` : filtrada ? "Total con estos filtros" : `Total de ${textoPeriodo}`}</p>
          <p className="corte-cifra" style={{ "--n": cifra.length } as React.CSSProperties}>{cifra}</p>
          <p>{cuantos} {cuantos === 1 ? "movimiento" : "movimientos"}{devuelto > 0.004 && <>{`, ${fmt(enCorte ? cargos : salio, false)} de cargos menos `}<b className="positivo">{fmt(devuelto, false)}</b> de devoluciones</>}.</p>
          {esperado > 0.004 && <p className="nota">Incluye {fmt(esperado, false)} de suscripciones que aún no se registran.</p>}
          {corte && !filtrada && corte.total_banco !== null && Math.abs(Number(corte.total_banco) - Number(corte.calculado)) >= 1 && (
            <p className="nota">Tu estado de cuenta dice {fmt(corte.total_banco, false)}. <Link to={`/revisar/${cuentaFiltro}`}>Revisar corte</Link></p>)}
          {!enCorte && <p className="nota">Es tu parte de cada uno. Los programados no cuentan hasta que llegan.</p>}
        </section>
      )}
      </div>
      <div className="mov-lista">
      {!cargando && (fallo || extras === "fallo" || falloCorte) && (
        <div className="aviso rojo mt-0 mb-14" role="alert"><span>{fallo ? "No se pudieron cargar los movimientos. Revisa tu conexión." : "Faltan las mensualidades o suscripciones: no se pudieron cargar."}</span>
          <button className="boton chico claro" onClick={reintentar}>Reintentar</button></div>
      )}
      {cargando ? <Cargando /> : fallo ? null : grupos.length === 0 ? (
        <div className="lista"><div className="vacio">{cuentaFiltro ? "Nada en esta tarjeta en este periodo." : "Nada registrado en este periodo."} <Link to="/nuevo">Agrega un movimiento</Link>.</div></div>
      ) : grupos.map(([fecha, lista]) => (
        <section key={fecha}>
          <div className="fecha-grupo">
            <span>{fechaLarga(fecha)}{enCorte && fecha === finCorte && lista.some((m) => m.movId && !m.compra) ? " · corte" : ""}</span>
            {(() => { const t = lista.reduce((a, m) => a + valor(m), 0); return lista.length > 1 && Math.abs(t) >= 0.005 ? <span className={"num" + (t > 0 ? " positivo" : "")}>{t > 0 ? "+" : "−"}{fmt(Math.abs(t))}</span> : null; })()}
          </div>
          <div className="lista">
            {lista.map((m) => {
              if (m.programada) return (
                <Link className="fila programada" key={m.id} to="/suscripciones">
                  <span className="ico" aria-hidden="true"><CalendarDots size={20} /></span>
                  <div className="cuerpo">
                    <div className="titulo">{m.descripcion}</div>
                    <div className="detalle"><span className="etiq">Programada</span>Suscripción{m.cuenta?.nombre ? ` · ${m.cuenta.nombre}` : ""}{m.fecha < hoy ? " · no ha llegado" : ""}</div>
                  </div>
                  <div className="monto">−{fmt(m.monto)}</div>
                </Link>
              );
              const l = lineaMov(m, uid, nombres);
              if (m.movId) l.monto = l.monto / m.meses_msi;
              const editable = m.tipo !== "liquidacion" && (l.mio || l.miParte);
              const Fila: any = editable ? Link : "div";
              const disputa = (m.repartos ?? []).some((r: any) => r.estado === "disputa");
              const fila = (
                <Fila className={"fila" + (m.movId && !m.compra ? " cuota" : "")} key={m.id} {...(editable ? { to: `/editar/${m.movId ?? m.id}` } : {})}>
                  <IconoMov m={m} />
                  <div className="cuerpo">
                    <div className="titulo">{l.titulo}</div>
                    <div className="detalle">
                      {m.revisar && <span className="etiq roja">Por revisar</span>}
                      {disputa && <span className="etiq roja">En disputa</span>}
                      {m.movId ? (m.msiK >= 1 ? <span className="etiq">Mensualidad {m.msiK} de {m.meses_msi}</span>
                        : <span className="etiq">{m.meses_msi} MSI · 1ª mensualidad el próximo mes</span>) : null}
                      {m.tipo === "gasto" && (!m.movId || m.compra) && (m.fecha_compra || m.fecha > hoy) && <span className="etiq">Aplazado{m.fecha_compra ? ` · compra ${fechaCorta(m.fecha_compra)}` : ""}</span>}
                      {subDe(m) && <span className="etiq">Suscripción</span>}
                      {(m.repartos?.length > 0) && <span className="etiq verde">Compartido</span>}
                      {(m.partes?.length > 0) && <span className="etiq">Dividido</span>}
                      {m.familiar && <span className="etiq">{m.familiar.nombre}</span>}
                      {m.movId ? `Compra de ${fmt(m.monto)}${!m.compra ? ` del ${fechaCorta(comprasMsi.find((x) => x.id === m.movId)?.fecha ?? m.fecha)}` : ""}${m.cuenta?.nombre ? ` · ${m.cuenta.nombre}` : ""}` : (l.nota || l.detalle)}
                    </div>
                  </div>
                  <div className={"monto " + (l.signo > 0 ? "positivo" : "")}>
                    {l.signo > 0 ? "+" : l.signo < 0 ? "−" : ""}{fmt(l.monto)}
                  </div>
                </Fila>
              );
              // Solo tus movimientos (no las mensualidades ni lo que registró tu pareja) se deslizan
              if (!(editable && l.mio && !m.movId)) return fila;
              const conCategoria = m.tipo === "gasto";
              return (
                <div key={m.id}>
                  <FilaDeslizable
                    izquierda={conCategoria ? { etiqueta: "Categoría", clase: "categoria", alTocar: () => setCatEdit({ id: m.id, tipo: m.tipo, valor: m.categoria_id ?? null }) } : undefined}
                    derecha={{ etiqueta: borrando === m.id ? "Sí, borrar" : "Borrar", clase: "borrar", alTocar: () => borrarMov(m.id) }}>
                    {fila}
                  </FilaDeslizable>
                  {catEdit && catEdit.id === m.id && (
                    <div className="cat-rapida">
                      <SelectorCategoria cats={categorias} tipo={catEdit.tipo} valor={catEdit.valor} onCambio={(v) => setCatEdit((c) => (c ? { ...c, valor: v } : c))} uid={uid} />
                      <div className="flex gap-8">
                        <button className="boton chico claro crece" onClick={() => setCatEdit(null)}>Cancelar</button>
                        <button className="boton chico crece" onClick={guardarCategoria}>Guardar</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      </div>
      </div>
    </>
  );
}

export function IconoMov({ m }: { m: Mov }) {
  if (m.tipo === "transferencia") return <span className="ico" aria-hidden="true"><ArrowsLeftRight size={20} /></span>;
  if (m.tipo === "liquidacion") return <span className="ico" aria-hidden="true"><Handshake size={20} /></span>;
  if (m.tipo === "reembolso") return <span className="ico cuenta-ahorro" aria-hidden="true"><HandCoins size={20} /></span>;
  const c = m.categoria;
  if (!c) return <IconoCategoria nombre={m.tipo === "ingreso" ? "Ingreso" : "Otros"} />;
  return <IconoCategoria nombre={c.padre?.nombre ?? c.nombre} icono={c.padre ? c.padre.icono : c.icono} />;
}
