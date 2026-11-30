-- Fecha de corte ajustada desde Revisar estado de cuenta.
-- Un corte movido (solo ese mes, p. ej. por fin de semana) se guarda en cortes_movidos: una fila por tarjeta y mes con la
-- fecha real, siempre dentro del mismo mes. Cambiar el día de corte desde un mes guarda los cortes anteriores con su día
-- de antes, para que lo pasado no cambie. Todo lo que calcula periodos y mensualidades usa _corte_de en lugar del día fijo.

create table if not exists public.cortes_movidos (
  cuenta_id uuid not null references public.cuentas(id) on delete cascade,
  mes date not null,    -- primer día del mes del corte
  fecha date not null,  -- fecha real del corte
  primary key (cuenta_id, mes),
  check (mes = date_trunc('month', mes)::date and date_trunc('month', fecha)::date = mes)
);
alter table public.cortes_movidos enable row level security;
drop policy if exists cortes_movidos_todo on public.cortes_movidos;
create policy cortes_movidos_todo on public.cortes_movidos for all using (public._tarjeta_mia(cuenta_id)) with check (public._tarjeta_mia(cuenta_id));

-- Corte que marca la regla (día fijo, ajustado al último día del mes)
create or replace function public._corte_regla(p_dia integer, p_mes date)
 returns date language sql immutable set search_path to ''
as $$ select date_trunc('month', p_mes)::date + least(p_dia, public._ultimo_dia(p_mes)) - 1 $$;

-- Corte real de una tarjeta en el mes de p_mes: el movido si lo hay, si no el de la regla
create or replace function public._corte_de(p_cuenta uuid, p_dia integer, p_mes date)
 returns date language sql stable security definer set search_path to ''
as $$
  select case when p_dia is null then null else coalesce(
    (select f.fecha from public.cortes_movidos f where f.cuenta_id = p_cuenta and f.mes = date_trunc('month', p_mes)::date),
    public._corte_regla(p_dia, p_mes)) end
$$;

-- Último corte que ya ocurrió (hoy cuenta si es día de corte), con cortes movidos
create or replace function public._ultimo_corte_c(p_cuenta uuid, p_dia integer, p_hoy date)
 returns date language sql stable set search_path to ''
as $$
  select case when p_dia is null then null
    when p_hoy >= public._corte_de(p_cuenta, p_dia, p_hoy) then public._corte_de(p_cuenta, p_dia, p_hoy)
    else public._corte_de(p_cuenta, p_dia, (date_trunc('month', p_hoy) - interval '1 month')::date) end
$$;

-- Corte que sigue a p_ult (el del mes siguiente)
create or replace function public._proximo_corte_c(p_cuenta uuid, p_dia integer, p_ult date)
 returns date language sql stable set search_path to ''
as $$ select public._corte_de(p_cuenta, p_dia, (date_trunc('month', p_ult) + interval '1 month')::date) $$;

-- Mes del estado de cuenta que cobra la 1.ª mensualidad: lo comprado después del corte entra al siguiente
create or replace function public._msi_primer_mes_c(p_cuenta uuid, p_fecha date, p_corte integer)
 returns date language sql stable set search_path to ''
as $$
  select case when p_fecha <= public._corte_de(p_cuenta, coalesce(p_corte, 31), p_fecha)
    then date_trunc('month', p_fecha)::date else (date_trunc('month', p_fecha) + interval '1 month')::date end
$$;

-- Mensualidades ya cobradas al día p_hoy
create or replace function public._msi_facturadas_c(p_cuenta uuid, p_fecha date, p_corte integer, p_meses integer, p_hoy date)
 returns integer language sql stable set search_path to ''
as $$
  with x as (select public._msi_primer_mes_c(p_cuenta, p_fecha, p_corte) as primer,
    date_trunc('month', public._ultimo_corte_c(p_cuenta, coalesce(p_corte, 31), p_hoy))::date as ult)
  select least(p_meses, greatest(0, ((extract(year from ult) - extract(year from primer)) * 12
    + extract(month from ult) - extract(month from primer) + 1)::int)) from x
