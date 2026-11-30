-- Revisar estado de cuenta: cargos y mensualidades palomeados contra el estado de cuenta del banco.
-- Una fila por movimiento y corte (fin del periodo). En las compras a meses cada corte tiene su mensualidad, y se palomea
-- cada una. monto y fecha guardan lo que se palomeó: si después cambia el movimiento, la app lo vuelve a pedir.
create table if not exists public.verificaciones (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references public.cuentas(id) on delete cascade,
  movimiento_id uuid not null references public.movimientos(id) on delete cascade,
  corte date not null,
  monto numeric not null,
  fecha date not null,
  creado_por uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (movimiento_id, corte)
);
create index if not exists verificaciones_cuenta on public.verificaciones (cuenta_id, corte);
alter table public.verificaciones enable row level security;
drop policy if exists verificaciones_todo on public.verificaciones;
create policy verificaciones_todo on public.verificaciones for all using (public._tarjeta_mia(cuenta_id)) with check (public._tarjeta_mia(cuenta_id));
