import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { sb } from "../supabase";
import { useApp } from "../contexto";
import { Cabeza, Cargando, NoCargo, Seccion } from "../ui";
import { fechaCorta, fmt } from "../util";
import { IconoMov, SELECT_MOV, textoCategoria } from "./Movimientos";
import { CheckCircle } from "../phosphor";

// Cargos que entraron sin categoría o con una tarjeta que no se reconoció
export default function Pendientes({ onCambio }: { onCambio: (n: number) => void }) {
  const { uid, cuentas } = useApp();
  const [revisar, setRevisar] = useState<any[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const cargar = () => {
    setFallo(false);
    sb.from("movimientos").select(SELECT_MOV).eq("creado_por", uid).eq("revisar", true).order("fecha", { ascending: false }).then(({ data, error }) => {
      if (error) return setFallo(true);
      const lista = (data ?? []).filter((m: any) => !m.cuenta_id || cuentas.some((c) => c.id === m.cuenta_id));
      setRevisar(lista); onCambio(lista.length);
    });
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
        <Seccion titulo="Por clasificar" contador={revisar.length} ayuda={<>Entraron sin categoría o con una tarjeta que no reconocí. Si el comercio es frecuente, agrégalo a <Link to="/ajustes/reglas">Reglas</Link>.</>}>
          <div className="lista">
            {revisar.map((m) => (
              <Link className="fila" key={m.id} to={`/editar/${m.id}`}>
                <IconoMov m={m} />
                <div className="cuerpo"><div className="titulo">{m.comercio || m.descripcion || "Sin descripción"}</div>
                  <div className="detalle">{fechaCorta(m.fecha)} · {m.cuenta?.nombre ?? "Tarjeta sin identificar"}{textoCategoria(m) ? ` · ${textoCategoria(m)}` : ""}</div></div>
                <div className="monto">{fmt(m.monto)}</div>
              </Link>
            ))}
          </div>
        </Seccion>
      )}
    </>
  );
}
