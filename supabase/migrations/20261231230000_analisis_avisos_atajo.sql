-- Análisis por corte, avisos nuevos y atajo del iPhone solo con tarjetas de crédito.

-- Parte de otras personas en cada cargo: el cargo completo, su división o, si es una suscripción dividida que llegó sin dividir, su proporción.
-- Mismas reglas que cargarCobros en src/cobros.ts: si cambias una, cambia la otra.
create or replace function public._partes_cargos(p_user uuid)
 returns table(movimiento_id uuid, familiar_id uuid, monto numeric, sus boolean)
 language sql stable security definer set search_path to '' as $function$
  select m.id, m.familiar_id, m.monto, false from public.movimientos m join public.familiares f on f.id = m.familiar_id and f.propietario_id = p_user
  where m.tipo = 'gasto'
  union all
  select pp.movimiento_id, pp.familiar_id, pp.monto, false from public.partes_personas pp join public.familiares f on f.id = pp.familiar_id and f.propietario_id = p_user
  union all
  select m.id, sp.familiar_id, round(sp.monto * m.monto / s.monto, 2), true
  from public.suscripciones s join public.suscripcion_partes sp on sp.suscripcion_id = s.id join public.familiares f on f.id = sp.familiar_id and f.propietario_id = p_user
  join public.movimientos m on m.hogar_id = s.hogar_id and m.creado_por = p_user and m.tipo = 'gasto' and m.fecha >= s.fecha_referencia
    and ((coalesce(s.palabra_clave, '') <> '' and position(upper(s.palabra_clave) in upper(coalesce(m.comercio, '') || ' ' || coalesce(m.descripcion, ''))) > 0)
      or lower(trim(coalesce(m.descripcion, ''))) = lower(trim(s.servicio)))
  where s.activa and s.monto > 0 and m.familiar_id is null and not exists (select 1 from public.partes_personas x where x.movimiento_id = m.id)
$function$;

-- Lo que otras personas deben hoy, cargo por cargo, con la misma clave que cobros_marcados y el mes del corte en que entró
create or replace function public._cobros_pendientes(p_user uuid)
 returns table(familiar_id uuid, cuenta_id uuid, mes date, clave text, monto numeric)
 language sql stable security definer set search_path to '' as $function$
  with cargos as (
    select p.familiar_id, m.cuenta_id, case when m.meses_msi is null or m.cobro_completo or p.sus then public._msi_primer_mes_c(m.cuenta_id, m.fecha, c.dia_corte)
        else (public._msi_primer_mes_c(m.cuenta_id, m.fecha, c.dia_corte) + make_interval(months => k.n - 1))::date end as mes,
      m.id || '|' || p.familiar_id || case when m.meses_msi is null or m.cobro_completo or p.sus then '' else '|' || k.n end as clave,
      case when m.meses_msi is null or m.cobro_completo or p.sus then p.monto
        else public._msi_cobrado(p.monto, m.meses_msi, k.n) - public._msi_cobrado(p.monto, m.meses_msi, k.n - 1) end as monto
    from public._partes_cargos(p_user) p join public.movimientos m on m.id = p.movimiento_id
    left join public.cuentas c on c.id = m.cuenta_id and c.tipo = 'credito'
    cross join lateral generate_series(1, case when m.meses_msi is null or m.cobro_completo or p.sus then 1
      else public._msi_facturadas_c(m.cuenta_id, m.fecha, c.dia_corte, m.meses_msi, public.hoy()) end) k(n)
    where m.fecha <= public.hoy() or (m.meses_msi is not null and not coalesce(m.cobro_completo, false))
    union all
    -- Suscripciones divididas cuyo cargo aún no se registra
    select sp.familiar_id, s.cuenta_id, public._msi_primer_mes_c(s.cuenta_id, f.fecha, c.dia_corte), 'sus:' || s.id || ':' || f.fecha || '|' || sp.familiar_id, sp.monto
    from public.suscripciones s join public.suscripcion_partes sp on sp.suscripcion_id = s.id
    join public.familiares fa on fa.id = sp.familiar_id and fa.propietario_id = p_user
    left join public.cuentas c on c.id = s.cuenta_id and c.tipo = 'credito'
    cross join lateral generate_series(date_trunc('month', s.cobros_desde), date_trunc('month', public.hoy()), interval '1 month') g(mes)
    cross join lateral (select public._corte_regla(extract(day from s.fecha_referencia)::int, g.mes::date) as fecha) f
    where s.activa and f.fecha >= s.fecha_referencia and f.fecha <= public.hoy()
      and mod(((extract(year from f.fecha) - extract(year from s.fecha_referencia)) * 12 + extract(month from f.fecha) - extract(month from s.fecha_referencia))::int, s.frecuencia_meses::int) = 0
      and not exists (select 1 from public.movimientos m where m.hogar_id = s.hogar_id and m.tipo = 'gasto' and date_trunc('month', m.fecha) = g.mes and m.fecha >= s.fecha_referencia
        and ((coalesce(s.palabra_clave, '') <> '' and position(upper(s.palabra_clave) in upper(coalesce(m.comercio, '') || ' ' || coalesce(m.descripcion, ''))) > 0)
          or lower(trim(coalesce(m.descripcion, ''))) = lower(trim(s.servicio)))))
  select c.familiar_id, c.cuenta_id, c.mes, c.clave, c.monto from cargos c
  where not exists (select 1 from public.cobros_marcados k where k.user_id = p_user and k.clave = c.clave)
