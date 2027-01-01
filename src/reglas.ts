// Regla «siempre así para este comercio»: la palabra que se busca en los siguientes cargos.
// Se quita el número de sucursal o de operación del final («OXXO REFORMA 1234» → «OXXO REFORMA») porque cambia en cada cargo.
export function palabraDeComercio(comercio: string) {
  const t = comercio.trim().toUpperCase().replace(/\s+/g, " ");
  const corta = t.replace(/(?:\s+[#*]?\d[\d-]*)+$/, "");
  return corta.length >= 3 ? corta : t;
}

// Igual que atajo_registrar en la base: la palabra aparece en el comercio o en la descripción
export const coincideRegla = (m: { comercio?: string | null; descripcion?: string | null }, palabra: string) => {
  const p = palabra.trim().toUpperCase();
  return p.length >= 3 && `${m.comercio ?? ""} ${m.descripcion ?? ""}`.toUpperCase().includes(p);
};
