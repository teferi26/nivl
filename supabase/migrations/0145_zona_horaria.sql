-- NIVL · 0145 · La zona horaria del dispositivo, validada en el servidor.
-- Huella: coalesce(obj_description(to_regprocedure('public.set_timezone(text)'), 'pg_proc') like '%nivl:zona-horaria-0145%', false)
-- Prueba: scripts/test-zona-horaria.mjs (PGlite, todas las migraciones reales).
--
-- profiles.timezone nacía en 'Europe/Madrid' (0008) y nada la escribía, pero su
-- dueño podía ponerle cualquier texto por UPDATE directo (0009). Ahora solo la
-- mueve set_timezone.
--
-- Por qué cambiarla no paga dos veces ni duplica o salta un día:
--   · Misiones: completions es única por (usuario, misión, fecha) y la fecha la
--     acota _max_local_today() (0035), que no mira la zona del perfil.
--   · Módulos: xp_daily_ledger (0041) guarda el tope por FECHA. Volver a un día
--     ya cobrado (viaje al oeste) encuentra el tope gastado; adelantarlo (este)
--     gasta el del día siguiente. Nunca hay más topes que fechas.
--   · Cierre: last_day_processed solo avanza (0035) y no depende de la zona.
--     Aquí no se toca ni él, ni la racha, ni el XP.
--   · Marcadores: daily_scorecards va por fecha y se queda con el máximo (0048).
--   · Invitaciones (0045): SÍ se inflaban. Contaban la unión de los días del
--     libro (zona de entonces) y los de completions (zona de ahora): tras un
--     cambio, un mismo día activo salía dos veces. Abajo se corrige.
--   · Mensajes de la prueba de IA (0069): el contador empieza en la medianoche
--     local, así que saltar de zona en zona lo reiniciaba. De ahí el freno de
--     un cambio cada 20 horas; el primero, el del registro, no espera.
--
-- Transición: quien ya usaba la app fuera de España puede encontrar gastado, un
-- solo día, el tope de un módulo que el libro apuntó con la fecha de Madrid.
--
-- Compatibilidad: ningún cliente publicado escribe timezone. Aditiva y
-- re-ejecutable. Marcha atrás: grant update (timezone) y drop function.
begin;

alter table public.profiles add column if not exists timezone_changed_at timestamptz;
comment on column public.profiles.timezone_changed_at is
  'Último cambio de timezone por set_timezone (freno de 20 h). null = aún la de nacimiento.';

revoke update (timezone) on public.profiles from authenticated, anon;

create or replace function public.set_timezone(p_tz text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_tz text := case when p_tz in ('Etc/UTC', 'GMT', 'Etc/GMT') then 'UTC' else p_tz end;
  v_old text;
  v_changed timestamptz;
begin
  if v_uid is null then raise exception 'No autenticado' using errcode = '42501'; end if;

  -- El mismo cerrojo que award_xp y el cierre: la zona no cambia a mitad de un cobro.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 630030));
  select timezone, timezone_changed_at into v_old, v_changed
    from public.profiles where id = v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'sin_perfil'); end if;
  if v_tz = v_old then
    return jsonb_build_object('ok', true, 'reason', 'igual', 'timezone', v_old);
  end if;

  -- Solo nombres IANA de lugares (y UTC). `at time zone` también traga desfases
  -- POSIX inventados ('XXX+99'), y Etc/GMT±n solo sirve para saltar de día.
  if v_tz is null or char_length(v_tz) > 64
     or v_tz ~* '^(etc|posix|right|systemv)/' or v_tz in ('Factory', 'localtime', 'posixrules')
     or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_tz) then
    return jsonb_build_object('ok', false, 'reason', 'zona_invalida', 'timezone', v_old);
  end if;

  if v_changed > now() - interval '20 hours' then
    return jsonb_build_object('ok', false, 'reason', 'espera', 'timezone', v_old);
  end if;

  update public.profiles set timezone = v_tz, timezone_changed_at = now() where id = v_uid;
  return jsonb_build_object('ok', true, 'reason', null, 'timezone', v_tz);
end $$;
revoke all on function public.set_timezone(text) from public, anon;
grant execute on function public.set_timezone(text) to authenticated;
comment on function public.set_timezone(text) is
  'nivl:zona-horaria-0145 · Única vía para que el dueño cambie profiles.timezone: nombre IANA real y un cambio cada 20 h.';

-- ── Invitaciones: los dos libros, contados con el mismo reloj ───────────
-- El libro guarda ahora el instante del primer cobro. Sin default al añadir la
-- columna: las filas viejas quedan en null y siguen contando por su `day`.
alter table public.xp_daily_ledger add column if not exists first_at timestamptz;
alter table public.xp_daily_ledger alter column first_at set default now();

create or replace function public.invite_progress_days(p_user uuid, p_from timestamptz, p_to timestamptz)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
begin
  select public.safe_tz(p.timezone) into v_tz from public.profiles p where p.id = p_user;
  v_tz := coalesce(v_tz, 'Europe/Madrid');
  return (
    select count(distinct d.dia)::integer from (
      select (c.completed_at at time zone v_tz)::date as dia
        from public.completions c
        where c.user_id = p_user and c.completed_at >= p_from and c.completed_at < p_to
      union
      select (l.first_at at time zone v_tz)::date
        from public.xp_daily_ledger l
        where l.user_id = p_user and l.xp > 0 and l.first_at >= p_from and l.first_at < p_to
      union
      select l.day
        from public.xp_daily_ledger l
        where l.user_id = p_user and l.xp > 0 and l.first_at is null
          and l.day between (p_from at time zone v_tz)::date and (p_to at time zone v_tz)::date
    ) d
  );
end;
$$;
revoke all on function public.invite_progress_days(uuid, timestamptz, timestamptz) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
