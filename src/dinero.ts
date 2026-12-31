// Cálculos de dinero sin dependencias, para poder probarlos (src/dinero.test.ts).
// Siguen las mismas reglas que la base de datos; si cambias una, cambia la otra.

const centavos = (x: number) => Math.round(x * 100) / 100;

// Lo cobrado de una compra a meses tras n mensualidades, igual que _msi_cobrado en la base de datos:
// mensualidades redondeadas y la primera absorbe los centavos, para que al final se cobre el total exacto.
export function cobradoTras(monto: number, meses: number, n: number) {
  if (n <= 0) return 0;
  if (n >= meses) return monto;
  return centavos(monto - centavos(monto / meses) * (meses - n));
}

// Cada mensualidad de una compra a meses (la primera lleva los centavos sobrantes)
export function mensualidadesMsi(monto: number, meses: number) {
  return Array.from({ length: meses }, (_, k) => centavos(cobradoTras(monto, meses, k + 1) - cobradoTras(monto, meses, k)));
}
