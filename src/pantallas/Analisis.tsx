import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Cargando, Seccion, Segmentos } from "../ui";
import { CaretRight } from "../phosphor";
import { IconoCuenta } from "../iconos";
import { fechaCorta, fechaCorte, fmt, hoyISO, mesCorto, mesISO, nombreMes, sumarMes } from "../util";
import { BarrasApiladas, type Serie } from "../graficas";
import { agruparCategorias, DesgloseCategorias } from "../desglose";
import { comoCategorias, liberaciones, mesesConHistoria, porPersona, suma, type FilaCorte } from "../analisis";
import { cargarMsi, type CompraMsi } from "../msi";

type Vista = "corte" | "futuro" | "quien" | "que";
const TIPOS: Serie[] = [{ nombre: "Compras", clase: "s1" }, { nombre: "Meses", clase: "s2" }, { nombre: "Suscripciones", clase: "s3" }, { nombre: "Sin detallar", clase: "s0" }];
const QUIEN: Serie[] = [{ nombre: "Tuyo", clase: "s1" }, { nombre: "De otros", clase: "s3" }];
const deClase = (l: FilaCorte[], c: string) => suma(l.filter((f) => f.clase === c));
const porTipo = (l: FilaCorte[]) => [deClase(l, "compra"), deClase(l, "msi"), deClase(l, "suscripcion"), deClase(l, "banco")];
const mayuscula = (t: string) => t[0].toUpperCase() + t.slice(1);
const soloMes = (m: string) => nombreMes(m).split(" ")[0];

