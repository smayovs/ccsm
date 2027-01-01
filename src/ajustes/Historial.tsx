import { useEffect, useState } from "react";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { borrarCache } from "../cache";
import { Cabeza, Campo, Seccion, Segmentos, useUnaVez } from "../ui";
import { errorTexto, fechaCorta, entregar, fmt, hoyISO, mesISO, nombreMes, sumarMes } from "../util";
import { aCsv, filasCargos, SELECT_HISTORIAL, todasLasPaginas, type Previa } from "../historial";

type Modo = "antiguo" | "todo";
const PALABRA = "BORRAR";

export default function Historial() {
  const { uid, cuentas, familiares, aviso, recargar } = useApp();
  const unaVez = useUnaVez();
  const tarjetas = cuentas.filter((c) => c.propietario_id === uid);
  const nombre = (id: string) => tarjetas.find((c) => c.id === id)?.nombre ?? "";

  // ── Descargar ──
  const [cual, setCual] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [bajando, setBajando] = useState(false);

  async function bajar(cuenta: string, ini = "", fin = "") {
    setBajando(true);
    try {
      const movs = await todasLasPaginas<any>((a, b) => {
        let q = sb.from("movimientos").select(SELECT_HISTORIAL).eq("creado_por", uid);
        if (cuenta) q = q.eq("cuenta_id", cuenta);
        if (ini) q = q.gte("fecha", ini);
        if (fin) q = q.lte("fecha", fin);
        return q.order("fecha").order("id").range(a, b);
      });
      if (!movs.length) return aviso("No hay movimientos con esos filtros");
      const titulo = `CCSM ${cuenta ? nombre(cuenta) : "historial"} ${hoyISO()}.csv`.replace(/[\\/:*?"<>|]/g, "");
      const listo = await entregar(new File([aCsv(filasCargos(movs, cuentas, familiares))], titulo, { type: "text/csv" }));
      if (listo) aviso(`${movs.length} ${movs.length === 1 ? "movimiento" : "movimientos"} en el archivo`);
    } catch (e) { aviso("No se pudo descargar: " + errorTexto(e)); } finally { setBajando(false); }
  }

  // ── Borrar ──
  const ultimo = sumarMes(mesISO(hoyISO()), -1); // el corte más reciente de cada tarjeta no se ofrece
  const [modo, setModo] = useState<Modo>("antiguo");
  const [tarjeta, setTarjeta] = useState("");
  const [mes, setMes] = useState(ultimo);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [palabra, setPalabra] = useState("");
  const [borrando, setBorrando] = useState(false);
  const [error, setError] = useState("");
  const alcance = { p_modo: modo, p_cuenta: tarjeta || null, p_hasta: modo === "antiguo" ? mes : null };
  // Si cambias qué borrar, hay que volver a revisar y confirmar
  useEffect(() => { setPrevia(null); setPalabra(""); setError(""); }, [modo, tarjeta, mes]);

  const revisar = unaVez(async () => {
    setBuscando(true); setError(""); setPalabra("");
    const { data, error } = await sb.rpc("historial_previa", alcance);
    setBuscando(false);
    if (error) return setError(errorTexto(error));
    setPrevia(data as Previa);
  });
  const borrar = unaVez(async () => {
    if (!previa || palabra.trim().toUpperCase() !== PALABRA) return;
    setBorrando(true); setError("");
    const { data, error } = await sb.rpc("borrar_historial", { ...alcance, p_n: previa.n, p_total: previa.total, p_confirmo: PALABRA });
    setBorrando(false);
    if (error) { setPrevia(null); setPalabra(""); return setError("No se borró nada. " + errorTexto(error)); }
    borrarCache();
    setPrevia(null); setPalabra("");
    aviso(`Se ${data === 1 ? "borró 1 movimiento" : `borraron ${data} movimientos`}`);
    recargar();
  });

  const meses = Array.from({ length: 36 }, (_, i) => sumarMes(ultimo, -i));
  const deQue = tarjeta ? nombre(tarjeta) : "todas tus tarjetas";
  const cargos = (n: number) => `${n} ${n === 1 ? "cargo" : "cargos"}`;
  const conserva = previa && modo === "antiguo" ? [
    previa.meses && `${cargos(previa.meses)} a meses que aún no terminan`,
    previa.te_deben && `${cargos(previa.te_deben)} que todavía te deben`,
    previa.sin_pagar && `${cargos(previa.sin_pagar)} de cortes sin marcar como pagados`,
  ].filter(Boolean) as string[] : [];

  return (
    <>
      <Cabeza titulo="Tu historial" volver />
      <Seccion titulo="Descargar" ayuda="Archivo CSV para Excel, Numbers o Google Sheets">
        <Campo etiqueta="Qué descargar">
          <select value={cual} onChange={(e) => setCual(e.target.value)}>
            <option value="">Todo</option>
            {tarjetas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Campo>
        <div className="dos">
          <Campo etiqueta="Desde (opcional)"><input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} /></Campo>
          <Campo etiqueta="Hasta (opcional)"><input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} /></Campo>
        </div>
        <button className="boton ancho" disabled={bajando} onClick={() => bajar(cual, desde, hasta)}>{bajando ? "Preparando…" : "Descargar CSV"}</button>
      </Seccion>

      <Seccion titulo="Borrar" ayuda="Primero ves qué se borraría; nada se borra hasta que lo confirmes">
        <Segmentos<Modo> etiqueta="Qué borrar" valor={modo} onCambio={setModo} opciones={[{ v: "antiguo", t: "Lo antiguo" }, { v: "todo", t: "Todo" }]} />
        <p className="nota mb-14">{modo === "antiguo"
          ? "Borra cargos de cortes ya pagados. Se conservan las compras a meses que no terminan, lo que te deben y los cortes sin pagar, así que lo que debes no cambia."
          : "Empieza de cero: borra también las compras a meses en curso, lo que te deben y los cortes sin pagar. Se quedan tus tarjetas, suscripciones, categorías, personas y reglas. Las suscripciones activas seguirán saliendo como esperadas."}</p>
        <Campo etiqueta="Tarjeta">
          <select value={tarjeta} onChange={(e) => setTarjeta(e.target.value)}>
            <option value="">Todas</option>
            {tarjetas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Campo>
        {modo === "antiguo" && (
          <Campo etiqueta="Hasta el corte de" ayuda="Incluye ese corte y los anteriores. El último corte de cada tarjeta siempre se conserva.">
            <select value={mes} onChange={(e) => setMes(e.target.value)}>{meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>
          </Campo>
        )}
        {!previa && <button className="boton claro ancho" disabled={buscando} onClick={revisar}>{buscando ? "Revisando…" : "Ver qué se borraría"}</button>}

        {previa && previa.n === 0 && <p className="nota" role="status">No hay nada que borrar con esa selección.{conserva.length > 0 && ` Se conservan ${conserva.join(", ")}.`}</p>}
        {previa && previa.n > 0 && (
          <div className="panel por-borrar" role="group" aria-label="Confirmar borrado">
            <p className="mt-0" role="status"><b>Se borrarán {previa.n} {previa.n === 1 ? "movimiento" : "movimientos"} por {fmt(previa.total)}</b> de {deQue}
              {previa.desde && previa.hasta && <>, del {fechaCorta(previa.desde)} de {previa.desde.slice(0, 4)} al {fechaCorta(previa.hasta)} de {previa.hasta.slice(0, 4)}</>}
              {previa.cortes > 0 && <>, y los datos guardados de {previa.cortes} {previa.cortes === 1 ? "corte" : "cortes"} (total del banco y marcas de pagado o revisado, que no van en el CSV)</>}.</p>
            {modo === "todo" && !tarjeta && <p className="nota">Incluye los movimientos de débito, ingresos y transferencias de antes, que la app ya no muestra.</p>}
            {conserva.length > 0 && <p className="nota">Se conservan {conserva.join(", ")}.</p>}
            <p className="error mb-10">No se puede deshacer.</p>
            <button className="boton claro ancho" disabled={bajando} onClick={() => bajar(tarjeta)}>{bajando ? "Preparando…" : "Descargar una copia antes"}</button>
            <div className="mt-12">
              <Campo etiqueta={`Escribe ${PALABRA} para confirmar`}>
                <input value={palabra} onChange={(e) => setPalabra(e.target.value)} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
              </Campo>
            </div>
            <div className="flex gap-8">
              <button className="boton claro" disabled={borrando} onClick={() => { setPrevia(null); setPalabra(""); }}>Cancelar</button>
              <button className="boton peligro crece" disabled={borrando || palabra.trim().toUpperCase() !== PALABRA} onClick={borrar}>{borrando ? "Borrando…" : `Borrar ${previa.n} ${previa.n === 1 ? "movimiento" : "movimientos"}`}</button>
            </div>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </Seccion>
    </>
  );
}
