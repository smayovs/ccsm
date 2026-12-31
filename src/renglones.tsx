import { useMemo, useState } from "react";
import { sb } from "./supabase";
import { useApp, type Cuenta } from "./contexto";
import { useUnaVez } from "./ui";
import { errorTexto, fechaCorta, fmt, hoyISO, limpiarMonto } from "./util";

export type Renglon = { fecha: string; descripcion: string; monto: string; categoria: string; meses: string; familiar: string };
export type Guardado = { id: string; monto: number; fecha: string; meses_msi: number | null };
export const renglonVacio = (fecha = hoyISO()): Renglon => ({ fecha, descripcion: "", monto: "", categoria: "", meses: "", familiar: "" });

// Captura de varios cargos seguidos en una cuenta. Con "periodo" (al revisar un corte) lo que no es a meses debe caer dentro.
export function RenglonesCargos({ cuenta, inicial, periodo, onGuardado, onCancelar }: {
  cuenta: Cuenta; inicial?: Renglon[]; periodo?: { desde: string; hasta: string };
  onGuardado: (g: Guardado[]) => unknown; onCancelar?: () => void;
}) {
  const { uid, categorias, familiares, aviso } = useApp();
  const unaVez = useUnaVez();
  const fechaBase = periodo && hoyISO() > periodo.hasta ? periodo.hasta : hoyISO();
  const [filas, setFilas] = useState<Renglon[]>(() => inicial?.length ? inicial : [renglonVacio(fechaBase), renglonVacio(fechaBase), renglonVacio(fechaBase)]);
  const [error, setError] = useState("");
  const credito = cuenta.tipo === "credito";
  const personas = familiares.filter((f) => f.activo);

  // Categorías de gasto en una sola lista: "Comida", "Comida › Súper", ...
  const opciones = useMemo(() => {
    const visibles = categorias.filter((c) => c.tipo === "gasto" && !c.archivada && (c.propietario_id === uid || c.propietario_id === null));
    const padres = visibles.filter((c) => !c.padre_id).sort((a, b) => Number(a.propietario_id === null) - Number(b.propietario_id === null) || a.orden - b.orden);
    return padres.flatMap((p) => [
      { id: p.id, t: p.nombre },
      ...visibles.filter((s) => s.padre_id === p.id).sort((a, b) => a.orden - b.orden).map((s) => ({ id: s.id, t: `${p.nombre} › ${s.nombre}` })),
    ]);
  }, [categorias, uid]);

  const set = (i: number, k: keyof Renglon, v: string) => setFilas(filas.map((f, j) => (j === i ? { ...f, [k]: v } : f)));
  const llenas = filas.filter((f) => Number(f.monto) > 0);
  const esDevolucion = (f: Renglon) => f.meses === "devolucion";
  const total = llenas.reduce((a, f) => a + (esDevolucion(f) ? -1 : 1) * Number(f.monto), 0);

  async function guardar() {
    setError("");
    if (!llenas.length) return setError("Escribe al menos un monto.");
    if (llenas.some((f) => !f.fecha)) return setError("Cada cargo necesita fecha.");
    const fuera = periodo && llenas.find((f) => !(Number(f.meses) > 1) && (f.fecha < periodo.desde || f.fecha > periodo.hasta));
    if (fuera) return setError(`${fuera.descripcion || fmt(Number(fuera.monto))} tiene fecha del ${fechaCorta(fuera.fecha)}, fuera de este corte (del ${fechaCorta(periodo!.desde)} al ${fechaCorta(periodo!.hasta)}).`);
    const { data, error } = await sb.from("movimientos").insert(llenas.map((f) => ({
      tipo: esDevolucion(f) ? "ingreso" : "gasto", monto: Number(f.monto), fecha: f.fecha, cuenta_id: cuenta.id,
      categoria_id: esDevolucion(f) ? null : f.categoria || null, descripcion: f.descripcion.trim() || (esDevolucion(f) ? "Devolución" : null),
      meses_msi: credito && Number(f.meses) > 1 ? Number(f.meses) : null, familiar_id: esDevolucion(f) ? null : f.familiar || null, origen: "App",
      revisar: !esDevolucion(f) && !f.categoria,
    }))).select("id, monto, fecha, meses_msi");
    if (error) return setError(errorTexto(error));
    aviso(`${llenas.length} ${llenas.length === 1 ? "cargo guardado" : "cargos guardados"}`);
    await onGuardado((data ?? []) as Guardado[]);
  }

  return (
    <div className="renglones">
      {filas.map((f, i) => (
        <div key={i} className="lista renglon-gasto" role="group" aria-label={`Cargo ${i + 1}`}>
          <div className="rg-arriba">
            <input type="date" aria-label="Fecha" value={f.fecha} onChange={(e) => set(i, "fecha", e.target.value)} />
            <input className="rg-monto" inputMode="decimal" aria-label="Monto" placeholder="$0" value={f.monto} onChange={(e) => set(i, "monto", limpiarMonto(e.target.value))} />
          </div>
          <input aria-label="Descripción" placeholder="Comercio o nota" value={f.descripcion} onChange={(e) => set(i, "descripcion", e.target.value)} />
          <div className="rg-abajo">
            <select aria-label="Categoría" value={f.categoria} disabled={esDevolucion(f)} onChange={(e) => set(i, "categoria", e.target.value)}>
              <option value="">Sin categoría</option>
              {opciones.map((o) => <option key={o.id} value={o.id}>{o.t}</option>)}
            </select>
            {credito && (
              <select aria-label="Contado, meses o devolución" value={f.meses} onChange={(e) => set(i, "meses", e.target.value)}>
                <option value="">Contado</option>
                {[3, 6, 9, 10, 12, 13, 18, 24].map((n) => <option key={n} value={n}>{n} MSI</option>)}
                <option value="devolucion">Devolución</option>
              </select>
            )}
          </div>
          <div className="rg-abajo">
            {personas.length > 0 && (
              <select aria-label="¿De quién es?" value={f.familiar} disabled={esDevolucion(f)} onChange={(e) => set(i, "familiar", e.target.value)}>
                <option value="">Es mío</option>
                {personas.map((x) => <option key={x.id} value={x.id}>De {x.nombre}</option>)}
              </select>
            )}
            {filas.length > 1 && <button type="button" className="boton chico claro" aria-label={`Quitar cargo ${i + 1}`} onClick={() => setFilas(filas.filter((_, j) => j !== i))}>✕</button>}
          </div>
          {credito && Number(f.meses) > 1 && Number(f.monto) > 0 && <p className="nota m-0">Escribe el total de la compra y su fecha real: {f.meses} mensualidades de {fmt(Number(f.monto) / Number(f.meses))}.</p>}
        </div>
      ))}
      <button type="button" className="boton claro ancho" onClick={() => setFilas([...filas, renglonVacio(filas[filas.length - 1]?.fecha || fechaBase)])}>+ Agregar otro renglón</button>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="total-filtro mt-14"><span>{llenas.length} {llenas.length === 1 ? "cargo" : "cargos"}</span><b>{fmt(total)}</b></div>
      <div className="acciones">
        {onCancelar && <button type="button" className="boton claro" onClick={onCancelar}>Cancelar</button>}
        <button type="button" className="boton" onClick={unaVez(guardar)} disabled={!llenas.length}>Guardar {llenas.length || ""} {llenas.length === 1 ? "cargo" : "cargos"}</button>
      </div>
    </div>
  );
}
