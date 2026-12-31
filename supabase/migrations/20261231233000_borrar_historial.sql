-- Borrar historial (Más › Tu historial). Dos modos:
--  'antiguo': cargos de cortes ya pagados hasta p_hasta. No cambia lo que debes ni lo que te deben: conserva las compras a meses sin terminar,
--             lo pendiente de cobro y los cortes sin pagar. El último corte de cada tarjeta nunca se toca.
--  'todo':    empieza de cero (una tarjeta, o todas junto con los movimientos de antes que la app ya no muestra).
-- Solo borra movimientos creados por quien lo pide y en tarjetas suyas (no las conjuntas).

-- Hasta qué mes se puede borrar en cada tarjeta
create or replace function public._historial_limites(p_user uuid, p_cuenta uuid, p_hasta date)
 returns table(cuenta_id uuid, dia_corte integer, tope date, limite date)
 language sql stable security definer set search_path to ''
as $function$
  select c.id, c.dia_corte::int, t.tope, least(t.tope, (select (min(g.mes) - interval '1 month')::date
      from generate_series(coalesce(c.cortes_desde, t.ult), t.ult, interval '1 month') g(mes)
      left join public.cortes k on k.cuenta_id = c.id and k.mes = g.mes::date
      cross join lateral public._corte_montos(c.id, g.mes::date) x
      where k.pagado_at is null and coalesce(k.total_banco, x.contado + x.mensualidades + x.suscripciones - x.devoluciones) > 0.5))
  from public.cuentas c
  cross join lateral (select date_trunc('month', public._ultimo_corte_c(c.id, c.dia_corte, public.hoy()))::date as ult) u
  cross join lateral (select u.ult, least(date_trunc('month', p_hasta)::date, (u.ult - interval '1 month')::date) as tope) t
  where c.tipo = 'credito' and c.dia_corte is not null and c.propietario_id = p_user and (p_cuenta is null or c.id = p_cuenta)
$function$;

-- Movimientos del alcance elegido. "motivo" dice por qué se conserva; si es nulo, se borra.
create or replace function public._historial_alcance(p_user uuid, p_modo text, p_cuenta uuid, p_hasta date)
 returns table(movimiento_id uuid, fecha date, monto numeric, motivo text)
 language sql stable security definer set search_path to ''
as $function$
  with pend as materialized (select distinct split_part(q.clave, '|', 1) as mov from public._cobros_pendientes(p_user) q where p_modo = 'antiguo')
  select m.id, m.fecha, m.monto, null::text
  from public.movimientos m left join public.cuentas c on c.id = m.cuenta_id
  where p_modo = 'todo' and m.creado_por = p_user and m.tipo <> 'liquidacion'
    and case when p_cuenta is null then c.id is null or c.propietario_id = p_user else m.cuenta_id = p_cuenta and c.propietario_id = p_user end
  union all
  select m.id, m.fecha, m.monto, case
      when f.fin > l.tope then 'meses'
      when f.fin > l.limite then 'sin_pagar'
      when exists (select 1 from pend where pend.mov = m.id::text) then 'te_deben' end
  from public._historial_limites(p_user, p_cuenta, case when p_modo = 'antiguo' then p_hasta end) l
  join public.movimientos m on m.cuenta_id = l.cuenta_id and m.creado_por = p_user and m.tipo in ('gasto', 'ingreso')
  cross join lateral (select public._msi_primer_mes_c(l.cuenta_id, m.fecha, l.dia_corte) as ini) i
  cross join lateral (select (i.ini + make_interval(months => coalesce(m.meses_msi, 1) - 1))::date as fin) f
  where p_modo = 'antiguo' and p_hasta is not null and i.ini <= l.tope
$function$;

-- Lo que se borraría y lo que se conserva, sin tocar nada
create or replace function public.historial_previa(p_modo text, p_cuenta uuid default null, p_hasta date default null)
 returns jsonb
 language plpgsql stable security definer set search_path to ''
