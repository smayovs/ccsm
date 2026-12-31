-- Enfoque en tarjetas: cada corte se marca pagado o no (casilla), sin registrar movimientos de pago.
-- - cortes: una fila por tarjeta y mes con lo que se le anota (pagado, revisado y el total que dice el banco).
-- - El total de un corte sale de sus propios cargos: contado + mensualidades + suscripciones esperadas − devoluciones.
--   Si se escribió el total del banco, ese es el que se paga.
-- - Deuda = cortes sin pagar + periodo abierto + meses por facturar.
-- - Una suscripción cuyo cargo aún no se registra aparece como esperada en su corte hasta confirmarla u omitirla.
-- Las funciones anteriores (detalle_cuenta, detalle_tarjetas) no cambian: resumen_tarjeta parte de detalle_cuenta.

create table if not exists public.cortes (
  cuenta_id uuid not null references public.cuentas(id) on delete cascade,
  mes date not null check (mes = date_trunc('month', mes)::date),  -- mes del corte (así no depende de si se movió su fecha)
  pagado_at timestamptz,
  revisado_at timestamptz,
  total_banco numeric check (total_banco >= 0),
  primary key (cuenta_id, mes)
);
alter table public.cortes enable row level security;
drop policy if exists cortes_todo on public.cortes;
create policy cortes_todo on public.cortes for all using (public._tarjeta_mia(cuenta_id)) with check (public._tarjeta_mia(cuenta_id));

-- Primer corte que se sigue con la casilla: los anteriores cuentan como pagados
alter table public.cuentas add column if not exists cortes_desde date;
update public.cuentas c set cortes_desde = date_trunc('month', public._ultimo_corte_c(c.id, c.dia_corte, public.hoy()))::date
where c.tipo = 'credito' and c.dia_corte is not null and c.cortes_desde is null;

-- Suscripciones que no se cobraron en un mes (o que ya estaban registradas con otro nombre)
create table if not exists public.suscripciones_omitidas (
  suscripcion_id uuid not null references public.suscripciones(id) on delete cascade,
  mes date not null check (mes = date_trunc('month', mes)::date),
  primary key (suscripcion_id, mes)
);
alter table public.suscripciones_omitidas enable row level security;
drop policy if exists suscripciones_omitidas_todo on public.suscripciones_omitidas;
create policy suscripciones_omitidas_todo on public.suscripciones_omitidas for all
  using (exists (select 1 from public.suscripciones s where s.id = suscripcion_id))
  with check (exists (select 1 from public.suscripciones s where s.id = suscripcion_id));

-- El total que ya se había capturado del estado de cuenta (cargo «Saldo inicial») pasa a ser el total del banco de ese corte
insert into public.cortes (cuenta_id, mes, total_banco)
select m.cuenta_id, date_trunc('month', m.fecha)::date, sum(m.monto)
from public.movimientos m join public.cuentas c on c.id = m.cuenta_id
where c.tipo = 'credito' and c.saldo_calculado and m.origen = 'Saldo inicial' and m.meses_msi is null and m.tipo = 'gasto'
group by 1, 2
on conflict (cuenta_id, mes) do nothing;

-- Suscripciones de una tarjeta que se cobran en (p_ini, p_fin] y cuyo cargo aún no está registrado.
-- El cargo se reconoce por su palabra clave o por llamarse igual, hasta 10 días antes o después.
create or replace function public._suscripciones_esperadas(p_cuenta uuid, p_ini date, p_fin date)
 returns table(suscripcion_id uuid, servicio text, monto numeric, fecha date, categoria_id uuid)
 language sql stable security definer set search_path to ''
as $$
  select s.id, s.servicio, s.monto, f.fecha, s.categoria_id
  from public.suscripciones s
  cross join lateral generate_series(date_trunc('month', p_ini), date_trunc('month', p_fin), interval '1 month') g(mes)
  cross join lateral (select public._corte_regla(extract(day from s.fecha_referencia)::int, g.mes::date) as fecha) f
  where s.cuenta_id = p_cuenta and s.activa and s.fecha_referencia is not null
    and f.fecha > p_ini and f.fecha <= p_fin and f.fecha >= s.fecha_referencia
    and mod(((extract(year from f.fecha) - extract(year from s.fecha_referencia)) * 12
      + extract(month from f.fecha) - extract(month from s.fecha_referencia))::int, s.frecuencia_meses::int) = 0
    and not exists (select 1 from public.suscripciones_omitidas o where o.suscripcion_id = s.id and o.mes = g.mes::date)
    and not exists (select 1 from public.movimientos m where m.hogar_id = s.hogar_id and m.tipo = 'gasto'
      and m.fecha between f.fecha - 10 and f.fecha + 10
      and ((coalesce(trim(s.palabra_clave), '') <> ''
          and position(upper(trim(s.palabra_clave)) in upper(coalesce(m.comercio, '') || ' ' || coalesce(m.descripcion, ''))) > 0)
        or lower(trim(coalesce(m.descripcion, ''))) = lower(trim(s.servicio))))
