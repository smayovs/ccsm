-- El recordatorio de pago usa las cifras nuevas (resumen_tarjetas): una tarjeta marcada como pagada ya no avisa.
create or replace function public.recordatorios_hoy()
 returns table(user_id uuid, titulo text, cuerpo text, url text)
 language plpgsql
 security definer
 set search_path to ''
as $function$
#variable_conflict use_column
declare
  u record; t record; dia date := public.hoy(); falta numeric; f date;
begin
  for u in select distinct s.user_id as uid, coalesce(p.notificaciones, '{}'::jsonb) as prefs
           from public.push_suscripciones s left join public.preferencias p on p.user_id = s.user_id loop
    perform set_config('request.jwt.claims', json_build_object('sub', u.uid, 'role', 'authenticated')::text, true);
    if coalesce((u.prefs->>'pagos')::boolean, true) then
      for t in select c.id, c.nombre, d.value as det
               from jsonb_each(public.resumen_tarjetas()) d join public.cuentas c on c.id::text = d.key loop
        f := (t.det->>'fecha_pago')::date;
        falta := greatest(0, coalesce((t.det->>'pago_corte')::numeric, 0) - coalesce((t.det->>'pagado_desde_corte')::numeric, 0));
        if f is not null and falta > 0.5 and f in (dia, dia + 1) then
          user_id := u.uid;
          titulo := (case when f = dia then 'Hoy vence tu pago de ' else 'Mañana vence tu pago de ' end) || t.nombre;
          cuerpo := 'Son $' || to_char(falta, 'FM999,999,990.00') || ' para no generar intereses. Si ya la pagaste, márcala como pagada.';
          url := '#/cuenta/' || t.id;
          return next;
        end if;
      end loop;
    end if;
    if coalesce((u.prefs->>'ingresos')::boolean, true) then
      for t in select i.id, i.descripcion, i.monto from public.ingresos_programados i where i.creado_por = u.uid and i.fecha = dia loop
        user_id := u.uid;
        titulo := '¿Ya llegó tu ' || t.descripcion || '?';
        cuerpo := 'Confírmalo con el monto real (aprox. $' || to_char(t.monto, 'FM999,999,990.00') || ').';
        url := '#/ingreso-programado/' || t.id;
        return next;
      end loop;
    end if;
  end loop;
end
$function$;