as $function$
declare r jsonb; u uuid := auth.uid();
begin
  if u is null then raise exception 'Inicia sesión'; end if;
  if p_modo is null or p_modo not in ('antiguo', 'todo') or (p_modo = 'antiguo' and p_hasta is null) then raise exception 'Elige qué borrar'; end if;
  if p_cuenta is not null and not exists (select 1 from public.cuentas where id = p_cuenta and propietario_id = u and tipo = 'credito') then raise exception 'Tarjeta no encontrada'; end if;
  select jsonb_build_object('n', count(*) filter (where a.motivo is null), 'total', coalesce(sum(a.monto) filter (where a.motivo is null), 0),
    'desde', min(a.fecha) filter (where a.motivo is null), 'hasta', max(a.fecha) filter (where a.motivo is null),
    'meses', count(*) filter (where a.motivo = 'meses'), 'te_deben', count(*) filter (where a.motivo = 'te_deben'), 'sin_pagar', count(*) filter (where a.motivo = 'sin_pagar'))
    into r from public._historial_alcance(u, p_modo, p_cuenta, p_hasta) a;
  return r || jsonb_build_object('cortes', case when p_modo = 'todo'
    then (select count(*) from public.cortes k join public.cuentas c on c.id = k.cuenta_id where c.propietario_id = u and c.tipo = 'credito' and (p_cuenta is null or c.id = p_cuenta))
    else (select count(*) from public.cortes k join public._historial_limites(u, p_cuenta, p_hasta) l on l.cuenta_id = k.cuenta_id and k.mes <= l.limite) end);
end $function$;

-- Lo que no debe cambiar al borrar lo antiguo: cada corte que se conserva, lo que falta por facturar y lo que te deben
create or replace function public._historial_huella(p_user uuid, p_cuentas uuid[], p_limites date[])
 returns jsonb
 language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'cortes', (select jsonb_agg(jsonb_build_array(l.id, g.mes::date, x.contado, x.devoluciones, x.mensualidades, x.suscripciones) order by l.id, g.mes)
      from unnest(p_cuentas, p_limites) l(id, limite) join public.cuentas c on c.id = l.id
      cross join lateral generate_series(l.limite + interval '1 month', date_trunc('month', public.hoy()) + interval '1 month', interval '1 month') g(mes)
      cross join lateral public._corte_montos(l.id, g.mes::date) x),
    'facturar', (select sum(m.monto - public._msi_cobrado(m.monto, m.meses_msi, public._msi_facturadas_c(c.id, m.fecha, c.dia_corte, m.meses_msi, public.hoy())))
      from public.movimientos m join public.cuentas c on c.id = m.cuenta_id where c.id = any(p_cuentas) and m.tipo = 'gasto' and m.meses_msi is not null),
    'cobros', (select jsonb_agg(jsonb_build_array(q.clave, q.monto) order by q.clave) from public._cobros_pendientes(p_user) q))
$function$;

-- Borra de forma definitiva. Pide la palabra BORRAR y los mismos números de la vista previa: si algo cambió entre tanto, no borra nada.
create or replace function public.borrar_historial(p_modo text, p_cuenta uuid, p_hasta date, p_n integer, p_total numeric, p_confirmo text)
 returns integer
 language plpgsql security definer set search_path to ''
as $function$
declare
  u uuid := auth.uid(); v jsonb; ids uuid[]; tarjetas uuid[]; limites date[]; f_ini date; f_fin date;
  esperadas text[]; pendientes text[]; antes jsonb;