$$;

-- Lo que suma el corte de un mes. p_hasta: contar solo hasta ese día (periodo abierto); las mensualidades van completas
create or replace function public._corte_montos(p_cuenta uuid, p_mes date, p_hasta date default null)
 returns table(ini date, fin date, contado numeric, devoluciones numeric, mensualidades numeric, suscripciones numeric)
 language sql stable security definer set search_path to ''
as $$
  with c as (select * from public.cuentas where id = p_cuenta),
  p as (select public._corte_de(c.id, c.dia_corte, (date_trunc('month', p_mes) - interval '1 month')::date) as ini,
    public._corte_de(c.id, c.dia_corte, p_mes) as fin, c.dia_corte from c)
  select p.ini, p.fin,
    (select coalesce(sum(m.monto), 0) from public.movimientos m where m.cuenta_id = p_cuenta and m.tipo = 'gasto' and m.meses_msi is null
      and m.origen <> 'Saldo inicial' and m.fecha > p.ini and m.fecha <= least(p.fin, coalesce(p_hasta, p.fin))),
    (select coalesce(sum(m.monto), 0) from public.movimientos m where m.cuenta_id = p_cuenta and m.tipo in ('ingreso', 'reembolso')
      and m.fecha > p.ini and m.fecha <= least(p.fin, coalesce(p_hasta, p.fin))),
    (select coalesce(sum(public._msi_cobrado(m.monto, m.meses_msi, k.n) - public._msi_cobrado(m.monto, m.meses_msi, k.n - 1)), 0)
      from public.movimientos m
      cross join lateral (select public._msi_primer_mes_c(p_cuenta, m.fecha, p.dia_corte) as d) x
      cross join lateral (select ((extract(year from p.fin) - extract(year from x.d)) * 12 + extract(month from p.fin) - extract(month from x.d) + 1)::int as n) k
      where m.cuenta_id = p_cuenta and m.tipo = 'gasto' and m.meses_msi is not null and k.n between 1 and m.meses_msi),
    (select coalesce(sum(s.monto), 0) from public._suscripciones_esperadas(p_cuenta, p.ini, least(p.fin, coalesce(p_hasta, p.fin))) s)
  from p
$$;
revoke execute on function public._suscripciones_esperadas(uuid, date, date) from public, anon, authenticated;
revoke execute on function public._corte_montos(uuid, date, date) from public, anon, authenticated;

-- Un corte con todo lo que necesita la pantalla de revisión
create or replace function public.resumen_corte(p_cuenta uuid, p_mes date)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare c public.cuentas; x record; k public.cortes;
begin
  select * into c from public.cuentas where id = p_cuenta and public._tarjeta_mia(id) and tipo = 'credito' and dia_corte is not null;
  if not found then raise exception 'Tarjeta sin día de corte'; end if;
  select * into x from public._corte_montos(p_cuenta, p_mes);
  select * into k from public.cortes where cuenta_id = p_cuenta and mes = date_trunc('month', p_mes)::date;
  return jsonb_build_object('mes', date_trunc('month', p_mes)::date, 'ini', x.ini, 'fin', x.fin, 'fecha_pago', public._fecha_pago(c, x.fin),
    'contado', x.contado, 'devoluciones', x.devoluciones, 'mensualidades', x.mensualidades, 'suscripciones', x.suscripciones,
    'calculado', greatest(0, x.contado + x.mensualidades + x.suscripciones - x.devoluciones),
    'total_banco', k.total_banco, 'revisado', k.revisado_at is not null,
    'pagado', k.pagado_at is not null or date_trunc('month', p_mes)::date < coalesce(c.cortes_desde, date_trunc('month', public._ultimo_corte_c(c.id, c.dia_corte, c.fecha_saldo_inicial))::date),
    'esperadas', coalesce((select jsonb_agg(to_jsonb(s) order by s.fecha) from public._suscripciones_esperadas(p_cuenta, x.ini, x.fin) s), '[]'::jsonb));
end $$;

-- detalle_cuenta con las cifras nuevas de una tarjeta
create or replace function public.resumen_tarjeta(p_cuenta uuid)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare
  d jsonb := public.detalle_cuenta(p_cuenta);  -- también valida que la tarjeta sea tuya
  c public.cuentas; ult date; m_ult date; m_abierto date; desde date; hoy date := public.hoy();
  r jsonb; a record; hoy_abierto record; cortes jsonb := '[]'::jsonb; porvenir jsonb := '[]'::jsonb; m date; x record;
  pendiente numeric := 0; v_total numeric;