// Análisis por corte: cuánto se va en cada uno, lo que ya está comprometido, cuánto es tuyo y de otros, y en qué se va
export default function Analisis() {
  const { cuentas, familiares } = useApp();
  const [filas, setFilas] = useState<FilaCorte[] | null>(null);
  const [msi, setMsi] = useState<CompraMsi[] | null>([]); // null: no se pudieron cargar
  const [fallo, setFallo] = useState(false);
  const [vista, setVista] = useState<Vista>("corte");
  const [cuenta, setCuenta] = useState("");
  const [mesSel, setMesSel] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [alcance, setAlcance] = useState<"mio" | "todo">("mio");
  const hoy = hoyISO(), actual = mesISO();

  const cargar = useCallback(async () => {
    setFallo(false);
    const [r, m] = await Promise.all([sb.rpc("analisis_cortes", { p_desde: sumarMes(actual, -11), p_hasta: sumarMes(actual, 11) }), cargarMsi().catch(() => null)]);
    if (r.error) return setFallo(true);
    setFilas(((r.data ?? []) as any[]).map((x) => ({ ...x, monto: Number(x.monto) }))); setMsi(m);
  }, [actual]);
  useEffect(() => { cargar().catch(() => setFallo(true)); }, [cargar]);

  const visibles = useMemo(() => (filas ?? []).filter((f) => cuentas.some((c) => c.id === f.cuenta_id) && (!cuenta || f.cuenta_id === cuenta)), [filas, cuentas, cuenta]);
  // Fecha en que corta cada tarjeta en ese mes; abierto = todavía no corta
  const corteDe = (id: string, mes: string) => { const c = cuentas.find((x) => x.id === id); return c?.dia_corte ? fechaCorte(c.dia_corte, mes, c.cortes) : mes; };
  const abierto = (f: { cuenta_id: string; mes: string }) => corteDe(f.cuenta_id, f.mes) > hoy;

  if (!filas) return <><Cabeza titulo="Análisis" />{fallo ? <div className="aviso rojo mt-0" role="alert"><span>No se pudo cargar tu análisis. Revisa tu conexión.</span><button className="boton chico" onClick={() => cargar().catch(() => setFallo(true))}>Reintentar</button></div> : <Cargando />}</>;

  const futuras = visibles.filter(abierto);
  const primeroAbierto = futuras.map((f) => f.mes).sort()[0];
  const meses = vista === "futuro"
    ? primeroAbierto ? Array.from({ length: 12 }, (_, k) => sumarMes(primeroAbierto, k)).filter((m) => m <= sumarMes(actual, 11)) : []
    : mesesConHistoria(visibles, actual);
  const base = vista === "futuro" ? futuras : visibles;
  const del = (m: string) => base.filter((f) => f.mes === m);
  const mes = mesSel && meses.includes(mesSel) ? mesSel : vista === "futuro" ? meses[0] : meses[meses.length - 1];
  const cambiarVista = (v: Vista) => { setVista(v); setMesSel(null); setCat(null); };

  const lista = mes ? del(mes) : [];
  const enCurso = vista !== "futuro" && lista.some(abierto);
  const total = Math.max(0, suma(lista));
  const i = meses.indexOf(mes ?? "");
  const anterior = i > 0 && vista !== "futuro" ? meses[i - 1] : null;
  // Frase de comparación con el corte anterior
  const contra = (ahora: number, antes: number) => {
    if (!anterior || antes < 0.5) return null;
    const d = ahora - antes;
    return Math.abs(d) < 1 ? <>Igual que en {soloMes(anterior)}</> : <><b>{fmt(Math.abs(d), false)}</b> {d > 0 ? "más" : "menos"} que en {soloMes(anterior)}</>;
  };
  const nota = enCurso ? <> · faltan tarjetas por cortar</> : null;

  // En qué se va
  const deAlcance = (l: FilaCorte[]) => comoCategorias(alcance === "mio" ? l.filter((f) => !f.familiar_id) : l);
  const enCat = (l: ReturnType<typeof deAlcance>) => cat ? l.filter((f) => { const c = f.categoria_id ?? "sin"; return c === cat || f.sub_id === cat || (!f.sub_id && cat === `${c}:general`); }) : l;
  const cats = agruparCategorias(deAlcance(lista));
  const nombreCat = !cat ? null : cats.map((c) => c.clave === cat ? c.nombre : c.subs.find((s) => s.clave === cat) && `${c.nombre} › ${c.subs.find((s) => s.clave === cat)!.nombre}`).find(Boolean) ?? "Categoría";
  const quien = porPersona(lista);

  const series: Serie[] = vista === "quien" ? QUIEN : vista === "que" ? [{ nombre: nombreCat ?? (alcance === "mio" ? "Lo tuyo" : "Todo el corte"), clase: "s1" }]
    : TIPOS.filter((_, k) => k < 3 || base.some((f) => f.clase === "banco" && f.monto > 1));
  const datos = meses.map((m) => {
    const l = del(m);
    return { mes: m, valores: vista === "quien" ? [porPersona(l).tuyo, porPersona(l).otros] : vista === "que" ? [suma(enCat(deAlcance(l)))] : porTipo(l).slice(0, series.length), total: vista === "que" ? suma(enCat(deAlcance(l))) : suma(l) };
  });
  const [compras, mens, sus, banco] = porTipo(lista);
  const dev = -deClase(lista, "devolucion");
  const porTarjeta = cuentas.map((c) => ({ c, monto: Math.max(0, suma(lista.filter((f) => f.cuenta_id === c.id))) })).filter((x) => x.monto > 0.5).sort((a, b) => b.monto - a.monto);
  const nombreCuenta = cuentas.find((c) => c.id === cuenta)?.nombre;
  const libera = liberaciones((msi ?? []).filter((x) => !cuenta || x.cuenta === nombreCuenta));
  const valorQue = suma(enCat(deAlcance(lista)));

  // Lo principal de cada vista va en el primer campo; su desglose o la otra parte, en el segundo
  const cifra = fmt(vista === "quien" ? quien.tuyo : vista === "que" ? valorQue : total, false);
  const parteTuya = total > 0 ? Math.min(1, Math.max(0, quien.tuyo / total)) : 0;
  const etiqueta = !mes ? "" : vista === "corte" ? `Cortes de ${nombreMes(mes)}` : vista === "futuro" ? `Comprometido en ${nombreMes(mes)}`
    : vista === "quien" ? `Lo tuyo en ${nombreMes(mes)}` : `${nombreCat ?? (alcance === "mio" ? "Lo tuyo" : "Todo el corte")} en ${nombreMes(mes)}`;
  const frase = !mes ? null : vista === "corte" ? <>{contra(total, Math.max(0, suma(anterior ? del(anterior) : []))) ?? "Es tu primer corte con compras"}{nota}</>
    : vista === "futuro" ? mes === meses[0] ? "El siguiente corte de cada tarjeta, con lo registrado hasta hoy" : "Lo que ya se va a cobrar aunque no compres nada más"
    : vista === "quien" ? <>{contra(quien.tuyo, anterior ? porPersona(del(anterior)).tuyo : 0) ?? "Tu parte de estos cortes"}{nota}</>
    : <>{contra(valorQue, anterior ? suma(enCat(deAlcance(del(anterior)))) : 0) ?? "Por mes de corte"}{nota}</>;

  return (
    <>
      <div className="corte corte-detalle corte-analisis" style={{ "--x": vista === "quien" ? `${42 + parteTuya * 24}%` : "58%" } as React.CSSProperties}>
        <section className="corte-pagar" aria-label="Resumen">
          <Cabeza titulo="Análisis" />
          <div className="filtros-desliza"><Segmentos etiqueta="Qué ver" valor={vista} onCambio={cambiarVista} opciones={[
            { v: "corte", t: "Cortes" }, { v: "futuro", t: "Por venir" }, { v: "quien", t: "De quién" }, { v: "que", t: "En qué" }]} /></div>
          <label className="campo"><span className="oculto-visual">Tarjeta</span>
            <select value={cuenta} onChange={(e) => { setCuenta(e.target.value); setCat(null); }}>
              <option value="">Todas las tarjetas</option>
              {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select></label>
          {fallo && <p role="alert"><b>No se pudo actualizar.</b></p>}
          {mes ? <>
            <p>{etiqueta}</p>
            <p className="corte-cifra" style={{ "--n": cifra.length } as React.CSSProperties}>{cifra}</p>
            <p>{frase}</p>
          </> : <p>{vista === "futuro" ? "Nada comprometido en los próximos cortes." : "Aún no hay cortes con compras registradas."}</p>}
        </section>
        <section className="corte-listo" aria-label="Desglose">
          {!mes && <p>{vista === "futuro" ? "Aquí verás tus compras a meses, tus suscripciones y lo que ya compraste para los cortes que vienen." : "Registra un gasto y aquí verás cada corte."}</p>}
          {mes && (vista === "corte" || vista === "futuro") && <>
            <h2>De qué se compone</h2>
            <dl className="corte-suma">
              <div><dt>Compras</dt><dd>{fmt(compras, false)}</dd></div>
              <div><dt>Meses sin intereses</dt><dd>{fmt(mens, false)}</dd></div>
              <div><dt>Suscripciones</dt><dd>{fmt(sus, false)}</dd></div>
              {vista === "corte" && dev > 0.5 && <div><dt>Devoluciones</dt><dd>−{fmt(dev, false)}</dd></div>}
              {vista === "corte" && Math.abs(banco) > 1 && <div><dt>Diferencia con el banco</dt><dd>{banco < 0 ? "−" : ""}{fmt(Math.abs(banco), false)}</dd></div>}
            </dl>
          </>}
          {mes && vista === "quien" && <>
            <h2>De otros</h2>
            <p className="corte-media">{fmt(quien.otros, false)}</p>
            <p>{total > 0 ? `Es tuyo el ${Math.round(parteTuya * 100)}% de ${fmt(total, false)}.` : "Sin cargos en este corte."}</p>
          </>}
          {mes && vista === "que" && <>
            <h2>El corte completo</h2>
            <p className="corte-media">{fmt(total, false)}</p>
            <p>{total > 0 ? `Lo que ves es el ${Math.round((Math.max(0, valorQue) / total) * 100)}%.` : "Sin cargos en este corte."}</p>
          </>}
        </section>
      </div>
      {mes && (
        <div className="corte-abajo">
          {/* En computadora: la gráfica y el desglose lado a lado */}
          <div className="columnas-2 analisis-cols">
          <Seccion titulo={vista === "futuro" ? "Próximos cortes" : "Corte a corte"} ayuda="Toca un mes para ver su detalle" accion={cat && <button className="enlace-chico boton-texto" onClick={() => setCat(null)}>Ver todo</button>}>
            <div className="panel mt-0"><BarrasApiladas datos={datos} series={series} sel={mes} onSel={setMesSel} titulo={vista === "futuro" ? "Comprometido por mes de corte" : "Total por mes de corte"} /></div>
          </Seccion>

          {vista === "corte" && (
            <Seccion titulo="Por tarjeta" contador={porTarjeta.length} ayuda={mayuscula(nombreMes(mes))}>
              <div className="lista">
                {porTarjeta.length === 0 && <div className="vacio">Sin cargos en este corte.</div>}
                {porTarjeta.map(({ c, monto }) => (
                  <Link key={c.id} className="fila" to={`/cuenta/${c.id}`}>
                    <IconoCuenta tipo="credito" conjunta={!c.propietario_id} />
                    <div className="cuerpo"><div className="titulo">{c.nombre}</div>
                      <div className="detalle">{abierto({ cuenta_id: c.id, mes }) ? "Corta el" : "Cortó el"} {fechaCorta(corteDe(c.id, mes))}</div>
                      <div className="barra"><span style={{ width: `${(monto / porTarjeta[0].monto) * 100}%` }} /></div></div>
                    <div className="monto">{fmt(monto, false)}</div>
                    <CaretRight size={16} className="flecha" aria-hidden="true" />
                  </Link>
                ))}
              </div>
              {Math.abs(banco) > 1 && <p className="nota">El banco cobró {fmt(Math.abs(banco), false)} {banco > 0 ? "más" : "menos"} de lo que tienes registrado.</p>}
            </Seccion>
          )}

          {vista === "futuro" && (
            <Seccion titulo="Cuándo se libera" contador={msi ? libera.length : undefined} ayuda="El último pago de tus compras a meses y lo que dejas de pagar cada mes">
              <div className="lista">
                {!msi ? <div className="vacio" role="alert">No se pudieron cargar tus compras a meses. <button className="enlace" onClick={() => cargar().catch(() => setFallo(true))}>Reintentar</button></div>
                  : libera.length === 0 && <div className="vacio">No tienes compras a meses activas.</div>}
                {libera.map((x) => (
                  <Link key={x.mes} className="fila" to="/msi">
                    <div className="cuerpo"><div className="titulo">{mayuscula(nombreMes(x.mes))}</div>
                      <div className="detalle entero">{x.lista.slice(0, 3).map((y) => y.descripcion || "Compra").join(", ")}{x.lista.length > 3 ? ` y ${x.lista.length - 3} más` : ""}</div></div>
                    <div className="monto positivo">{fmt(x.monto, false)}<small>al mes</small></div>
                    <CaretRight size={16} className="flecha" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </Seccion>
          )}

          {vista === "quien" && (
            <Seccion titulo="De otros" contador={quien.personas.length} ayuda={`Su parte en ${nombreMes(mes)}, la hayan pagado o no`}>
              <div className="lista">
                {quien.personas.length === 0 && <div className="vacio">Todo fue tuyo en este corte.</div>}
                {quien.personas.map((p) => (
                  <Link key={p.id} className="fila" to="/cobros">
                    <div className="cuerpo"><div className="titulo">{familiares.find((f) => f.id === p.id)?.nombre ?? "Otra persona"}</div>
                      <div className="detalle">{total > 0 ? `${Math.round((p.monto / total) * 100)}% del corte` : ""}</div>
                      <div className="barra"><span style={{ width: `${(p.monto / quien.personas[0].monto) * 100}%` }} /></div></div>
                    <div className="monto">{fmt(p.monto, false)}</div>
                    <CaretRight size={16} className="flecha" aria-hidden="true" />
                  </Link>
                ))}
              </div>
              <p className="nota">Las compras a meses cuentan por mensualidad en cada corte, aunque en Cobros hayas elegido cobrarlas completas.</p>
            </Seccion>
          )}

          {vista === "que" && (
            <Seccion titulo="Categorías" ayuda="Toca una para verla corte a corte">
              <Segmentos etiqueta="Qué contar" valor={alcance} onCambio={(v) => { setAlcance(v); setCat(null); }} opciones={[{ v: "mio", t: "Solo lo tuyo" }, { v: "todo", t: "Todo el corte" }]} />
              <div className="panel mt-0">{cats.length ? <DesgloseCategorias cats={cats} total={suma(deAlcance(lista))} sel={cat} onSel={setCat} /> : <div className="vacio">Sin cargos en este corte.</div>}</div>
            </Seccion>
          )}
          </div>
          <p className="nota mt-14">Todo va por mes de corte, no por fecha de compra: lo que compras después del corte entra al siguiente y cada mensualidad cuenta en el suyo.{vista !== "futuro" && meses.length > 0 && meses.length < 12 ? ` Empieza en ${mesCorto(meses[0])}, tu primer corte con compras registradas.` : ""}</p>
        </div>
      )}
    </>
  );
}
