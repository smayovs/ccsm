import { useState } from "react";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Campo, Entrada } from "../ui";
import { errorTexto } from "../util";

export default function Bienvenida() {
  const { recargar } = useApp();
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function listo(e: React.FormEvent) {
    e.preventDefault(); setError(""); setOcupado(true);
    const r = await sb.rpc("crear_hogar", { p_nombre_hogar: "Mis tarjetas", p_mi_nombre: nombre });
    setOcupado(false);
    if (r.error) setError(errorTexto(r.error)); else await recargar();
  }

  return (
    <Entrada lema="Te damos la bienvenida.">
      <h1>Empecemos</h1>
      <p>Dinos cómo te llamas y agrega tu primera tarjeta.</p>
      <form onSubmit={listo}>
        <Campo etiqueta="Tu nombre">
          <input required value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="given-name" />
        </Campo>
        <button className="boton ancho" disabled={ocupado}>Empezar</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="nota">Se crean tus categorías, reglas para Apple Pay y la lista de personas a las que les cobras. Todo se puede editar después.</p>
    </Entrada>
  );
}