$function$;

-- Análisis: cada corte de cada tarjeta, desglosado por clase, categoría y persona (familiar_id nulo = tuyo). Suma lo mismo que resumen_corte;
-- la clase 'banco' es la diferencia con el total del estado de cuenta, si se escribió.
-- Cada paso va "materialized": sin eso, las fechas de corte se recalculan por cada movimiento y tarda más de lo que permite la base (8 s).
create or replace function public.analisis_cortes(p_desde date, p_hasta date)
 returns jsonb language sql stable security definer set search_path to '' as $function$
  with t as materialized (select c.* from public.cuentas c where c.tipo = 'credito' and c.dia_corte is not null and c.hogar_id = public.mi_hogar()
      and (c.propietario_id = auth.uid() or c.propietario_id is null)),
  p as materialized (select t.id as cuenta_id, t.dia_corte, g.mes::date as mes, public._corte_de(t.id, t.dia_corte, (g.mes - interval '1 month')::date) as ini,
      public._corte_de(t.id, t.dia_corte, g.mes::date) as fin
    from t cross join generate_series(date_trunc('month', p_desde), least(date_trunc('month', p_hasta), date_trunc('month', p_desde) + interval '35 months'), interval '1 month') g(mes)),
  partes as materialized (select * from public._partes_cargos(auth.uid())),
  msi as materialized (select m.id, m.cuenta_id, m.categoria_id, m.monto, m.meses_msi, public._msi_primer_mes_c(t.id, m.fecha, t.dia_corte) as d
    from public.movimientos m join t on t.id = m.cuenta_id where m.tipo = 'gasto' and m.meses_msi is not null),
  cargos as materialized (
    select p.cuenta_id, p.mes, 'compra' as clase, m.categoria_id, m.monto, m.id as mov, null::int as meses, null::int as n
    from p join public.movimientos m on m.cuenta_id = p.cuenta_id and m.tipo = 'gasto' and m.meses_msi is null and m.origen <> 'Saldo inicial' and m.fecha > p.ini and m.fecha <= p.fin
    union all
    select p.cuenta_id, p.mes, 'msi', m.categoria_id, public._msi_cobrado(m.monto, m.meses_msi, k.n) - public._msi_cobrado(m.monto, m.meses_msi, k.n - 1), m.id, m.meses_msi, k.n
    from msi m join p on p.cuenta_id = m.cuenta_id
    cross join lateral (select ((extract(year from p.mes) - extract(year from m.d)) * 12 + extract(month from p.mes) - extract(month from m.d) + 1)::int as n) k
    where k.n between 1 and m.meses_msi),
  otros as materialized (
    select c.cuenta_id, c.mes, c.clase, c.categoria_id, c.mov, r.familiar_id,
      case when c.meses is null then r.monto else public._msi_cobrado(r.monto, c.meses, c.n) - public._msi_cobrado(r.monto, c.meses, c.n - 1) end as monto
    from cargos c join partes r on r.movimiento_id = c.mov),
  esperadas as materialized (select p.cuenta_id, p.mes, s.* from p cross join lateral public._suscripciones_esperadas(p.cuenta_id, p.ini, p.fin) s),
  esp_otros as materialized (select e.cuenta_id, e.mes, e.categoria_id, e.suscripcion_id, sp.familiar_id, sp.monto from esperadas e
    join public.suscripcion_partes sp on sp.suscripcion_id = e.suscripcion_id join public.familiares f on f.id = sp.familiar_id and f.propietario_id = auth.uid()),
  lineas as materialized (
    select cuenta_id, mes, clase, categoria_id, familiar_id, monto from otros
    union all
    select c.cuenta_id, c.mes, c.clase, c.categoria_id, null, c.monto - coalesce(o.monto, 0) from cargos c
      left join (select mov, mes, sum(monto) as monto from otros group by 1, 2) o on o.mov = c.mov and o.mes = c.mes
    union all
    select cuenta_id, mes, 'suscripcion', categoria_id, familiar_id, monto from esp_otros
    union all
    select e.cuenta_id, e.mes, 'suscripcion', e.categoria_id, null, e.monto - coalesce((select sum(o.monto) from esp_otros o where o.suscripcion_id = e.suscripcion_id and o.cuenta_id = e.cuenta_id and o.mes = e.mes), 0) from esperadas e
    union all
    select p.cuenta_id, p.mes, 'devolucion', null, null, -m.monto from p join public.movimientos m on m.cuenta_id = p.cuenta_id and m.tipo in ('ingreso', 'reembolso') and m.fecha > p.ini and m.fecha <= p.fin),
  todo as (
    select * from lineas
    union all
    select k.cuenta_id, k.mes, 'banco', null, null, k.total_banco - coalesce((select sum(l.monto) from lineas l where l.cuenta_id = k.cuenta_id and l.mes = k.mes), 0)
    from public.cortes k join p on p.cuenta_id = k.cuenta_id and p.mes = k.mes where k.total_banco is not null),
  suma as (select cuenta_id, mes, clase, categoria_id, familiar_id, sum(monto) as monto from todo group by 1, 2, 3, 4, 5 having abs(sum(monto)) > 0.004)
  select coalesce(jsonb_agg(jsonb_build_object('cuenta_id', s.cuenta_id, 'mes', s.mes, 'clase', s.clase, 'familiar_id', s.familiar_id, 'monto', s.monto,
    'categoria_id', p.id, 'categoria', p.nombre, 'icono', p.icono, 'sub_id', case when c.padre_id is not null then c.id end, 'sub', case when c.padre_id is not null then c.nombre end)), '[]'::jsonb)
  from suma s left join public.categorias c on c.id = s.categoria_id left join public.categorias p on p.id = coalesce(c.padre_id, c.id)
