import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Campo, Cargando, NoCargo, Seccion } from "../ui";
import { errorTexto, fechaCorta, fmt } from "../util";
import { CategoriasRapidas, useFrecuentes } from "../categoriasRapidas";
import { coincideRegla, palabraDeComercio } from "../reglas";
import { SELECT_MOV, type Mov } from "./Movimientos";
import { CaretDown, CaretRight, CheckCircle } from "../phosphor";

// Cargos que entraron sin categoría o con una tarjeta que no se reconoció
export default function Pendientes({ onCambio }: { onCambio: (n: number) => void }) {
  const { uid, cuentas } = useApp();
  const [revisar, setRevisar] = useState<any[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const frecuentes = useFrecuentes();
  const cargar = () => {
    setFallo(false);
    sb.from("movimientos").select(SELECT_MOV).eq("creado_por", uid).eq("revisar", true).order("fecha", { ascending: false }).then(({ data, error }) => {
      if (error) return setFallo(true);
      const lista = (data ?? []).filter((m: any) => !m.cuenta_id || cuentas.some((c) => c.id === m.cuenta_id));
      setRevisar(lista); onCambio(lista.length); setAbierto(lista[0]?.id ?? null);
    });
  };
  // Lo clasificado sale de la lista y se abre el siguiente
  const listos = (ids: string[]) => {
    const quedan = (revisar ?? []).filter((m) => !ids.includes(m.id));
    setRevisar(quedan); onCambio(quedan.length); setAbierto(quedan[0]?.id ?? null);
  };
  useEffect(cargar, [uid, cuentas, onCambio]);

  return (
    <>
      <Cabeza titulo="Pendientes" volver />
      {fallo ? <NoCargo onReintentar={cargar}>No se pudieron cargar tus pendientes. Revisa tu conexión.</NoCargo> : !revisar ? <Cargando /> : revisar.length === 0 ? (
        <div className="vacio-grande">
          <CheckCircle size={44} aria-hidden="true" />
          <div className="titulo">Todo en orden</div>
          <p className="nota">No hay cargos por clasificar.</p>
        </div>
      ) : (
        <Seccion titulo="Por clasificar" contador={revisar.length} ayuda="Entraron sin categoría o con una tarjeta que no reconocí">
          <div className="lista">
            {revisar.map((m) => (
              <div key={m.id} className="clasificar" data-abierto={abierto === m.id || undefined}>
                <button className="fila" aria-expanded={abierto === m.id} onClick={() => setAbierto(abierto === m.id ? null : m.id)}>
                  <div className="cuerpo"><div className="titulo">{m.comercio || m.descripcion || "Sin descripción"}</div>
                    <div className="detalle">{fechaCorta(m.fecha)} · {m.cuenta?.nombre ?? "Tarjeta sin identificar"}</div></div>
                  <div className="monto">{fmt(m.monto)}</div>
                  {abierto === m.id ? <CaretDown size={16} className="flecha" aria-hidden="true" /> : <CaretRight size={16} className="flecha" aria-hidden="true" />}
                </button>
                {abierto === m.id && <Clasificar m={m} lista={revisar} frecuentes={frecuentes} onListo={listos} />}
              </div>
            ))}
          </div>
        </Seccion>
      )}
    </>
  );
}

// Categoría (y tarjeta, si no se reconoció) ahí mismo. «Siempre así» guarda la regla y clasifica también los demás de ese comercio
function Clasificar({ m, lista, frecuentes, onListo }: { m: Mov; lista: Mov[]; frecuentes: string[]; onListo: (ids: string[]) => void }) {
  const { uid, cuentas, aviso } = useApp();
  const comercio = String(m.comercio || m.descripcion || "");
  // «Por clasificar» es donde el atajo deja lo que no reconoce: no es una elección tuya
  const [cat, setCat] = useState<string | null>(m.categoria && m.categoria.nombre !== "Por clasificar" ? m.categoria_id : null);
  const [cuenta, setCuenta] = useState<string>(m.cuenta_id ?? "");
  const [siempre, setSiempre] = useState(false);
  const [palabra, setPalabra] = useState(() => palabraDeComercio(comercio));
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const iguales = siempre ? lista.filter((x) => x.id !== m.id && x.cuenta_id && coincideRegla(x, palabra)) : [];

  async function guardar() {
    setError("");
    if (!cuenta) return setError("Elige la tarjeta.");
    if (!cat) return setError("Elige la categoría.");
    if (siempre && !coincideRegla(m, palabra)) return setError("La palabra debe tener al menos 3 letras y venir en el nombre del comercio.");
    setOcupado(true);
    const r = await sb.from("movimientos").update({ categoria_id: cat, cuenta_id: cuenta, revisar: false }).eq("id", m.id);
    if (r.error) { setOcupado(false); return setError(errorTexto(r.error)); }
    const ids = [m.id];
    let falla = "";
    if (siempre) {
      const p = palabra.trim().toUpperCase();
      // Si ya tenías una regla con esa palabra, se cambia en vez de dejar dos que se contradigan
      const ya = await sb.from("reglas").select("id").eq("propietario_id", uid).eq("palabra_clave", p).limit(1);
      const g = ya.error ? ya : ya.data?.length ? await sb.from("reglas").update({ categoria_id: cat, prioridad: 0 }).eq("id", ya.data[0].id)
        : await sb.from("reglas").insert({ palabra_clave: p, categoria_id: cat, propietario_id: uid, prioridad: 0 });
      if (g.error) falla = "Quedó clasificado, pero no se guardó la regla";
      else if (iguales.length) {
        const o = await sb.from("movimientos").update({ categoria_id: cat, revisar: false }).in("id", iguales.map((x) => x.id));
        if (o.error) falla = "La regla quedó, pero faltan los demás de este comercio"; else ids.push(...iguales.map((x) => x.id));
      }
    }
    setOcupado(false);
    aviso(falla || (ids.length > 1 ? `${ids.length} cargos clasificados` : siempre ? "Clasificado; los siguientes se clasifican solos" : "Cargo clasificado"));
    onListo(ids);
  }

  return (
    <div className="clasificar-campos">
      {!m.cuenta_id && (
        <Campo etiqueta="Tarjeta"><select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
          <option value="">Elige…</option>
          {cuentas.filter((c) => c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select></Campo>
      )}
      <CategoriasRapidas frecuentes={frecuentes} valor={cat} onCambio={setCat} />
      {comercio && <label className="casilla"><input type="checkbox" checked={siempre} onChange={(e) => setSiempre(e.target.checked)} /> Siempre así para este comercio</label>}
      {siempre && <Campo etiqueta="Palabra en el comercio" ayuda={`Los cargos de Apple Pay que la traigan se clasifican solos.${iguales.length ? ` También ${iguales.length === 1 ? "otro" : `otros ${iguales.length}`} de esta lista.` : ""}`}>
        <input value={palabra} onChange={(e) => setPalabra(e.target.value)} autoCapitalize="characters" autoCorrect="off" /></Campo>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones mt-0">
        <Link className="boton claro" to={`/editar/${m.id}`}>Editar todo</Link>
        <button type="button" className="boton" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar"}</button>
      </div>
    </div>
  );
}
