import { useEffect, useState } from "react";
import { IconoCuenta } from "../iconos";
import { Link, useNavigate, useParams } from "react-router-dom";
import { sb } from "../supabase";
import { useApp, type Cuenta } from "../contexto";
import { Cabeza, Campo, Cargando, ConfirmarBorrar, Interruptor, useUnaVez } from "../ui";
import { CaretRight, Plus } from "../phosphor";
import { errorRegla, reglaDe, reglaFila, ReglaPagoCampos, type ReglaEdit } from "./ReglaPagoCampos";
import { errorTexto, fmt, limpiarMonto } from "../util";

type Edit = { id: string; nombre: string; dia_corte: string; limite_credito: string; nombre_wallet: string; activa: boolean; regla: ReglaEdit };
const aEdit = (c: Cuenta): Edit => ({ id: c.id, nombre: c.nombre, dia_corte: String(c.dia_corte ?? ""), limite_credito: String(c.limite_credito ?? ""),
  nombre_wallet: c.nombre_wallet ?? "", activa: c.activa, regla: reglaDe(c) });

// Mis tarjetas: orden y datos de cada una. Con /cuenta/:id/editar abre directo esa tarjeta y al terminar regresa a su página
export default function Cuentas() {
  const { id: editarId } = useParams();
  const { uid, cuentas, recargar, aviso } = useApp();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const [ordenando, setOrdenando] = useState(false);
  const unaVez = useUnaVez();
  const nav = useNavigate();
  const mias = cuentas.filter((c) => c.propietario_id === uid || !c.propietario_id).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
  useEffect(() => { const c = editarId && cuentas.find((x) => x.id === editarId); if (c && !edit) setEdit(aEdit(c)); }, [editarId, cuentas]);
  const cerrar = () => { setError(""); if (editarId) nav(-1); else setEdit(null); };

  async function guardar() {
    if (!edit) return; setError("");
    if (!edit.nombre.trim()) return setError("Escribe el nombre de la tarjeta.");
    const corte = Number(edit.dia_corte);
    if (!(corte >= 1 && corte <= 31)) return setError("El día de corte va de 1 a 31.");
    const er = errorRegla(edit.regla);
    if (er) return setError(er);
    const { error } = await sb.from("cuentas").update({
      nombre: edit.nombre.trim(), dia_corte: corte, limite_credito: Number(edit.limite_credito) || null,
      nombre_wallet: edit.nombre_wallet.trim() || null, activa: edit.activa, ...reglaFila(edit.regla),
    }).eq("id", edit.id);
    if (error) return setError(errorTexto(error));
    aviso("Tarjeta guardada"); await recargar(); cerrar();
  }
  async function borrar() {
    if (!edit) return;
    const { error } = await sb.from("cuentas").delete().eq("id", edit.id);
    if (error) return setError(errorTexto(error));
    aviso("Tarjeta borrada"); await recargar(); if (editarId) return nav("/", { replace: true }); setEdit(null);
  }
  async function mover(i: number, d: number) {
    const j = i + d; if (j < 0 || j >= mias.length) return;
    const nueva = [...mias]; [nueva[i], nueva[j]] = [nueva[j], nueva[i]];
    const r = await Promise.all(nueva.map((c, k) => c.orden === k ? null : sb.from("cuentas").update({ orden: k }).eq("id", c.id)));
    const e = r.find((x) => x?.error); if (e?.error) setError(errorTexto(e.error));
    await recargar();
  }

  if (editarId && !edit) return <><Cabeza titulo="Editar tarjeta" volver /><Cargando /></>;
  if (edit) return (
    <>
      <Cabeza titulo="Editar tarjeta" volver={!!editarId} />
      <form onSubmit={(e) => { e.preventDefault(); unaVez(guardar)(); }}>
        <section className="panel mt-0">
          <Campo etiqueta="Nombre"><input value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} /></Campo>
          <div className="dos">
            <Campo etiqueta="Día de corte"><input inputMode="numeric" value={edit.dia_corte} onChange={(e) => setEdit({ ...edit, dia_corte: e.target.value.replace(/\D/g, "") })} placeholder="10" /></Campo>
            <Campo etiqueta="Límite de crédito"><input inputMode="decimal" value={edit.limite_credito} onChange={(e) => setEdit({ ...edit, limite_credito: limpiarMonto(e.target.value) })} /></Campo>
          </div>
          <ReglaPagoCampos r={edit.regla} onCambio={(regla) => setEdit({ ...edit, regla })} diaCorte={Number(edit.dia_corte) || null} />
          <p className="nota mb-0">Si el banco cambió tu corte desde un mes, hazlo en <Link to={`/revisar/${edit.id}`}>Revisar corte</Link> con «Cambiar periodo»: así los cortes anteriores no se mueven.</p>
        </section>
        <section className="panel">
          <Campo etiqueta="Nombre en Wallet" ayuda="Una palabra del nombre de la tarjeta en Wallet (ej. LikeU). Así Apple Pay sabe a qué tarjeta cargar.">
            <input value={edit.nombre_wallet} onChange={(e) => setEdit({ ...edit, nombre_wallet: e.target.value })} />
          </Campo>
        </section>
        <div className="lista mt-14">
          <Interruptor titulo="Activa" detalle="Apágala si la cancelaste: se oculta y conserva sus movimientos" checked={edit.activa} onCambio={(si) => setEdit({ ...edit, activa: si })} />
        </div>
        <div className="acciones">
          <button type="button" className="boton claro" onClick={cerrar}>Cancelar</button>
          <button className="boton">Guardar</button>
        </div>
        <div className="acciones"><ConfirmarBorrar etiqueta="Borrar tarjeta" pregunta={`¿Borrar ${edit.nombre}? Si tiene movimientos, mejor apaga «Activa».`} onConfirmar={borrar} /></div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </>
  );

  return (
    <>
      <Cabeza titulo="Mis tarjetas" volver accion={<div className="flex gap-8 centrar-v">
        {mias.length > 1 && <button className={"boton chico" + (ordenando ? "" : " claro")} onClick={() => setOrdenando(!ordenando)}>{ordenando ? "Listo" : "Ordenar"}</button>}
        {!ordenando && <Link className="boton-icono acento" to="/ajustes/tarjeta-nueva" aria-label="Agregar tarjeta"><Plus size={22} /></Link>}
      </div>} />
      {ordenando && <p className="nota mt-n8">Usa las flechas para cambiar el orden en que aparecen en los menús.</p>}
      <div className="lista">
        {mias.length === 0 && <div className="vacio">Aún no tienes tarjetas. <Link to="/ajustes/tarjeta-nueva">Agrega la primera</Link>.</div>}
        {mias.map((c, i) => ordenando ? (
          <div className="fila" key={c.id}>
            <IconoCuenta tipo="credito" />
            <div className="cuerpo"><div className="titulo">{c.nombre}</div></div>
            <button className="boton chico claro" aria-label={`Subir ${c.nombre}`} disabled={i === 0} onClick={unaVez(() => mover(i, -1))}>↑</button>
            <button className="boton chico claro" aria-label={`Bajar ${c.nombre}`} disabled={i === mias.length - 1} onClick={unaVez(() => mover(i, 1))}>↓</button>
          </div>
        ) : (
          <button className="fila" key={c.id} onClick={() => setEdit(aEdit(c))}>
            <IconoCuenta tipo="credito" />
            <div className="cuerpo">
              <div className="titulo">{c.nombre}</div>
              <div className="detalle">{!c.activa && <span className="etiq">Inactiva</span>}{[c.dia_corte && `Corte día ${c.dia_corte}`, c.limite_credito && `Límite ${fmt(c.limite_credito, false)}`].filter(Boolean).join(" · ")}</div>
            </div>
            <CaretRight size={16} className="flecha" aria-hidden="true" />
          </button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