$function$;

revoke all on function public._partes_cargos(uuid), public._cobros_pendientes(uuid) from public, anon, authenticated;
revoke all on function public.analisis_cortes(date, date) from public, anon;
grant execute on function public.analisis_cortes(date, date) to authenticated;

-- Avisos de las 9:00: pago por vencer, ya cortó y falta revisar, suscripción que se cobra mañana y lo que te deben tres días antes de pagar.
-- Cada uno se apaga en preferencias.notificaciones (pagos, cortes, suscripciones, cobros).
create or replace function public.recordatorios_hoy()
 returns table(user_id uuid, titulo text, cuerpo text, url text)
 language plpgsql
 security definer
 set search_path to ''
as $function$
#variable_conflict use_column
declare
  u record; t record; dia date := public.hoy(); falta numeric; f date; tarjetas jsonb; nombres text[]; quien uuid; lista text; total numeric;
begin
  for u in select distinct s.user_id as uid, coalesce(p.notificaciones, '{}'::jsonb) as prefs
           from public.push_suscripciones s left join public.preferencias p on p.user_id = s.user_id loop
    perform set_config('request.jwt.claims', json_build_object('sub', u.uid, 'role', 'authenticated')::text, true);
    tarjetas := public.resumen_tarjetas();
    nombres := '{}'; quien := null;
    for t in select c.id, c.nombre, d.value as det, d.value -> 'cortes' -> -1 as corte
             from jsonb_each(tarjetas) d join public.cuentas c on c.id::text = d.key order by c.orden loop
      f := (t.det->>'fecha_pago')::date;
      falta := greatest(0, coalesce((t.det->>'pago_corte')::numeric, 0) - coalesce((t.det->>'pagado_desde_corte')::numeric, 0));
      -- Pago por vencer: hoy o mañana, si no está marcada como pagada
      if coalesce((u.prefs->>'pagos')::boolean, true) and f is not null and falta > 0.5 and f in (dia, dia + 1) then
        user_id := u.uid;
        titulo := (case when f = dia then 'Hoy vence tu pago de ' else 'Mañana vence tu pago de ' end) || t.nombre;
        cuerpo := 'Son $' || to_char(falta, 'FM999,999,990.00') || ' para no generar intereses. Si ya la pagaste, márcala como pagada.';
        url := '#/cuenta/' || t.id;
        return next;
      end if;
      -- Cobros: tres días antes de pagar la tarjeta, lo que otras personas aún te deben de ese corte
      if coalesce((u.prefs->>'cobros')::boolean, true) and f = dia + 3 then
        select string_agg(x.nombre || ' $' || to_char(x.debe, 'FM999,999,990.00'), ', ' order by x.debe desc), sum(x.debe) into lista, total
        from (select fa.nombre, sum(k.monto) as debe from public._cobros_pendientes(u.uid) k join public.familiares fa on fa.id = k.familiar_id
              where k.cuenta_id = t.id and k.mes = (t.corte->>'mes')::date group by fa.id, fa.nombre having sum(k.monto) > 0.5) x;
        if total > 0.5 then
          user_id := u.uid;
          titulo := 'Te deben $' || to_char(total, 'FM999,999,990.00') || ' de ' || t.nombre;
          cuerpo := lista || '. La tarjeta vence en 3 días.';
          url := '#/cobros';
          return next;
        end if;
      end if;
      -- Cortó ayer y falta revisarla
      if (t.corte->>'fin')::date = dia - 1 and not coalesce((t.corte->>'revisado')::boolean, false) and coalesce((t.corte->>'total')::numeric, 0) > 0.5 then
        nombres := nombres || t.nombre; quien := t.id;
      end if;
    end loop;
    if coalesce((u.prefs->>'cortes')::boolean, true) and cardinality(nombres) > 0 then
      user_id := u.uid;
      titulo := case when cardinality(nombres) = 1 then 'Ya cortó ' || nombres[1] else 'Ya cortaron ' || cardinality(nombres) || ' tarjetas' end;
      cuerpo := case when cardinality(nombres) = 1 then 'Revisa el corte contra tu estado de cuenta.' else array_to_string(nombres, ', ') || '. Revisa sus cortes contra tus estados de cuenta.' end;
      url := case when cardinality(nombres) = 1 then '#/revisar/' || quien else '#/revisar' end;
      return next;
    end if;
    -- Suscripciones que se cobran mañana (las que ya se registraron o se omitieron no salen)
    if coalesce((u.prefs->>'suscripciones')::boolean, true) then
      for t in select s.servicio, s.monto, c.nombre from jsonb_object_keys(tarjetas) k join public.cuentas c on c.id::text = k
               cross join lateral public._suscripciones_esperadas(c.id, dia, dia + 1) s loop
        user_id := u.uid;
        titulo := 'Mañana se cobra ' || t.servicio;
        cuerpo := '$' || to_char(t.monto, 'FM999,999,990.00') || ' en ' || t.nombre || '.';
        url := '#/suscripciones';
        return next;
      end loop;
    end if;
  end loop;
