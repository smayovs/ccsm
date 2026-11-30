# CCSM: notas para trabajar en este repositorio

Esta app se trabaja desde dos lugares: Claude Code y la app de Claude. Para no pisarse:

- **Antes de empezar**, trae lo último: `git pull --rebase origin main`.
- **Base de datos (Supabase, proyecto `nvmzmlefywssikkyamyk`)**: la definición vigente de cada función es la que está en la base, no la de un archivo viejo. Antes de cambiar una función, léela con `select pg_get_functiondef('public.nombre(args)'::regprocedure)` y parte de ahí.
- **Cada cambio a la base** se guarda también como archivo nuevo en `supabase/migrations/` (fecha y hora en el nombre), aunque ya se haya aplicado.
- `20261012030000_app_claude_inicio_prestamos_aplazados.sql` tiene lo hecho desde la app de Claude: préstamos (`cuentas.tipo = 'prestamo'`, `pago_mensual`), cargos aplazados (`movimientos.fecha_compra`; movimientos con fecha futura no afectan saldos), tabla `preferencias` (Inicio y apariencia) y las funciones `gastos_lista`, `gastos_detalle`, `flujo_meses`, `msi_partes`.
- **Tarjetas** (`20261119223840_…` y `20261119231500_…`): con `cuentas.saldo_calculado` la deuda sale solo de lo registrado desde el corte `fecha_saldo_inicial` (sin deuda inicial); lo pendiente de ese estado de cuenta es un movimiento visible con origen 'Saldo inicial'. La fecha límite sale de `_fecha_pago` (`pago_regla` fijo/dias/corte, `pago_habil`, `fechas_corte` por corte). Los cuadres con el banco se guardan en `cuadres` y no cambian la deuda.
- **Revisar estado de cuenta** (`/revisar`, `20261130210000_…`): las palomitas se guardan en `verificaciones` (una por movimiento y corte; en compras a meses, una por mensualidad). Guardan monto y fecha: si el movimiento cambia, se vuelve a pedir.
- **Cortes movidos** (`20261130230000_…`): `cortes_movidos` guarda la fecha real de un corte que no cayó en su día (una por tarjeta y mes). En la base todo pasa por `_corte_de` / `_ultimo_corte_c` / `_proximo_corte_c` / `_msi_primer_mes_c` / `_msi_facturadas_c` (no usar las versiones con día fijo para tarjetas); en la app, `fechaCorte` y `mensualidadEn(…, cuenta.cortes)`. `mover_corte` ajusta un mes; `cambiar_dia_corte` cambia el día desde un mes y guarda los cortes anteriores como movidos para que lo pasado no cambie.
- **Atajo del iPhone**: el atajo envía `fechaCobro` (cargo aplazado) y `categoria` como "Categoría › Subcategoría"; el catálogo devuelve `gastos` (lista plana) y `formaPago`. No quitar esos campos.
- Responder y escribir textos de la app en español.
