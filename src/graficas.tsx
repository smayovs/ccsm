import { useEffect, useRef, useState } from "react";
import { fmt, mesCorto, montosEstanOcultos } from "./util";

const compacto = (n: number) => montosEstanOcultos() ? "•••" :
  Math.abs(n) >= 1000 ? `$${(n / 1000).toLocaleString("es-MX", { maximumFractionDigits: n >= 10000 ? 0 : 1 })}k` : `$${Math.round(n)}`;

// Anillo de presupuesto: cuánto llevas gastado y una marca de cuánto del mes ha pasado
export function Anillo({ usado, avance, tam = 128, leyenda = "usado", marca = true }: { usado: number; avance: number; tam?: number; leyenda?: string; marca?: boolean }) {
  const r = 52, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, usado));
  const estado = usado > 1 ? "exceso" : usado > avance + 0.05 ? "rapido" : "ok";
  const ang = avance * 2 * Math.PI - Math.PI / 2;
  const mx = 60 + Math.cos(ang) * r, my = 60 + Math.sin(ang) * r;
  return (
    <svg className={"anillo " + estado} width={tam} height={tam} viewBox="0 0 120 120" role="img"
      aria-label={`Has usado ${Math.round(usado * 100)}% del presupuesto; ha pasado ${Math.round(avance * 100)}% del mes`}>
      <circle cx="60" cy="60" r={r} className="pista" />
      <circle cx="60" cy="60" r={r} className="lleno" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 60 60)" />
      {marca && <circle cx={mx} cy={my} r="4.5" className="marca" />}
      <text x="60" y="58" textAnchor="middle" className="pct">{Math.round(usado * 100)}%</text>
      <text x="60" y="76" textAnchor="middle" className="leyenda">{leyenda}</text>
    </svg>
  );
}

function useAncho<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(340);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setAncho(Math.max(240, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, ancho] as const;
}

export type Serie = { nombre: string; clase: string };
type Dato = { mes: string; valores: number[]; total: number };

// Cortes en barras apiladas: se toca un mes para elegirlo. El color de cada serie no cambia con los filtros (validado en claro y oscuro).
export function BarrasApiladas({ datos, series, sel, onSel, titulo }: { datos: Dato[]; series: Serie[]; sel: string; onSel: (mes: string) => void; titulo: string }) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const alto = 190, iz = 44, de = 4, ar = 14, ab = 24;
  const n = Math.max(1, datos.length);
  const max = Math.max(1, ...datos.map((d) => d.valores.reduce((a, v) => a + Math.max(0, v), 0)));
  // Marcas del eje en números redondos
  const bruto = max / 3, pot = 10 ** Math.floor(Math.log10(bruto));
  const salto = [1, 2, 2.5, 5, 10].map((x) => x * pot).find((x) => x >= bruto) ?? bruto;
  const tope = Math.ceil(max / salto) * salto;
  const paso = (ancho - iz - de) / n, w = Math.max(8, Math.min(24, paso - 6));
  const y = (v: number) => ar + (1 - v / tope) * (alto - ar - ab);
  const d = datos.find((x) => x.mes === sel);
  const visibles = series.map((s, k) => ({ ...s, k }));
  return (
    <div ref={ref} className="grafica">
      <div className="lectura" aria-live="polite">
        {d && <span className="dia">{mesCorto(d.mes)}</span>}
        {visibles.map((s) => <span key={s.nombre}><i className={"punto-serie " + s.clase} />{s.nombre} <b>{fmt(d?.valores[s.k] ?? 0, false)}</b></span>)}
      </div>
      <svg width={ancho} height={alto} role="group" aria-label={titulo}>
        {Array.from({ length: Math.round(tope / salto) + 1 }, (_, k) => k * salto).map((t) => (
          <g key={t}><line x1={iz} x2={ancho - de} y1={y(t)} y2={y(t)} className="rejilla" />
            <text x={iz - 6} y={y(t) + 4} textAnchor="end" className="eje">{compacto(t)}</text></g>
        ))}
        {datos.map((b, i) => {
          const x = iz + paso * i + (paso - w) / 2;
          let base = 0;
          const partes = visibles.filter((s) => b.valores[s.k] > 0.004);
          return (
            <g key={b.mes} className={"pila" + (b.mes === sel ? " activa" : "")} role="button" tabIndex={0} aria-pressed={b.mes === sel} aria-label={`${mesCorto(b.mes)}: ${fmt(b.total, false)}`}
              onClick={() => onSel(b.mes)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSel(b.mes); } }}>
              <title>{`${mesCorto(b.mes)}: ${fmt(b.total, false)}`}</title>
              <rect x={iz + paso * i} y={0} width={paso} height={alto} rx={6} className="pila-fondo" />
              {partes.map((s, j) => {
                const abajo = y(base) - (j ? 2 : 0); base += b.valores[s.k];
                const arriba = y(base), h = Math.max(1, abajo - arriba), r = j === partes.length - 1 ? Math.min(4, h) : 0;
                return <path key={s.nombre} className={"serie " + s.clase} d={`M${x},${arriba + h} v${-(h - r)} q0,${-r} ${r},${-r} h${w - 2 * r} q${r},0 ${r},${r} v${h - r} Z`} />;
              })}
              {(n <= 7 || i % 2 === (n - 1) % 2 || b.mes === sel) && <text x={iz + paso * (i + 0.5)} y={alto - 7} textAnchor="middle" className={"eje" + (b.mes === sel ? " fuerte" : "")}>{mesCorto(b.mes).slice(0, 3)}</text>}
            </g>
          );
        })}
      </svg>
      <details className="tabla-grafica"><summary>Ver en tabla</summary>
        <div className="tabla-ancha"><table><thead><tr><th scope="col">Corte</th>{series.map((s) => <th scope="col" key={s.nombre}>{s.nombre}</th>)}{series.length > 1 && <th scope="col">Total</th>}</tr></thead>
          <tbody>{datos.map((b) => <tr key={b.mes}><th scope="row">{mesCorto(b.mes)}</th>{b.valores.map((v, k) => <td key={k}>{fmt(v, false)}</td>)}{series.length > 1 && <td>{fmt(b.total, false)}</td>}</tr>)}</tbody></table></div>
      </details>
    </div>
  );
}