end
$function$;

-- Atajo del iPhone: solo tarjetas de crédito, gasto o devolución. Se parte de la definición vigente; si no es la esperada, falla sin cambiar nada.
do $do$
declare f text; cambios text[];
begin
  f := pg_get_functiondef('public.atajo_registrar(text,jsonb)'::regprocedure);
  cambios := array[
    $a$when 'reembolso' then 'reembolso' else null end;$a$, $b$when 'reembolso' then 'reembolso' when 'devolución' then 'ingreso' when 'devolucion' then 'ingreso' else null end;$b$,
    $a$  v_monto := public._parse_monto(d ->> 'monto');$a$, $b$  -- La app solo lleva tarjetas de crédito: "Ingreso" es una devolución a la tarjeta
  if v_tipo = 'transferencia' then return jsonb_build_object('ok', false, 'mensaje', 'La app ya no registra transferencias. Para el pago de una tarjeta, márcala como pagada en Tarjetas.'); end if;
  if v_tipo = 'reembolso' then return jsonb_build_object('ok', false, 'mensaje', 'Lo que te pagan se marca en Cobros, ya no se registra desde el atajo.'); end if;

  v_monto := public._parse_monto(d ->> 'monto');$b$,
    $a$  select user_id, nombre into otro_id, otro_nombre from public.miembros where hogar_id = h and user_id <> u limit 1;
$a$, '',
    $a$  v_texto := upper($a$, $b$  if v_tipo = 'ingreso' then v_desc := coalesce(v_desc, 'Devolución'); end if;
  v_texto := upper($b$,
    $a$is null) and lower(nombre) = lower(trim(coalesce(d ->> 'cuenta', '')));
  if v_cuenta is null and$a$, $b$is null) and tipo = 'credito' and lower(nombre) = lower(trim(coalesce(d ->> 'cuenta', '')));
  if v_cuenta is null and$b$,
    $a$is null) and coalesce(nombre_wallet, '') <> ''$a$, $b$is null) and tipo = 'credito' and coalesce(nombre_wallet, '') <> ''$b$,
    $a$  if v_cuenta is null then
    if v_tipo = 'gasto' then$a$, $b$  -- Una cuenta conocida que no es de crédito no se registra (la app no la muestra)
  if v_cuenta is null then
    select nombre into v_cuenta_nombre from public.cuentas
    where hogar_id = h and (propietario_id = u or propietario_id is null) and tipo <> 'credito'
      and (lower(nombre) = lower(trim(coalesce(d ->> 'cuenta', '')))
        or (coalesce(nombre_wallet, '') <> '' and position(lower(nombre_wallet) in lower(coalesce(d ->> 'tarjeta', ''))) > 0)) limit 1;
    if v_cuenta_nombre is not null then
      return jsonb_build_object('ok', true, 'mensaje', v_cuenta_nombre || ' no es tarjeta de crédito: no se registró.');
    end if;
  end if;
  if v_cuenta is null then
    if v_tipo = 'gasto' then$b$,
    $a$  if v_tipo not in ('gasto', 'ingreso') then v_cat := null; end if;$a$, $b$  if v_tipo <> 'gasto' then v_cat := null; end if;$b$,
    $a$msg := 'Ingreso de '$a$, $b$msg := 'Devolución de '$b$];
  for i in 1 .. array_length(cambios, 1) / 2 loop
    if (length(f) - length(replace(f, cambios[2*i-1], ''))) <> length(cambios[2*i-1]) then raise exception 'atajo_registrar: el cambio % no coincide una sola vez', i; end if;
    f := replace(f, cambios[2*i-1], cambios[2*i]);
  end loop;
  execute f;

  f := pg_get_functiondef('public._atajo_catalogos_base(text)'::regprocedure);
  cambios := array[
    $a$'["Gasto","Ingreso","Transferencia","Reembolso"]'$a$, $b$'["Gasto","Devolución"]'$b$,
    $a$where hogar_id = h and activa and ($a$, $b$where hogar_id = h and activa and tipo = 'credito' and ($b$,
    $a$  select nombre into otro from public.miembros where hogar_id = h and user_id <> u limit 1;
$a$, '',
    $a$'{}'::jsonb)) into cats;$a$, $b$'{}'::jsonb),
    'Devolución', '{"Devolución":["(general)"]}'::jsonb) into cats;$b$];
  for i in 1 .. array_length(cambios, 1) / 2 loop
    if (length(f) - length(replace(f, cambios[2*i-1], ''))) <> length(cambios[2*i-1]) then raise exception '_atajo_catalogos_base: el cambio % no coincide una sola vez', i; end if;
    f := replace(f, cambios[2*i-1], cambios[2*i]);
  end loop;
  execute f;

  f := pg_get_functiondef('public.atajo_catalogos(text)'::regprocedure);
  if position($a$'Ingreso', (select$a$ in f) = 0 then raise exception 'atajo_catalogos cambió'; end if;
  execute replace(f, $a$'Ingreso', (select$a$, $b$'Devolución', '["Devolución"]'::jsonb,
    'Ingreso', (select$b$);
end $do$;
