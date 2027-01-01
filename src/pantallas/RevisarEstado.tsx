import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Campo, Cargando, Segmentos, useUnaVez } from "../ui";
import { conDia, diasEntre, errorTexto, fechaCorta, fechaCorte, fmt, hoyISO, limpiarMonto, masDias, mensualidadEn, mesISO, montoMensualidad, sumarMes } from "../util";
import { lineaMov, SELECT_MOV, textoCategoria, type Mov } from "./Movimientos";
import { CalendarDots, FilePdf, PencilSimple, Plus } from "../phosphor";
import { ultimoCorte } from "../ajustes/saldosTarjeta";
import { anotarCorte, compararConPdf, cuadra, marcarPagado, type Corte, type Esperada, type LineaCorte } from "../cortes";
import { leerEstado, type EstadoLeido, type MsiLeida } from "../leerEstado";
import { textoDePdf } from "../pdfTexto";
import { RenglonesCargos, renglonVacio, type Guardado, type Renglon } from "../renglones";

type Verif = { movimiento_id: string; monto: number; fecha: string };
// Una línea del estado de cuenta: un cargo o devolución, o la mensualidad de una compra a meses en este corte
type Linea = { mov: Mov; fecha: string; monto: number; entra: boolean; msiK?: number };

const igual = (a: number, b: number) => Math.abs(a - b) < 0.005;
const dos = (x: number) => Math.round(x * 100) / 100;