begin
  if d ->> 'ultimo_corte' is null then return d; end if;
  select * into c from public.cuentas where id = p_cuenta;
  ult := (d ->> 'ultimo_corte')::date;
  m_ult := date_trunc('month', ult)::date;
  m_abierto := (m_ult + interval '1 month')::date;
  desde := least(m_ult, coalesce(c.cortes_desde, date_trunc('month', public._ultimo_corte_c(c.id, c.dia_corte, c.fecha_saldo_inicial))::date));

  -- El último corte siempre; de los anteriores, solo los que siguen sin pagar
  m := desde;
  while m <= m_ult loop
    r := public.resumen_corte(p_cuenta, m);
    v_total := coalesce((r ->> 'total_banco')::numeric, (r ->> 'calculado')::numeric);
    if m = m_ult or (not (r ->> 'pagado')::boolean and v_total > 0.5) then
      cortes := cortes || (r - 'esperadas' || jsonb_build_object('total', v_total));
    end if;
    if not (r ->> 'pagado')::boolean then pendiente := pendiente + v_total; end if;
    m := (m + interval '1 month')::date;
  end loop;

  select * into a from public._corte_montos(p_cuenta, m_abierto);
  select * into hoy_abierto from public._corte_montos(p_cuenta, m_abierto, hoy);
  for k in 0..5 loop
    select * into x from public._corte_montos(p_cuenta, (m_abierto + make_interval(months => k))::date);
    porvenir := porvenir || jsonb_build_object('mes', (m_abierto + make_interval(months => k))::date, 'corte', x.fin,
      'compras', x.contado - x.devoluciones, 'mensualidades', x.mensualidades, 'suscripciones', x.suscripciones);
  end loop;

  r := cortes -> -1;
  return d || jsonb_build_object(
    'cortes', cortes, 'porvenir', porvenir,
    'pago_corte', (r ->> 'total')::numeric, 'pagado', (r ->> 'pagado')::boolean,
    'pagado_desde_corte', case when (r ->> 'pagado')::boolean then (r ->> 'total')::numeric else 0 end,
    'corte_conocido', true, 'pago_manual', false,
    'periodo_contado', hoy_abierto.contado, 'periodo_devoluciones', hoy_abierto.devoluciones,
    'mensualidades_proximo', a.mensualidades, 'suscripciones_proximo', a.suscripciones,
    'saldo', -(pendiente + greatest(0, hoy_abierto.contado + hoy_abierto.suscripciones - hoy_abierto.devoluciones) + (d ->> 'msi_por_facturar')::numeric));
end $$;

create or replace function public.resumen_tarjetas()
 returns jsonb language sql stable set search_path to ''
as $$
  select coalesce(jsonb_object_agg(c.id, public.resumen_tarjeta(c.id)), '{}'::jsonb)
  from public.cuentas c
  where c.hogar_id = public.mi_hogar() and (c.propietario_id = auth.uid() or c.propietario_id is null)
    and c.activa and c.tipo = 'credito'
$$;
revoke execute on function public.resumen_corte(uuid, date), public.resumen_tarjeta(uuid), public.resumen_tarjetas() from public, anon;
grant execute on function public.resumen_corte(uuid, date), public.resumen_tarjeta(uuid), public.resumen_tarjetas() to authenticated;

-- Alta de tarjeta: se sigue desde su último corte; lo que falta pagar de ese estado de cuenta es el total del banco
create or replace function public.empezar_tarjeta(p_cuenta uuid, p_corte date, p_pendiente numeric default 0)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not public._tarjeta_mia(p_cuenta) then raise exception 'Tarjeta no encontrada'; end if;
  if p_corte is null or p_corte > public.hoy() then raise exception 'El corte no puede ser futuro'; end if;
  update public.cuentas set saldo_calculado = true, saldo_inicial = 0, fecha_saldo_inicial = p_corte,
    cortes_desde = date_trunc('month', p_corte)::date where id = p_cuenta;
  insert into public.cortes (cuenta_id, mes, total_banco, pagado_at)
  values (p_cuenta, date_trunc('month', p_corte)::date, coalesce(p_pendiente, 0), case when coalesce(p_pendiente, 0) = 0 then now() end)
  on conflict (cuenta_id, mes) do update set total_banco = excluded.total_banco, pagado_at = excluded.pagado_at;
end $$;
revoke execute on function public.empezar_tarjeta(uuid, date, numeric) from public, anon;
grant execute on function public.empezar_tarjeta(uuid, date, numeric) to authenticated;