$$;

-- Las funciones que calculaban con el día fijo pasan a usar el corte real de su tarjeta.
-- Se parte de la definición vigente en la base y se cambian solo esas llamadas; si alguna no está, se detiene.
do $$
declare
  f text; d text; antes text; r text[];
  cambios constant text[][] := array[
    array['public._msi_facturadas(m.fecha, c.dia_corte, ', 'public._msi_facturadas_c(c.id, m.fecha, c.dia_corte, '],
    array['public._msi_primer_mes(m.fecha, c.dia_corte)', 'public._msi_primer_mes_c(c.id, m.fecha, c.dia_corte)'],
    array['public._ultimo_corte(c.dia_corte, ', 'public._ultimo_corte_c(c.id, c.dia_corte, '],
    array['public._proxima_fecha(c.dia_corte, ult + 1)', 'public._proximo_corte_c(c.id, c.dia_corte, ult)'],
    array['public._proxima_fecha(c.dia_corte, public._ultimo_corte_c(c.id, c.dia_corte, public.hoy()) + 1)',
          'public._proximo_corte_c(c.id, c.dia_corte, public._ultimo_corte_c(c.id, c.dia_corte, public.hoy()))'],
    array['public._proxima_fecha(c.dia_corte, p_corte + 1)', 'public._proximo_corte_c(c.id, c.dia_corte, p_corte)']];
begin
  foreach f in array array['public._fecha_pago(public.cuentas,date)', 'public._previas(public.cuentas)', 'public.balance_hogar()',
    'public.cobros_familiares(date)', 'public.detalle_cuenta(uuid)', 'public.msi_detalle()', 'public.saldos_cuentas()'] loop
    d := pg_get_functiondef(f::regprocedure);
    antes := d;
    foreach r slice 1 in array cambios loop d := replace(d, r[1], r[2]); end loop;
    if d = antes then raise exception 'Sin cambios en %', f; end if;
    if d ~ '_msi_facturadas\(m\.|_msi_primer_mes\(m\.|_ultimo_corte\(c\.|_proxima_fecha\(c\.dia_corte' then raise exception 'Quedó un cálculo con día fijo en %', f; end if;
    execute d;
  end loop;
end $$;

-- Ajusta un corte: p_fecha en el mismo mes de p_mes, o null para volver al día de la regla.
-- Lo guardado con la fecha anterior de ese corte (palomitas, fecha límite fijada, cuadres) pasa a la nueva.
create or replace function public.mover_corte(p_cuenta uuid, p_mes date, p_fecha date)
 returns date language plpgsql security definer set search_path to ''
as $$
declare c public.cuentas; v_mes date := date_trunc('month', p_mes)::date; viejo date; nuevo date;
begin
  select * into c from public.cuentas where id = p_cuenta and public._tarjeta_mia(id);
  if not found or c.tipo <> 'credito' or c.dia_corte is null then raise exception 'Tarjeta sin día de corte'; end if;
  nuevo := coalesce(p_fecha, public._corte_regla(c.dia_corte, v_mes));
  if date_trunc('month', nuevo)::date <> v_mes then raise exception 'La fecha de corte debe quedar en el mismo mes'; end if;
  viejo := public._corte_de(p_cuenta, c.dia_corte, v_mes);
  if nuevo = public._corte_regla(c.dia_corte, v_mes) then delete from public.cortes_movidos f where f.cuenta_id = p_cuenta and f.mes = v_mes;
  else insert into public.cortes_movidos (cuenta_id, mes, fecha) values (p_cuenta, v_mes, nuevo)
    on conflict (cuenta_id, mes) do update set fecha = excluded.fecha; end if;
  perform public._renombrar_corte(p_cuenta, viejo, nuevo);
  return nuevo;
end $$;