begin
  if p_confirmo is distinct from 'BORRAR' then raise exception 'Falta confirmar'; end if;
  perform pg_advisory_xact_lock(hashtext('borrar_historial'), hashtext(u::text));
  v := public.historial_previa(p_modo, p_cuenta, p_hasta);  -- también valida sesión y tarjeta
  if (v ->> 'n')::int = 0 then raise exception 'No hay nada que borrar'; end if;
  if (v ->> 'n')::int is distinct from p_n or (v ->> 'total')::numeric is distinct from p_total then
    raise exception 'Tus movimientos cambiaron. Revisa otra vez qué se borraría';
  end if;

  select array_agg(a.movimiento_id), min(a.fecha) - 10, max(a.fecha) + 10 into ids, f_ini, f_fin
    from public._historial_alcance(u, p_modo, p_cuenta, p_hasta) a where a.motivo is null;
  if p_modo = 'antiguo' then
    select array_agg(l.cuenta_id), array_agg(l.limite) into tarjetas, limites from public._historial_limites(u, p_cuenta, p_hasta) l;
    -- Al quitar el cargo de una suscripción, volvería a salir como esperada en ese corte, o su parte como pendiente de cobro
    select array_agg(s.suscripcion_id || '|' || s.fecha) into esperadas from unnest(tarjetas) t(id) cross join lateral public._suscripciones_esperadas(t.id, f_ini, f_fin) s;
    select array_agg(q.clave) into pendientes from public._cobros_pendientes(u) q;
    antes := public._historial_huella(u, tarjetas, limites);
  else
    select array_agg(c.id), array_agg(date_trunc('month', public._ultimo_corte_c(c.id, c.dia_corte, public.hoy()))::date) into tarjetas, limites
      from public.cuentas c where c.propietario_id = u and c.tipo = 'credito' and (p_cuenta is null or c.id = p_cuenta);
  end if;

  delete from public.movimientos where id = any(ids);
  delete from public.historial where movimiento_id = any(ids);
  delete from public.cobros_marcados k using unnest(ids) i(id) where k.user_id = u and split_part(k.clave, '|', 1) = i.id::text;

  if p_modo = 'antiguo' then
    insert into public.suscripciones_omitidas (suscripcion_id, mes)
      select distinct s.suscripcion_id, date_trunc('month', s.fecha)::date from unnest(tarjetas) t(id) cross join lateral public._suscripciones_esperadas(t.id, f_ini, f_fin) s
      where (s.suscripcion_id || '|' || s.fecha) <> all(coalesce(esperadas, '{}')) on conflict do nothing;
    insert into public.cobros_marcados (user_id, clave)
      select u, q.clave from public._cobros_pendientes(u) q where q.clave <> all(coalesce(pendientes, '{}')) on conflict do nothing;
  else
    -- De cero: tampoco queda pendiente la parte de suscripciones ya cobradas
    insert into public.cobros_marcados (user_id, clave)
      select u, q.clave from public._cobros_pendientes(u) q where p_cuenta is null or q.cuenta_id = p_cuenta on conflict do nothing;
  end if;

  -- Los cortes borrados cuentan como pagados. Los días de corte movidos se quedan: de ellos dependen las mensualidades.
  delete from public.cortes k using unnest(tarjetas, limites) l(id, limite) where k.cuenta_id = l.id and k.mes <= l.limite;
  delete from public.fechas_corte k using unnest(tarjetas, limites) l(id, limite) where k.cuenta_id = l.id and k.corte < (l.limite + interval '1 month')::date;
  delete from public.cuadres k using unnest(tarjetas, limites) l(id, limite) where k.cuenta_id = l.id and (p_modo = 'todo' or k.corte < (l.limite + interval '1 month')::date);
  update public.cuentas c set cortes_desde = (l.limite + interval '1 month')::date from unnest(tarjetas, limites) l(id, limite)
    where c.id = l.id and l.limite is not null and (c.cortes_desde is null or c.cortes_desde <= l.limite);

  if p_modo = 'antiguo' and public._historial_huella(u, tarjetas, limites) is distinct from antes then
    raise exception 'Lo que debes o te deben habría cambiado, así que no se borró nada';
  end if;
  return coalesce(array_length(ids, 1), 0);
end $function$;

revoke all on function public._historial_limites(uuid, uuid, date), public._historial_alcance(uuid, text, uuid, date), public._historial_huella(uuid, uuid[], date[]) from public, anon, authenticated;
revoke all on function public.historial_previa(text, uuid, date), public.borrar_historial(text, uuid, date, integer, numeric, text) from public, anon;
grant execute on function public.historial_previa(text, uuid, date), public.borrar_historial(text, uuid, date, integer, numeric, text) to authenticated;
