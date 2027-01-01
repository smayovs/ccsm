import { useEffect, useState } from "react";
import { MagicWand } from "../phosphor";
import { sb } from "../supabase";
import { useApp, nombreCategoria } from "../contexto";
import { Cabeza, Campo, Cargando, ConfirmarBorrar, NoCargo, Seccion, SelectorCategoria } from "../ui";
import { errorTexto } from "../util";

export default function Reglas() {
  const { uid, categorias, aviso } = useApp();
  const [lista, setLista] = useState<any[] | null>(null);
  const [palabra, setPalabra] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [fallo, setFallo] = useState(false);
  const cargar = () => sb.from("reglas").select("*").order("prioridad").order("palabra_clave").then(({ data, error }) => { setFallo(!!error); if (!error) setLista(data ?? []); });
  useEffect(() => { cargar(); }, []);

  async function agregar(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!palabra.trim() || !cat) return setError("Escribe la palabra y elige la categoría.");
    const { error } = await sb.from("reglas").insert({ palabra_clave: palabra.trim().toUpperCase(), categoria_id: cat, propietario_id: uid, prioridad: 0 });
    if (error) return setError(errorTexto(error));
    setPalabra(""); aviso("Regla agregada"); cargar();
  }
  async function borrar(id: string) {
    const { error } = await sb.from("reglas").delete().eq("id", id);
    if (error) return setError(errorTexto(error));
    cargar();
  }
  const visibles = (lista ?? []).filter((r) => !q || r.palabra_clave.includes(q.toUpperCase()) || nombreCategoria(categorias, r.categoria_id).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Cabeza titulo="Reglas de Apple Pay" volver />
      <p className="nota mt-n8">Si el nombre del comercio contiene la palabra, el pago se clasifica solo. Gana la regla más específica; las que agregues tú tienen prioridad.</p>
      <Seccion titulo="Nueva regla">
      <form onSubmit={agregar} className="panel mt-0">
        <Campo etiqueta="Palabra en el comercio"><input value={palabra} onChange={(e) => setPalabra(e.target.value)} placeholder="CHEDRAUI" autoCapitalize="characters" /></Campo>
        <SelectorCategoria cats={categorias} tipo="gasto" uid={uid} valor={cat} onCambio={setCat} />
        <button className="boton ancho">Agregar regla</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      </Seccion>
      <Seccion titulo="Reglas" contador={lista?.length}>
      {fallo && <NoCargo onReintentar={cargar}>No se pudieron cargar tus reglas. Revisa tu conexión.</NoCargo>}
      {!lista ? !fallo && <Cargando /> : <>
      <input className="buscador" type="search" aria-label="Buscar reglas" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="lista">
        {visibles.length === 0 && <div className="vacio">{q ? "Ninguna regla con esa palabra." : "Aún no hay reglas."}</div>}
        {visibles.map((r) => (
          <div className="fila envolver" key={r.id}>
            <span className="ico" aria-hidden="true"><MagicWand size={20} /></span>
            <div className="cuerpo">
              <div className="titulo">{r.palabra_clave}</div>
              <div className="detalle">{nombreCategoria(categorias, r.categoria_id) || "Categoría borrada"}</div>
            </div>
            <ConfirmarBorrar chico etiqueta="Borrar" confirmar="Sí, borrar" onConfirmar={() => borrar(r.id)} />
          </div>
        ))}
      </div>
      </>}
      </Seccion>
    </>
  );
}