-- Mueve lo guardado por fecha de corte de una fecha a otra (sin duplicar si ya hay algo en la nueva)
create or replace function public._renombrar_corte(p_cuenta uuid, p_viejo date, p_nuevo date)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if p_viejo is null or p_viejo = p_nuevo or not public._tarjeta_mia(p_cuenta) then return; end if;
  delete from public.verificaciones v where v.cuenta_id = p_cuenta and v.corte = p_viejo
    and exists (select 1 from public.verificaciones w where w.movimiento_id = v.movimiento_id and w.corte = p_nuevo);
  update public.verificaciones set corte = p_nuevo where cuenta_id = p_cuenta and corte = p_viejo;
  if not exists (select 1 from public.fechas_corte where cuenta_id = p_cuenta and corte = p_nuevo) then
    update public.fechas_corte set corte = p_nuevo where cuenta_id = p_cuenta and corte = p_viejo;
  end if;
  update public.cuadres set corte = p_nuevo where cuenta_id = p_cuenta and corte = p_viejo;
  update public.cuentas set pago_corte_de = p_nuevo where id = p_cuenta and pago_corte_de = p_viejo;
end $$;

-- Cambia el día de corte desde el mes p_desde en adelante. Los cortes anteriores conservan su fecha de antes
-- (se guardan como cortes movidos), así los periodos y mensualidades pasados no cambian.
create or replace function public.cambiar_dia_corte(p_cuenta uuid, p_dia integer, p_desde date)
 returns void language plpgsql security definer set search_path to ''
as $$
declare c public.cuentas; desde date := date_trunc('month', p_desde)::date; m date; viejo date; nuevo date;
begin
  select * into c from public.cuentas where id = p_cuenta and public._tarjeta_mia(id);
  if not found or c.tipo <> 'credito' or c.dia_corte is null then raise exception 'Tarjeta sin día de corte'; end if;
  if p_dia is null or p_dia < 1 or p_dia > 31 then raise exception 'El día de corte va del 1 al 31'; end if;
  if p_dia = c.dia_corte then return; end if;
  -- Meses anteriores: desde el primer movimiento de la tarjeta (o su fecha de inicio), lo más antiguo que se usa
  m := date_trunc('month', least(c.fecha_saldo_inicial,
    coalesce((select min(x.fecha) from public.movimientos x where x.cuenta_id = p_cuenta or x.cuenta_destino_id = p_cuenta), c.fecha_saldo_inicial)))::date;
  while m < desde loop
    if not exists (select 1 from public.cortes_movidos f where f.cuenta_id = p_cuenta and f.mes = m)
      and public._corte_regla(c.dia_corte, m) <> public._corte_regla(p_dia, m) then
      insert into public.cortes_movidos (cuenta_id, mes, fecha) values (p_cuenta, m, public._corte_regla(c.dia_corte, m));
    end if;
    m := (m + interval '1 month')::date;
  end loop;
  -- Del mes elegido en adelante: lo guardado con el corte de la regla vieja pasa al de la nueva
  for m in select distinct date_trunc('month', x.corte)::date from (
      select corte from public.verificaciones where cuenta_id = p_cuenta
      union select corte from public.fechas_corte where cuenta_id = p_cuenta
      union select corte from public.cuadres where cuenta_id = p_cuenta and corte is not null) x
    where x.corte >= desde loop
    if not exists (select 1 from public.cortes_movidos f where f.cuenta_id = p_cuenta and f.mes = m) then
      viejo := public._corte_regla(c.dia_corte, m); nuevo := public._corte_regla(p_dia, m);
      perform public._renombrar_corte(p_cuenta, viejo, nuevo);
    end if;
  end loop;
  update public.cuentas set dia_corte = p_dia where id = p_cuenta;
end $$;

-- _renombrar_corte solo se usa desde mover_corte y cambiar_dia_corte
revoke execute on function public._renombrar_corte(uuid, date, date) from public, anon, authenticated;
