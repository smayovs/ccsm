import { useNavigate, useParams } from "react-router-dom";
import { useApp } from "../contexto";
import { Cabeza, Cargando } from "../ui";
import { RenglonesCargos } from "../renglones";

// Captura rápida de varios gastos en una misma cuenta
export default function VariosGastos() {
  const { id = "" } = useParams();
  const { cuentas } = useApp();
  const nav = useNavigate();
  const cuenta = cuentas.find((c) => c.id === id);
  if (!cuenta) return <><Cabeza titulo="Varios gastos" volver /><Cargando /></>;
  return (
    <>
      <Cabeza titulo={`Gastos en ${cuenta.nombre}`} volver />
      <p className="nota mt-n8 mb-12">Captura varios gastos seguidos. Los renglones vacíos no se guardan. Lo que dejes sin categoría queda en Pendientes para clasificarlo después.</p>
      <RenglonesCargos cuenta={cuenta} onGuardado={() => nav(-1)} />
      <p className="nota">Para dividir un gasto entre varias personas, usa el registro normal.</p>
    </>
  );
}
