import { useEffect, useState } from "react";
import { sb } from "./supabase";
import { useApp, type Categoria } from "./contexto";
import { SelectorCategoria } from "./ui";
import { IconoCategoria } from "./iconos";

// Categorías que más usas, de tus últimos gastos ya clasificados
export function useFrecuentes() {
  const { uid, categorias } = useApp();
  const [frecuentes, setFrecuentes] = useState<string[]>([]);
  useEffect(() => {
    sb.from("movimientos").select("categoria_id").eq("creado_por", uid).eq("tipo", "gasto").eq("revisar", false).not("categoria_id", "is", null)
      .order("fecha", { ascending: false }).limit(200).then(({ data }) => {
        const n: Record<string, number> = {};
        for (const x of data ?? []) n[x.categoria_id] = (n[x.categoria_id] ?? 0) + 1;
        setFrecuentes(Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k]) => k)
          .filter((k) => categorias.some((c) => c.id === k && !c.archivada)).slice(0, 8));
      });
  }, [uid, categorias]);
  return frecuentes;
}

const buscar = (cats: Categoria[], id: string | null | undefined) => cats.find((c) => c.id === id);

// Las frecuentes como botones de un toque; el resto en «Más categorías»
export function CategoriasRapidas({ frecuentes, valor, onCambio }: { frecuentes: string[]; valor: string | null; onCambio: (id: string | null) => void }) {
  const { uid, categorias } = useApp();
  const [todas, setTodas] = useState(false);
  // La elegida se ve como botón aunque no esté entre las frecuentes
  const chips = valor && !frecuentes.includes(valor) ? [valor, ...frecuentes.slice(0, 7)] : frecuentes;
  return (
    <>
      {chips.length > 0 && (
        <>
          <div className="campo mb-6"><span>Categoría</span></div>
          <div className="cats-rapidas" role="radiogroup" aria-label="Categorías que más usas">
            {chips.map((id) => {
              const c = buscar(categorias, id), p = buscar(categorias, c?.padre_id) ?? c;
              return (
                <button type="button" key={id} role="radio" aria-checked={valor === id} onClick={() => onCambio(valor === id ? null : id)}>
                  <IconoCategoria nombre={p?.nombre ?? ""} icono={p?.icono ?? null} tam={18} />
                  <span>{c?.padre_id ? c.nombre : (c?.nombre ?? "").replace(/^Hogar: /, "")}</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="enlace-chico boton-texto mb-14" aria-expanded={todas} onClick={() => setTodas(!todas)}>
            {todas ? "Ocultar categorías" : "Más categorías"}
          </button>
        </>
      )}
      {(todas || chips.length === 0) && <SelectorCategoria cats={categorias} tipo="gasto" valor={valor} onCambio={onCambio} uid={uid} />}
    </>
  );
}