// Revisar un corte, todo en un lugar: el total del banco contra lo registrado, cada cargo con su casilla (el PDF palomea lo
// que coincide), las suscripciones que se esperan, varios cargos a la vez y, al final, marcarlo como revisado y pagado.
// Lo palomeado se guarda (verificaciones); si después cambias el monto o la fecha del movimiento, vuelve a pedirse.
export default function RevisarEstado() {
  const { id: idRuta } = useParams();
  const [qs] = useSearchParams();
  const { cuentas, uid, otros, yo, familiares, aviso, recargar } = useApp();
  const nav = useNavigate();
  const unaVez = useUnaVez();
  const tarjetas = cuentas.filter((c) => c.tipo === "credito" && c.activa && c.dia_corte && (c.propietario_id === uid || !c.propietario_id));
  const id = idRuta && tarjetas.some((t) => t.id === idRuta) ? idRuta : tarjetas[0]?.id ?? "";
  const tarjeta = tarjetas.find((t) => t.id === id);
  const nombres = useMemo(() => Object.fromEntries([...otros, ...(yo ? [yo] : [])].map((m) => [m.user_id, m.nombre])), [otros, yo]);

  const movidos = tarjeta?.cortes;
  const diaCorte = tarjeta?.dia_corte ?? 0;
  const ultimo = diaCorte ? ultimoCorte(diaCorte, hoyISO(), movidos) : "";
  const mesUltimo = ultimo ? mesISO(ultimo) : "";
  // Mes del corte que se revisa; al abrir, el que pide el enlace o el último que ya cerró
  const [mesElegido, setMesFin] = useState<string | null>(/^\d{4}-\d{2}-01$/.test(qs.get("mes") ?? "") ? qs.get("mes") : null);
  const mesFin = mesElegido ?? mesUltimo;
  // Ajustar el periodo: "ini" es su primer día (el día después del corte anterior) y "fecha" el corte; el corte puede
  // aplicar solo a este mes o desde aquí en adelante (cambia el día de corte)
  const [ajuste, setAjuste] = useState<{ ini: string; fecha: string; alcance: "uno" | "siguientes" } | null>(null);
  const [guardandoCorte, setGuardandoCorte] = useState(false);
  const [version, setVersion] = useState(0);
  const recargarCorte = () => setVersion((v) => v + 1);
  // Todo lo del corte llega junto y lleva su clave: así nunca se mezcla un corte con los datos de otro
  const [datos, setDatos] = useState<{ clave: string; movs: Mov[]; msi: Mov[]; verifs: Record<string, Verif>; corte: Corte } | null>(null);
  const [orden, setOrden] = useState<"asc" | "desc">("asc");
  const [ver, setVer] = useState<"todos" | "pendientes">("todos");
  const [pdf, setPdf] = useState<{ url: string; nombre: string } | null>(null);
  const [leido, setLeido] = useState<EstadoLeido | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [avance, setAvance] = useState("");
  const aplicado = useRef<EstadoLeido | null>(null);
  // Número de la lectura en curso: si cambias de tarjeta, cierras el PDF o sales, la anterior se detiene y no se aplica
  const lectura = useRef(0);
  const soltarPdf = () => { lectura.current++; setPdf(null); setLeido(null); setLeyendo(false); setAvance(""); };
  useEffect(() => () => { lectura.current++; }, []);
  const [total, setTotal] = useState("");
  // Suscripción esperada que se está confirmando, con el monto y la fecha reales
  const [confirma, setConfirma] = useState<{ id: string; monto: string; fecha: string } | null>(null);
  // Renglones para agregar varios cargos sin salir de aquí
  const [renglones, setRenglones] = useState<Renglon[] | null>(null);
  const [fallo, setFallo] = useState("");

  const tarjetaAnterior = useRef(id);
  useEffect(() => {
    if (tarjetaAnterior.current === id) return;
    tarjetaAnterior.current = id;
    setMesFin(null); soltarPdf();
  }, [id]);
  useEffect(() => { setAjuste(null); setConfirma(null); setRenglones(null); setFallo(""); }, [id, mesFin]);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);

  // Periodo (ini, fin]: entre dos cortes, con su fecha real si alguno se movió
  const periodo = useMemo(() => (diaCorte && mesFin
    ? { ini: fechaCorte(diaCorte, sumarMes(mesFin, -1), movidos), fin: fechaCorte(diaCorte, mesFin, movidos) } : null), [diaCorte, mesFin, movidos]);
  const clave = periodo ? `${id}|${periodo.ini}|${periodo.fin}` : "";

  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    Promise.all([
      sb.from("movimientos").select(SELECT_MOV).eq("cuenta_id", id).in("tipo", ["gasto", "ingreso", "reembolso"])
        .gt("fecha", periodo.ini).lte("fecha", periodo.fin).order("fecha").order("created_at"),
      sb.from("movimientos").select(SELECT_MOV).eq("tipo", "gasto").eq("cuenta_id", id).not("meses_msi", "is", null).lte("fecha", periodo.fin),
      sb.from("verificaciones").select("movimiento_id, monto, fecha").eq("cuenta_id", id).eq("corte", periodo.fin),
      sb.rpc("resumen_corte", { p_cuenta: id, p_mes: mesFin }),
    ]).then(([m, x, v, c]) => {
      if (!vigente) return;
      const e = m.error ?? x.error ?? v.error ?? c.error;
      if (e) return setFallo(/fetch|network|load failed/i.test(errorTexto(e)) ? "Revisa tu conexión." : errorTexto(e));
      setFallo("");
      const corte = c.data as Corte;
      setDatos({ clave, movs: m.data ?? [], msi: x.data ?? [], corte, verifs: Object.fromEntries(((v.data ?? []) as Verif[]).map((y) => [y.movimiento_id, y])) });
      setTotal(corte.total_banco === null ? "" : String(corte.total_banco));
    });
    return () => { vigente = false; };
  }, [clave, version]);

  const listo = datos?.clave === clave ? datos : null;
  const verifs = listo?.verifs ?? {};
  const corte = listo?.corte ?? null;
  const setVerifs = (v: Record<string, Verif>) => setDatos((x) => (x && x.clave === clave ? { ...x, verifs: v } : x));

  // Las compras a meses no se listan como cargo completo: en su lugar va la mensualidad que factura este corte
  const lineas: Linea[] = (listo?.movs ?? [])
    .filter((m) => m.origen !== "Saldo inicial" && !(m.tipo === "gasto" && m.meses_msi))
    .map((m) => ({ mov: m, fecha: m.fecha, monto: Number(m.monto), entra: m.tipo !== "gasto" }));
  const mensualidades: Linea[] = periodo ? (listo?.msi ?? []).flatMap((x) => {
    const k = mensualidadEn(x.fecha, mesISO(periodo.fin), diaCorte, movidos);
    return k >= 1 && k <= x.meses_msi ? [{ mov: x, fecha: x.fecha, monto: montoMensualidad(Number(x.monto), x.meses_msi, k), entra: false, msiK: k }] : [];
  }) : [];
  const esperadas = corte?.esperadas ?? [];
  const titulo = (m: Mov) => lineaMov(m, uid, nombres).titulo as string;

  // ---------- Lo que dice el PDF ----------
  // Un corte se mueve unos días por festivos; con más diferencia, lo más probable es que el PDF sea de otra tarjeta
  const delMismoCorte = !!leido && !!periodo && (!leido.fechaCorte || Math.abs(diasEntre(leido.fechaCorte, periodo.fin)) <= 5);
  const comparacion = useMemo(() => {
    if (!leido || !delMismoCorte || !listo) return null;
    const ls: LineaCorte[] = [
      ...lineas.map((l) => ({ id: l.mov.id, fecha: l.fecha, monto: l.monto, entra: l.entra, texto: `${l.mov.comercio ?? ""} ${l.mov.descripcion ?? ""}` })),
      ...mensualidades.map((l) => ({ id: l.mov.id, fecha: l.fecha, monto: l.monto, entra: false, texto: l.mov.descripcion || l.mov.comercio || "", meses: l.mov.meses_msi, k: l.msiK })),
      ...esperadas.map((e) => ({ id: e.suscripcion_id, fecha: e.fecha, monto: Number(e.monto), entra: false, texto: e.servicio, esperada: true })),
    ];
    return compararConPdf(leido, ls);
  }, [leido, delMismoCorte, listo]);

  // Con un plan con intereses (Liverpool), el banco pide liquidarlo para no generar intereses; aquí cuenta su mensualidad
  const totalPdf = leido?.pagoNoIntereses == null ? null : dos(leido.pagoNoIntereses - (leido.financiado?.quita ?? 0));

  // Al leer un PDF, una sola vez: palomea lo que coincide y toma el total y la fecha límite del banco
  useEffect(() => {
    if (!comparacion || !leido || !periodo || aplicado.current === leido) return;
    aplicado.current = leido;
    (async () => {
      const nuevas = [...lineas, ...mensualidades].filter((l) => comparacion.coinciden.includes(l.mov.id) && estado(l) !== "si");
      const filas = nuevas.map((l) => ({ cuenta_id: id, movimiento_id: l.mov.id, corte: periodo.fin, monto: l.monto, fecha: l.fecha }));
      const r = await Promise.all([
        filas.length ? sb.from("verificaciones").upsert(filas, { onConflict: "movimiento_id,corte" }) : { error: null },
        totalPdf !== null ? anotarCorte(id, mesFin, { total_banco: totalPdf }) : { error: null },
        leido.fechaLimite && corte?.fecha_pago && leido.fechaLimite !== corte.fecha_pago && leido.fechaLimite > periodo.fin
          ? sb.from("fechas_corte").upsert({ cuenta_id: id, corte: periodo.fin, fecha_pago: leido.fechaLimite }) : { error: null },
      ]);
      const e = r.find((x) => x.error)?.error;
      if (e) aviso("No se pudo guardar lo del PDF: " + errorTexto(e));
      else aviso(comparacion.coinciden.length ? `${comparacion.coinciden.length} ${comparacion.coinciden.length === 1 ? "cargo coincide" : "cargos coinciden"} con el PDF` : "PDF leído");
      recargarCorte();
    })();
  }, [comparacion]);

  async function elegirPdf(f: File | undefined) {
    if (!f) return;
    const esta = ++lectura.current;
    setPdf({ url: URL.createObjectURL(f), nombre: f.name });
    setLeido(null); setFallo(""); setAvance(""); setLeyendo(true);
    try {
      const e = leerEstado(await textoDePdf(f, (p, de) => {
        if (esta !== lectura.current) throw new Error("Lectura cancelada");
        setAvance(`Este banco manda el PDF como imagen: reconociendo la página ${p} de ${de}. Puede tardar un minuto.`);
      }));
      if (esta !== lectura.current) return;
      // El PDF manda: si es de otro corte de esta tarjeta, se abre ese
      if (e.fechaCorte && mesISO(e.fechaCorte) <= mesUltimo && mesISO(e.fechaCorte) >= sumarMes(mesUltimo, -36)) setMesFin(mesISO(e.fechaCorte));
      setLeido(e);
    } catch (e) {
      if (esta === lectura.current) aviso("No pude leer el PDF: " + errorTexto(e));
    } finally { if (esta === lectura.current) { setLeyendo(false); setAvance(""); } }
  }

  if (!tarjetas.length) return (<><Cabeza titulo="Revisar corte" volver /><p className="vacio">Aún no tienes tarjetas de crédito con día de corte.</p></>);

  // Palomeado solo si sigue igual a como se palomeó
  function estado(l: Linea): "si" | "no" | "cambio" {
    const v = verifs[l.mov.id];
    if (!v) return "no";
    return igual(Number(v.monto), l.monto) && v.fecha === l.fecha ? "si" : "cambio";
  }
  const abierto = !!periodo && periodo.fin > hoyISO();
  const todas = [...lineas, ...mensualidades];
  const hechas = todas.filter((l) => estado(l) === "si").length;
  const porVerificar = todas.length + esperadas.length;
  const suma = (ls: { monto: number }[]) => dos(ls.reduce((s, l) => s + Number(l.monto), 0));
  const cargos = suma(lineas.filter((l) => !l.entra)), abonos = suma(lineas.filter((l) => l.entra));
  const enApp = Math.max(0, dos(cargos + suma(mensualidades) + suma(esperadas) - abonos));
  const banco = corte?.total_banco ?? null;
  const dif = banco === null ? null : dos(Number(banco) - enApp);
  const anterior = !!tarjeta?.cortes_desde && mesFin < tarjeta.cortes_desde; // de antes de la casilla: cuenta como pagado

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

  async function anotar(cambio: Parameters<typeof anotarCorte>[2], texto: string) {
    const { error } = await anotarCorte(id, mesFin, cambio);
    if (error) aviso("No se pudo guardar: " + errorTexto(error)); else aviso(texto);
    recargarCorte();
  }
  function guardarTotal() {
    const nuevo = total.trim() === "" ? null : Number(total);
    if (nuevo === banco || (nuevo !== null && Number.isNaN(nuevo))) return;
    anotar({ total_banco: nuevo }, nuevo === null ? "Total del banco borrado" : "Total del banco guardado");
  }

  // Confirmar una suscripción registra su cargo (dividido igual que la suscripción) y lo deja palomeado
  async function confirmarSuscripcion(e: Esperada) {
    if (!confirma || !periodo) return;
    const monto = Number(confirma.monto);
    if (!(monto > 0) || !confirma.fecha) return aviso("Escribe el monto y la fecha del cobro.");
    const { data: ps, error: e0 } = await sb.from("suscripcion_partes").select("familiar_id, monto").eq("suscripcion_id", e.suscripcion_id);
    if (e0) return aviso("No se pudo registrar: " + errorTexto(e0));
    const partes = (ps ?? []).map((x) => ({ familiar_id: x.familiar_id, monto: dos(Number(x.monto) * (monto / Number(e.monto))) }));
    const { data: nuevo, error } = await sb.rpc("guardar_movimiento", {
      p_id: null, p_partes: partes.length ? partes : null,
      p_mov: { tipo: "gasto", monto, fecha: confirma.fecha, cuenta_id: id, categoria_id: e.categoria_id, descripcion: e.servicio, origen: "Suscripción" },
    });
    if (error) return aviso("No se pudo registrar: " + errorTexto(error));
    const { error: e1 } = await sb.from("verificaciones").insert({ cuenta_id: id, movimiento_id: nuevo, corte: periodo.fin, monto, fecha: confirma.fecha });
    aviso(e1 ? `${e.servicio} registrada, pero sin palomear: márcala en la lista` : `${e.servicio} registrada`);
    setConfirma(null); recargarCorte();
  }
  async function omitirSuscripcion(e: Esperada) {
    const { error } = await sb.from("suscripciones_omitidas").insert({ suscripcion_id: e.suscripcion_id, mes: mesISO(e.fecha) });
    aviso(error ? "No se pudo guardar: " + errorTexto(error) : `${e.servicio} no cuenta en este corte`);
    setConfirma(null); recargarCorte();
  }

  // Lo agregado con los renglones queda palomeado en este corte (de una compra a meses, su mensualidad)
  async function alAgregar(gs: Guardado[]) {
    if (!periodo) return;
    const filas = gs.flatMap((g) => {
      const k = g.meses_msi ? mensualidadEn(g.fecha, mesFin, diaCorte, movidos) : 0;
      if (g.meses_msi && (k < 1 || k > g.meses_msi)) return [];
      return [{ cuenta_id: id, movimiento_id: g.id, corte: periodo.fin, fecha: g.fecha, monto: g.meses_msi ? montoMensualidad(Number(g.monto), g.meses_msi, k) : Number(g.monto) }];
    });
    const { error } = filas.length ? await sb.from("verificaciones").insert(filas) : { error: null };
    if (error) aviso("Los cargos se guardaron, pero sin palomear: márcalos en la lista");
    setRenglones(null); recargarCorte();
  }
  // El banco lleva otro «pago N de M»: la fecha de la compra se ajusta para que este corte cobre el pago N
  async function corregirPago(mov: string, k: number) {
    const { error } = await sb.from("movimientos").update({ fecha: sumarMes(mesFin, -(k - 1)) }).eq("id", mov);
    aviso(error ? "No se pudo corregir: " + errorTexto(error) : `Corregida: pago ${k} en este corte`);
    recargarCorte();
  }

  // El periodo empieza el día después del corte anterior, que debe quedar en el mes anterior; el corte, en su mes
  const mesAnt = mesFin ? sumarMes(mesFin, -1) : "";
  const errorPeriodo = !ajuste || !mesFin ? "" : !ajuste.ini || !ajuste.fecha ? "Elige las dos fechas."
    : mesISO(masDias(ajuste.ini, -1)) !== mesAnt ? "El periodo debe empezar después de un corte del mes anterior."
    : mesISO(ajuste.fecha) !== mesFin ? "La fecha de corte debe quedar en el mismo mes."
    : ajuste.ini > ajuste.fecha ? "El inicio debe ser antes del corte." : "";

  async function guardarCorte() {
    if (!ajuste || !periodo || !diaCorte || !mesFin || errorPeriodo) return;
    setGuardandoCorte(true);
    const dia = Number(ajuste.fecha.slice(8, 10));
    const corteAnt = masDias(ajuste.ini, -1);
    // El inicio mueve el corte anterior (solo ese mes)
    const r0 = corteAnt !== periodo.ini ? await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesAnt, p_fecha: corteAnt }) : { error: null };
    // Desde aquí en adelante: cambia el día de corte (los cortes anteriores conservan su fecha) y este corte queda en la fecha elegida
    const r1 = r0.error ? r0 : ajuste.alcance === "siguientes" ? await sb.rpc("cambiar_dia_corte", { p_cuenta: id, p_dia: dia, p_desde: mesFin }) : { error: null };
    const r2 = r1.error ? r1 : await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesFin, p_fecha: ajuste.fecha });
    setGuardandoCorte(false);
    if (r2.error) { await recargar(); recargarCorte(); return aviso("No se pudo cambiar: " + errorTexto(r2.error)); }
    aviso(ajuste.alcance === "siguientes" ? `Ahora corta el día ${dia}` : `Periodo del ${fechaCorta(ajuste.ini)} al ${fechaCorta(ajuste.fecha)} guardado`);
    setAjuste(null);
    await recargar();
    recargarCorte();
  }
  async function volverARegla() {
    if (!mesFin || !periodo || !diaCorte) return;
    const r1 = periodo.ini !== conDia(mesAnt, diaCorte) ? await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesAnt, p_fecha: null }) : { error: null };
    const { error } = r1.error ? r1 : await sb.rpc("mover_corte", { p_cuenta: id, p_mes: mesFin, p_fecha: null });
    if (error) return aviso("No se pudo cambiar: " + errorTexto(error));
    aviso(`El periodo vuelve a cortar el día ${diaCorte}`);
    setAjuste(null);
    await recargar();
    recargarCorte();
  }

  const ordenar = (ls: Linea[]) => [...ls]
    .filter((l) => ver === "todos" || estado(l) !== "si")
    .sort((a, b) => (orden === "asc" ? a.fecha.localeCompare(b.fecha) : b.fecha.localeCompare(a.fecha)));
  const personasDe = (m: Mov) => [m.familiar_id, ...(m.partes ?? []).map((p: any) => p.familiar_id)].filter(Boolean)
    .map((f: string) => familiares.find((x) => x.id === f)?.nombre ?? "Otra persona");

  const lista = (ls: Linea[], vacio: string) => {
    const fs = ordenar(ls);
    return (
      <div className="lista">
        {fs.length === 0 && <div className="vacio">{ls.length ? "Todo está palomeado." : vacio}</div>}
        {fs.map((l) => {
          const e = estado(l);
          const cat = textoCategoria(l.mov);
          return (
            <div className={"fila revisar-fila" + (e === "si" ? " hecha" : "")} key={l.mov.id}>
              <label className="revisar-check">
                <input type="checkbox" checked={e === "si"} onChange={() => palomear(l)} />
                <span className="cuerpo">
                  <span className="titulo">{titulo(l.mov)}</span>
                  <span className="detalle">
                    {l.msiK && <span className="etiq">{l.msiK} de {l.mov.meses_msi}</span>}
                    {e === "cambio" && <span className="etiq ambar">Cambió, revísalo</span>}
                    {personasDe(l.mov).map((p) => <span className="etiq" key={p}>{p}</span>)}
                    {fechaCorta(l.fecha)}{l.msiK ? ` · compra de ${fmt(l.mov.monto)}` : l.entra ? " · devolución o abono" : cat ? ` · ${cat}` : ""}
                  </span>
                </span>
                <span className={"monto" + (l.entra ? " positivo" : "")}>{l.entra ? "−" : ""}{fmt(l.monto)}</span>
              </label>
              <Link className="boton-icono chico" to={`/editar/${l.mov.id}`} aria-label={`Editar ${titulo(l.mov)}`}><PencilSimple size={18} /></Link>
            </div>
          );
        })}
      </div>
    );
  };

  const faltantes = comparacion?.faltan ?? [];
  const faltanMeses = comparacion?.faltanMeses ?? [];
  const cuantosFaltan = faltantes.length + faltanMeses.length;
  // Una compra a meses se agrega con su fecha si con ella este corte cobra el pago que dice el banco; si no, con la que lo hace coincidir
  const renglonMeses = (p: MsiLeida): Renglon => ({ ...renglonVacio(p.fecha && mensualidadEn(p.fecha, mesFin, diaCorte, movidos) === p.n ? p.fecha : sumarMes(mesFin, -(p.n - 1))),
    descripcion: p.descripcion, monto: String(p.monto ?? dos((p.mensualidad ?? 0) * p.m)), meses: String(p.m) });
  // El banco puede cobrar en este corte algo comprado un día antes de que empezara
  const enPeriodo = (f: string) => (!periodo ? f : f <= periodo.ini ? masDias(periodo.ini, 1) : f > periodo.fin ? periodo.fin : f);
  const fechaFalta = periodo ? (hoyISO() < periodo.fin ? hoyISO() : periodo.fin) : hoyISO();
  const abrirRenglones = (r: Renglon[]) => setRenglones(r);

  return (
    <div className={"revisar sin-cajas" + (pdf ? " con-pdf" : "")}>
      <div className="revisar-lista">
        <Cabeza titulo="Revisar corte" volver />
        {tarjetas.length > 1 && (
          <div className="filtros-desliza mb-12">
            <Segmentos etiqueta="Tarjeta" opciones={tarjetas.map((t) => ({ v: t.id, t: t.nombre }))} valor={id}
              onCambio={(v) => nav(`/revisar/${v}`, { replace: true })} />
          </div>
        )}
        {fallo && <div className="aviso rojo mt-0 mb-14" role="alert"><span>{corte ? "No se pudo actualizar: ves lo último que cargó." : "No se pudo cargar este corte."} {fallo}</span><button className="boton chico claro" onClick={recargarCorte}>Reintentar</button></div>}
        {!periodo || !corte ? !fallo && <Cargando /> : (<>
          <div className="selector-mes">
            <button onClick={() => setMesFin(sumarMes(mesFin, -1))} disabled={mesFin <= sumarMes(mesUltimo, -36)} aria-label="Corte anterior">‹</button>
            <span>{abierto ? `Periodo abierto · corta el ${fechaCorta(periodo.fin)}` : `Corte del ${fechaCorta(periodo.fin)}`}</span>
            <button onClick={() => setMesFin(sumarMes(mesFin, 1))} disabled={mesFin > mesUltimo} aria-label="Corte siguiente">›</button>
          </div>
          <div className="flex-entre revisar-corte">
            <p className="nota mt-0">
              {tarjeta?.nombre} · del {fechaCorta(masDias(periodo.ini, 1))} al {fechaCorta(periodo.fin)}
              {(periodo.fin !== conDia(mesFin, diaCorte) || periodo.ini !== conDia(mesAnt, diaCorte)) && <> · <span className="etiq ambar">Periodo ajustado</span></>}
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
              <p className="nota mt-0">Como viene en tu estado de cuenta. Normalmente corta el día {diaCorte}; el inicio es el día después del corte anterior.</p>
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
              {(periodo.fin !== conDia(mesFin, diaCorte) || periodo.ini !== conDia(mesAnt, diaCorte)) && (
                <p className="nota"><button className="enlace-chico" onClick={volverARegla}>Regresar el periodo al día {diaCorte}</button></p>
              )}
            </section>
          )}

          <section className="revisar-avance" aria-label="Cuadre con el banco">
            <div className="flex-entre">
              <b>{abierto ? "Lo que llevas" : "Contra tu estado de cuenta"}</b>
              {!abierto && <label className="enlace-chico revisar-pdf-boton">
                <FilePdf size={18} aria-hidden="true" /> {leyendo ? "Leyendo…" : pdf ? "Cambiar PDF" : "Leer PDF del banco"}
                <input type="file" accept="application/pdf" hidden onChange={(e) => { elegirPdf(e.target.files?.[0]); e.target.value = ""; }} />
              </label>}
            </div>
            <div className="cuadre">
              {!abierto && <label>
                <span className="k">Total del banco</span>
                <input inputMode="decimal" enterKeyHint="done" placeholder="$0" value={total} onChange={(e) => setTotal(limpiarMonto(e.target.value))}
                  onBlur={guardarTotal} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
              </label>}
              <div><span className="k">En la app</span><span className="v num">{fmt(enApp)}</span></div>
            </div>
            {!abierto && (dif === null
              ? <p className="nota mb-0">Escribe el <b>pago para no generar intereses</b> de tu estado de cuenta, o lee el PDF, para saber si cuadra.</p>
              : <p className={"cuadre-dif " + (cuadra(dif) ? "si" : "no")} role="status">{cuadra(dif) ? <b>Cuadra con el banco</b>
                  : dif > 0 ? <>Te faltan por registrar <b>{fmt(dif)}</b></> : <>Tienes de más <b>{fmt(-dif)}</b> Algo de aquí no viene en el banco.</>}</p>)}
            <div className="comp-total mt-12">
              <div><div className="k">Cargos</div><div className="v num">{fmt(cargos)}</div></div>
              <div><div className="k">Mensualidades</div><div className="v num">{fmt(suma(mensualidades))}</div></div>
              <div><div className="k">{abonos > 0 && !esperadas.length ? "Devoluciones" : "Suscripciones por confirmar"}</div>
                <div className={"v num" + (abonos > 0 && !esperadas.length ? " positivo" : "")}>{abonos > 0 && !esperadas.length ? `−${fmt(abonos)}` : fmt(suma(esperadas))}</div></div>
            </div>
            {abonos > 0 && esperadas.length > 0 && <p className="nota mb-0">Menos {fmt(abonos)} de devoluciones.</p>}
            <div className="barra"><span style={{ width: `${porVerificar ? (hechas / porVerificar) * 100 : 0}%` }} /></div>
            <p className="nota mb-0">{porVerificar > 0 && hechas === porVerificar ? "Todo verificado." : `${hechas} de ${porVerificar} verificados.`}</p>
            {pdf && <a className="enlace-chico solo-movil" href={pdf.url} target="_blank" rel="noreferrer">Ver {pdf.nombre}</a>}
          </section>

          {leido && !delMismoCorte && leido.fechaCorte && <div className="aviso rojo"><span>El PDF es del corte del {fechaCorta(leido.fechaCorte)}; aquí ves el del {fechaCorta(periodo.fin)}. No tomé nada de él: revisa que sea de {tarjeta?.nombre}.</span></div>}
          {leido && delMismoCorte && leido.fechaCorte && leido.fechaCorte !== periodo.fin && !ajuste && (
            <div className="aviso"><span>El banco cortó el <b>{fechaCorta(leido.fechaCorte)}</b> y aquí está el {fechaCorta(periodo.fin)}.{" "}
              <button className="enlace-chico boton-texto" onClick={() => setAjuste({ ini: masDias(periodo.ini, 1), fecha: leido.fechaCorte!, alcance: "uno" })}>Ajustar el periodo</button></span></div>
          )}
          {leido && leido.pagoNoIntereses === null && !leido.movimientos.length && (
            <div className="aviso rojo"><span>No encontré cifras en este PDF. Puedes escribir el total y palomear a mano.</span></div>
          )}
          {avance && <p className="nota" role="status">{avance}</p>}
          {comparacion && leido?.control && (
            <div className="aviso rojo"><span>No leí completo el PDF:{" "}
              {leido.control.cargos && <>los cargos suman {fmt(leido.control.cargos.leido)} y el banco dice {fmt(leido.control.cargos.banco)}. </>}
              {leido.control.meses && <>Las mensualidades suman {fmt(leido.control.meses.leido)} y el banco dice {fmt(leido.control.meses.banco)}. </>}
              Compara la lista con el PDF antes de agregar.</span></div>
          )}
          {comparacion && leido?.financiado && totalPdf !== null && leido.pagoNoIntereses !== null && (
            <div className="aviso"><span>El banco pide {fmt(leido.pagoNoIntereses)} porque incluye liquidar <b>{leido.financiado.plan}</b>. Puse <b>{fmt(totalPdf)}</b>, con solo su mensualidad.{" "}
              {banco !== leido.pagoNoIntereses && <button className="enlace-chico boton-texto" onClick={() => anotar({ total_banco: leido.pagoNoIntereses }, "Total del banco guardado")}>Usar {fmt(leido.pagoNoIntereses)}</button>}</span></div>
          )}
          {comparacion && leido?.avisos?.map((t) => <div className="aviso" key={t}><span>{t}</span></div>)}
          {comparacion?.otroPago.map((x) => (
            <div className="aviso" key={x.id}><span><b>{x.texto || "Compra a meses"}</b>: el banco va en el pago {x.n} y la app en el {mensualidades.find((l) => l.mov.id === x.id)?.msiK}.{" "}
              <button className="enlace-chico boton-texto" onClick={() => corregirPago(x.id, x.n)}>Corregir</button></span></div>
          ))}

          {cuantosFaltan > 0 && !renglones && (<>
            <h2>En el banco y no aquí <span className="contador">{cuantosFaltan}</span></h2>
            <div className="lista">
              {faltantes.map((p, i) => (
                <div className="fila" key={i}>
                  <div className="cuerpo"><div className="titulo">{p.descripcion}</div><div className="detalle">{fechaCorta(p.fecha)}{p.abono ? " · devolución o abono" : ""}</div></div>
                  <div className={"monto" + (p.abono ? " positivo" : "")}>{p.abono ? "−" : ""}{fmt(p.monto)}</div>
                </div>
              ))}
              {faltanMeses.map((p, i) => (
                <div className="fila" key={"m" + i}>
                  <div className="cuerpo"><div className="titulo">{p.descripcion}</div>
                    <div className="detalle"><span className="etiq">{p.n} de {p.m}</span>{p.fecha ? fechaCorta(p.fecha) : ""}{p.monto ? ` · compra de ${fmt(p.monto)}` : ""}</div></div>
                  <div className="monto">{fmt(p.mensualidad ?? 0)}</div>
                </div>
              ))}
            </div>
            <button className="boton ancho mt-12" onClick={() => abrirRenglones([...faltantes.map((p) => ({ ...renglonVacio(enPeriodo(p.fecha)), descripcion: p.descripcion, monto: String(p.monto), meses: p.abono ? "devolucion" : "" })), ...faltanMeses.map(renglonMeses)])}>
              <Plus size={18} aria-hidden="true" /> Revisar y agregar {cuantosFaltan === 1 ? "este cargo" : `estos ${cuantosFaltan}`}
            </button>
          </>)}

          <div className="revisar-controles">
            <Segmentos etiqueta="Orden" valor={orden} onCambio={setOrden} opciones={[{ v: "asc", t: "Más antiguos" }, { v: "desc", t: "Más recientes" }]} />
            <Segmentos etiqueta="Mostrar" valor={ver} onCambio={setVer} opciones={[{ v: "todos", t: "Todos" }, { v: "pendientes", t: "Por verificar" }]} />
          </div>

          {esperadas.length > 0 && (<>
            <h2>Suscripciones por confirmar <span className="contador">{esperadas.length}</span></h2>
            <div className="lista">
              {esperadas.map((e) => {
                const enPdf = comparacion?.enPdf.find((x) => x.id === e.suscripcion_id);
                const futura = e.fecha > hoyISO();
                const abierta = confirma?.id === e.suscripcion_id;
                return (
                  <div key={e.suscripcion_id + e.fecha}>
                    <div className="fila revisar-fila">
                      <label className="revisar-check">
                        <input type="checkbox" checked={false} disabled={futura} aria-expanded={abierta}
                          onChange={() => setConfirma(abierta ? null : { id: e.suscripcion_id, monto: String(enPdf?.monto ?? e.monto), fecha: enPdf?.fecha ?? e.fecha })} />
                        <span className="cuerpo">
                          <span className="titulo">{e.servicio}</span>
                          <span className="detalle">{enPdf && <span className="etiq verde">Viene en el PDF</span>}{futura ? `Se cobra el ${fechaCorta(e.fecha)}` : `Se esperaba el ${fechaCorta(e.fecha)}`}</span>
                        </span>
                        <span className="monto">{fmt(e.monto)}</span>
                      </label>
                    </div>
                    {abierta && confirma && (
                      <div className="confirma-sub">
                        <div className="dos">
                          <Campo etiqueta="Lo que cobraron"><input inputMode="decimal" autoFocus value={confirma.monto} onChange={(x) => setConfirma({ ...confirma, monto: limpiarMonto(x.target.value) })} /></Campo>
                          <Campo etiqueta="Fecha"><input type="date" min={masDias(periodo.ini, 1)} max={periodo.fin} value={confirma.fecha} onChange={(x) => setConfirma({ ...confirma, fecha: x.target.value })} /></Campo>
                        </div>
                        <div className="acciones mt-0">
                          <button className="boton claro" onClick={unaVez(() => omitirSuscripcion(e))}>No cuenta este mes</button>
                          <button className="boton" onClick={unaVez(() => confirmarSuscripcion(e))}>Registrar cargo</button>
                        </div>
                        <p className="nota mb-0">Usa «No cuenta este mes» si no te la cobraron o si ya está en la lista con otro nombre.</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>)}

          <h2>Cargos <span className="contador">{lineas.length}</span></h2>
          {lista(lineas, "Sin cargos en este periodo.")}
          {renglones && tarjeta ? (
            <section className="revisar-avance mt-12" aria-label="Agregar cargos">
              <b>Agregar cargos a {tarjeta.nombre}</b>
              <p className="nota">Se guardan juntos y quedan palomeados en este corte.</p>
              <RenglonesCargos cuenta={tarjeta} inicial={renglones} periodo={{ desde: masDias(periodo.ini, 1), hasta: periodo.fin }} onGuardado={alAgregar} onCancelar={() => setRenglones(null)} />
            </section>
          ) : (
            <button className="boton claro ancho mt-12" onClick={() => abrirRenglones([renglonVacio(fechaFalta), renglonVacio(fechaFalta), renglonVacio(fechaFalta)])}>
              <Plus size={18} aria-hidden="true" /> Agregar cargos que faltan
            </button>
          )}

          <h2>Meses sin intereses <span className="contador">{mensualidades.length}</span></h2>
          {lista(mensualidades, "Sin mensualidades en este corte.")}
          <p className="nota">Cada compra a meses aparece con la mensualidad que cobra este corte. Si cambias el monto o la fecha de algo ya palomeado, vuelve a pedirse.</p>

          {!abierto && (
            <section className="lista mt-14" aria-label="Cerrar el corte">
              <label className="fila casilla-fila">
                <input type="checkbox" checked={corte.revisado} onChange={(e) => anotar({ revisado_at: e.target.checked ? new Date().toISOString() : null }, e.target.checked ? "Corte revisado" : "Corte por revisar")} />
                <span className="cuerpo"><span className="titulo">Revisado</span><span className="detalle">{dif !== null && !cuadra(dif) ? `Aún no cuadra por ${fmt(Math.abs(dif))}` : "Ya lo comparaste con el banco"}</span></span>
              </label>
              <label className="fila casilla-fila">
                <input type="checkbox" checked={corte.pagado} disabled={anterior} onChange={async (e) => {
                  const si = e.target.checked;
                  const { error } = await marcarPagado(id, mesFin, si);
                  aviso(error ? "No se pudo guardar: " + errorTexto(error) : si ? `${tarjeta?.nombre} pagada` : "Marcada como no pagada");
                  recargarCorte();
                }} />
                <span className="cuerpo"><span className="titulo">Pagada</span>
                  <span className="detalle">{anterior ? "Los cortes anteriores cuentan como pagados" : corte.fecha_pago ? `Límite ${fechaCorta(corte.fecha_pago)}` : ""}</span></span>
                <span className="monto">{fmt(banco ?? enApp)}</span>
              </label>
            </section>
          )}
        </>)}
      </div>
      {pdf ? (
        <aside className="revisar-visor" aria-label="Estado de cuenta en PDF">
          <div className="flex-entre revisar-visor-cabeza">
            <span className="sub">{pdf.nombre}</span>
            <button className="enlace-chico" onClick={soltarPdf}>Cerrar</button>
          </div>
          <iframe src={pdf.url} title="Estado de cuenta" />
        </aside>
      ) : (
        // En pantallas anchas el lugar del PDF queda listo: se abre con el botón o arrastrando el archivo
        <label className="revisar-visor sin-pdf" onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f?.type === "application/pdf") elegirPdf(f); }}>
          <FilePdf size={40} aria-hidden="true" />
          <b>Abre aquí el PDF del banco</b>
          <span className="nota">Haz clic o arrástralo: palomea lo que coincide y te dice qué falta. No se sube a ningún lado.</span>
          <input type="file" accept="application/pdf" hidden onChange={(e) => { elegirPdf(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      )}
    </div>
  );
}

