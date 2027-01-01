-- Lista corta de categorías: 14 categorías y 16 subcategorías en lugar de 16 y 76.
--  * simplificar_categorias(p_user) reutiliza las categorías que siguen (les cambia el nombre), pasa a ellas movimientos, reglas,
--    suscripciones, repartos e ingresos programados, y archiva las demás. No borra nada.
--  * Antes guarda cómo estaba todo en categorias_respaldo (sin acceso desde la app).
--  * «Otros › Por clasificar» queda archivada, pero no se borra ni se renombra: atajo_registrar deja ahí lo que no reconoce.
--  * preferencias.categorias_hogar: cada quien decide si ve las categorías del hogar (app y atajo).
-- Se corrió una sola vez, para quien lo pidió: select public.simplificar_categorias('<user_id>');

alter table public.preferencias add column if not exists categorias_hogar boolean not null default true;

create table if not exists public.categorias_respaldo (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  tabla text not null, fila_id uuid not null, antes jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.categorias_respaldo enable row level security;
revoke all on public.categorias_respaldo from anon, authenticated;

create or replace function public.simplificar_categorias(p_user uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  h uuid; casa uuid; r record; v_de uuid[]; v_a uuid; t text;
begin
  select hogar_id into h from public.miembros where user_id = p_user;
  if h is null then raise exception 'Sin hogar'; end if;
  if exists (select 1 from public.categorias_respaldo where user_id = p_user) then raise exception 'Ya se aplicó'; end if;

  -- Respaldo
  insert into public.categorias_respaldo (user_id, tabla, fila_id, antes)
  select p_user, 'categorias', id, to_jsonb(c) from public.categorias c where propietario_id = p_user;
  foreach t in array array['movimientos', 'reglas', 'suscripciones', 'ingresos_programados'] loop
    execute format('insert into public.categorias_respaldo (user_id, tabla, fila_id, antes)
      select $1, %L, x.id, jsonb_build_object(''categoria_id'', x.categoria_id) from public.%I x
      join public.categorias c on c.id = x.categoria_id where c.propietario_id = $1', t, t) using p_user;
  end loop;

  insert into public.categorias_respaldo (user_id, tabla, fila_id, antes) -- repartos no tiene id
  select p_user, 'repartos', x.movimiento_id, to_jsonb(x) from public.repartos x
  join public.categorias c on c.id = x.categoria_id where c.propietario_id = p_user;

  -- Nombres nuevos (subcategorías primero: se buscan por el nombre viejo de su categoría)
  create temp table _n (padre text, viejo text, nuevo text) on commit drop;
  insert into _n values
    ('Vivienda', 'Artículos para el hogar', 'Artículos y muebles'), ('Vivienda', 'Mantenimiento y reparaciones', 'Mantenimiento y limpieza'),
    ('Servicios', 'Luz', 'Luz, agua y gas'), ('Servicios', 'Internet', 'Internet y celular'),
    ('Transporte', 'Estacionamiento', 'Estacionamiento y casetas'), ('Transporte', 'Mantenimiento auto', 'Auto'),
    ('Salud', 'Consultas médicas', 'Consultas y estudios'), ('Entretenimiento', 'Cine, conciertos y eventos', 'Eventos y salidas');
  update public.categorias s set nombre = n.nuevo from _n n, public.categorias p
  where s.padre_id = p.id and p.propietario_id = p_user and p.tipo = 'gasto' and p.nombre = n.padre and s.nombre = n.viejo;
  update public.categorias c set nombre = x.nuevo
  from (values ('Alimentación', 'Comida'), ('Vivienda', 'Casa'), ('Regalos y celebraciones', 'Regalos'), ('Finanzas', 'Seguros y banco')) x(viejo, nuevo)
  where c.propietario_id = p_user and c.tipo = 'gasto' and c.padre_id is null and c.nombre = x.viejo;

  insert into public.categorias (hogar_id, propietario_id, tipo, nombre, icono, orden) values (h, p_user, 'gasto', 'Tecnología', 'Laptop', 0);
  select id into strict casa from public.categorias where propietario_id = p_user and tipo = 'gasto' and padre_id is null and nombre = 'Casa';
  insert into public.categorias (hogar_id, propietario_id, tipo, nombre, padre_id, orden) values (h, p_user, 'gasto', 'Mascotas', casa, 2);

  -- De dónde a dónde. sub_de null = la categoría y todas sus subcategorías; sub_a null = la categoría sin subcategoría
  create temp table _m (de text, sub_de text, a text, sub_a text) on commit drop;
  insert into _m values
    ('Comida', 'Café', 'Comida', 'Restaurantes'), ('Comida', 'Delivery', 'Comida', 'Restaurantes'),
    ('Casa', 'Muebles y decoración', 'Casa', 'Artículos y muebles'), ('Casa', 'Limpieza del hogar', 'Casa', 'Mantenimiento y limpieza'),
    ('Casa', 'Hipoteca', 'Casa', null), ('Casa', 'Renta / hipoteca', 'Casa', null),
    ('Mascotas', null, 'Casa', 'Mascotas'),
    ('Servicios', 'Agua', 'Servicios', 'Luz, agua y gas'), ('Servicios', 'Gas', 'Servicios', 'Luz, agua y gas'),
    ('Servicios', 'Celular', 'Servicios', 'Internet y celular'), ('Servicios', 'Streaming', 'Suscripciones', null),
    ('Suscripciones', null, 'Suscripciones', null),
    ('Transporte', 'Casetas', 'Transporte', 'Estacionamiento y casetas'), ('Transporte', 'Seguro auto', 'Seguros y banco', null),
    ('Transporte', 'Transporte público', 'Viajes', null),
    ('Salud', 'Ginecología', 'Salud', 'Consultas y estudios'), ('Salud', 'Dentista', 'Salud', 'Consultas y estudios'),
    ('Salud', 'Óptica', 'Salud', 'Consultas y estudios'), ('Salud', 'Análisis clínicos', 'Salud', 'Consultas y estudios'),
    ('Salud', 'Terapia', 'Salud', 'Consultas y estudios'), ('Salud', 'Seguro médico', 'Seguros y banco', null),
    ('Cuidado personal', null, 'Cuidado personal', null), ('Ropa y accesorios', null, 'Ropa y accesorios', null),
    ('Bienestar y deporte', 'Ropa deportiva', 'Ropa y accesorios', null), ('Bienestar y deporte', 'Suplementos', 'Salud', 'Medicamentos'),
    ('Bienestar y deporte', null, 'Entretenimiento', 'Hobbies'),
    ('Entretenimiento', 'Salidas y bares', 'Entretenimiento', 'Eventos y salidas'), ('Entretenimiento', 'Libros', 'Entretenimiento', 'Hobbies'),
    ('Viajes', null, 'Viajes', null), ('Educación', null, 'Otros', null), ('Regalos', null, 'Regalos', null),
    ('Seguros y banco', null, 'Seguros y banco', null), ('Otros', null, 'Otros', null);

  -- Primero las subcategorías con destino propio; después el resto de cada categoría
  for r in select * from _m order by sub_de is null loop
    select array_agg(c.id) into v_de from public.categorias c left join public.categorias p on p.id = c.padre_id
    where c.propietario_id = p_user and c.tipo = 'gasto'
      and case when r.sub_de is not null then p.nombre = r.de and c.nombre = r.sub_de
               else (c.padre_id is null and c.nombre = r.de) or p.nombre = r.de end;
    if v_de is null then continue; end if;
    select id into strict v_a from public.categorias c where c.propietario_id = p_user and c.tipo = 'gasto' and c.padre_id is null and c.nombre = r.a;
    if r.sub_a is not null then select id into strict v_a from public.categorias where padre_id = v_a and nombre = r.sub_a; end if;
    update public.movimientos set categoria_id = v_a where categoria_id = any(v_de) and categoria_id <> v_a;
    update public.reglas set categoria_id = v_a where categoria_id = any(v_de) and categoria_id <> v_a;
    update public.suscripciones set categoria_id = v_a where categoria_id = any(v_de) and categoria_id <> v_a;
    update public.repartos set categoria_id = v_a where categoria_id = any(v_de) and categoria_id <> v_a;
    update public.ingresos_programados set categoria_id = v_a where categoria_id = any(v_de) and categoria_id <> v_a;
    update public.categorias set archivada = true where id = any(v_de) and id <> v_a;
  end loop;

  -- Orden de la lista
  update public.categorias c set orden = x.o - 1
  from unnest(array['Comida', 'Casa', 'Servicios', 'Suscripciones', 'Transporte', 'Salud', 'Cuidado personal', 'Ropa y accesorios', 'Tecnología',
    'Entretenimiento', 'Viajes', 'Regalos', 'Seguros y banco', 'Otros']) with ordinality x(n, o)
  where c.propietario_id = p_user and c.tipo = 'gasto' and c.padre_id is null and c.nombre = x.n;

  insert into public.preferencias (user_id, categorias_hogar) values (p_user, false)
  on conflict (user_id) do update set categorias_hogar = false;
end $function$;
revoke all on function public.simplificar_categorias(uuid) from public, anon, authenticated;

-- El atajo también respeta categorias_hogar (se parte de la definición vigente; solo cambia ese filtro)
do $do$
declare d text; n int;
  viejo constant text := 'p.propietario_id is null)'; ve constant text := 'coalesce((select f.categorias_hogar from public.preferencias f where f.user_id = u), true)';
begin
  d := pg_get_functiondef('public._atajo_catalogos_base(text)'::regprocedure);
  if d not like '%categorias_hogar%' then
    n := (length(d) - length(replace(d, '(p.propietario_id = u or ' || viejo, ''))) / length('(p.propietario_id = u or ' || viejo);
    if n <> 4 then raise exception 'Definición inesperada de _atajo_catalogos_base (%)', n; end if;
    execute replace(d, '(p.propietario_id = u or ' || viejo, '(p.propietario_id = u or (p.propietario_id is null and ' || ve || '))');
  end if;
  d := pg_get_functiondef('public.atajo_catalogos(text)'::regprocedure);
  if d not like '%categorias_hogar%' then
    n := (length(d) - length(replace(d, '(propietario_id = u or propietario_id is null)', ''))) / length('(propietario_id = u or propietario_id is null)');
    if n <> 2 then raise exception 'Definición inesperada de atajo_catalogos (%)', n; end if;
    execute replace(d, '(propietario_id = u or propietario_id is null)', '(propietario_id = u or (propietario_id is null and ' || ve || '))');
  end if;
end $do$;
