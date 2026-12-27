// Prueba SQL aislada y en memoria de 0145 (zona horaria). Nunca se conecta a Supabase.
// Uso: node scripts/test-zona-horaria.mjs /ruta/a/@electric-sql/pglite/dist/index.js
// Aplica TODAS las migraciones reales salvo la 0010 (cron), y la 0145 dos veces.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.argv[2]) throw new Error('Indica la ruta de un módulo PGlite existente; este test no instala nada.');
const moduleUrl = pathToFileURL(resolve(process.argv[2]));
const { PGlite } = await import(moduleUrl.href);
const { pgcrypto } = await import(new URL('./contrib/pgcrypto.js', moduleUrl).href);
const db = new PGlite({ extensions: { pgcrypto } });
const root = new URL('../', import.meta.url);

// El mismo entorno de Supabase simulado que test-modos-f1.mjs.
const arnes = await readFile(new URL('scripts/test-modos-f1.mjs', root), 'utf8');
const stubs = arnes.match(/const STUBS = `([\s\S]*?)`;/)?.[1];
assert.ok(stubs, 'STUBS de test-modos-f1.mjs');
await db.exec(stubs);
const dir = new URL('supabase/migrations/', root);
const nombres = (await readdir(dir)).filter((n) => /^\d{4}.*\.sql$/.test(n) && !n.startsWith('0010')).sort();
for (const n of [...nombres, '0145_zona_horaria.sql']) {
  try { await db.exec(await readFile(new URL(n, dir), 'utf8')); } catch (e) { throw new Error(`Migración ${n}: ${e.message}`); }
}

let checks = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] ?? {})[0];
const admin = async () => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub','',false), set_config('request.jwt.claim.role','service_role',false)");
};
const as = async (uid) => {
  await admin();
  await db.query("select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.role','authenticated',false)", [uid]);
  await db.exec('set role authenticated');
};
const U = '11111111-1111-4111-8111-111111111111';
const zona = (tz) => one('select set_timezone($1)', [tz]);
const perfil = () => one('select to_jsonb(p) from profiles p where id=$1', [U]);
const pasar = async (horas) => {
  await admin();
  await db.query("update profiles set timezone_changed_at = timezone_changed_at - make_interval(hours => $2) where id=$1", [U, horas]);
  await as(U);
};

try {
  await admin();
  await db.query("insert into auth.users(id,email) values($1,'z@example.invalid')", [U]);
  await db.query("update profiles set last_day_processed = current_date - 1, streak_days = 12 where id=$1", [U]);
  const codigo = 'nivl:zona-horaria-0145';
  eq(await one("select obj_description(to_regprocedure('public.set_timezone(text)'), 'pg_proc') like $1", [`%${codigo}%`]), true, 'huella');
  eq(await one("select has_function_privilege('anon','public.set_timezone(text)','execute')"), false, 'anon no la ejecuta');

  await as(U);
  await assert.rejects(db.query("update profiles set timezone='Asia/Tokyo' where id=$1", [U]), /permission denied/); checks++;
  await assert.rejects(db.query('update profiles set timezone_changed_at=null where id=$1', [U]), /permission denied/); checks++;
  await db.query("update profiles set wake_time='06:30' where id=$1", [U]); checks++; // el resto sigue editable

  for (const mala of ['Marte/Olimpo', 'XXX+99', '<+99>-99', 'Etc/GMT-14', 'Etc/GMT+12', 'posix/Asia/Tokyo', '', ' ', '+02:00', 'x'.repeat(200), null]) {
    eq((await zona(mala)).reason, 'zona_invalida', `se rechaza ${String(mala).slice(0, 20)}`);
  }
  eq((await perfil()).timezone, 'Europe/Madrid');
  eq((await zona('Europe/Madrid')).reason, 'igual', 'la misma no gasta el cambio');

  const antes = await perfil();
  eq(await zona('Asia/Tokyo'), { ok: true, reason: null, timezone: 'Asia/Tokyo' }, 'el primer cambio no espera');
  const tras = await perfil();
  for (const k of ['last_day_processed', 'streak_days', 'xp_total', 'protection_stones']) eq(tras[k], antes[k], `${k} no se mueve`);

  // XP: el mismo día no paga dos veces, se vaya a donde se vaya.
  // dungeon_task (tope 500/día): mismo libro que nutrición, sin exigir consentimiento de salud.
  const cobrar = async () => {
    const a = (await perfil()).xp_total;
    await db.query("select award_xp(500,'INT','dungeon_task','{}'::jsonb)");
    return (await perfil()).xp_total - a;
  };
  eq(await cobrar(), 500, 'primer cobro en Tokio');
  eq((await zona('Pacific/Honolulu')).reason, 'espera', 'segundo cambio antes de 20 h');
  await pasar(21);
  eq((await zona('Pacific/Honolulu')).ok, true, 'pasadas 20 h, sí');
  await cobrar(); // 19 h menos: puede ser otra fecha, con su propio tope
  await pasar(21);
  eq((await zona('Asia/Tokyo')).ok, true);
  eq(await cobrar(), 0, 'de vuelta en Tokio, el día ya está cobrado');
  await admin();
  eq(await one("select bool_and(xp <= 500) from xp_daily_ledger where user_id=$1", [U]), true, 'nunca más del tope por fecha');

  // Misión: única por fecha, sea cual sea la zona.
  await as(U);
  const q = await one("insert into quests(user_id,title,stat,difficulty) values($1,'Ordenar la mesa','AGI','media') returning id", [U]);
  const hoy = await one('select current_date::text');
  eq((await one('select complete_quest($1,$2::date,50)', [q, hoy])).awarded, true);
  await pasar(21);
  eq((await zona('America/Lima')).ok, true);
  eq((await one('select complete_quest($1,$2::date,50)', [q, hoy])).awarded, false, 'misma fecha en otra zona');

  // Invitaciones: tres días activos en Tokio siguen siendo tres vistos desde Lima.
  await admin();
  await db.query('delete from xp_daily_ledger where user_id=$1', [U]);
  await db.query('delete from completions where user_id=$1', [U]);
  for (const d of [2, 4, 6]) {
    // 00:30 UTC: día D en Tokio y D-1 en Lima.
    await db.query(`insert into completions(user_id,quest_id,date,completed_at,xp_awarded)
      select $1,$2,x.t::date,x.t,10 from (select (date_trunc('day', now() at time zone 'UTC') - make_interval(days=>$3) + interval '30 minutes') at time zone 'UTC' t) x`, [U, q, d]);
    await db.query(`insert into xp_daily_ledger(user_id,day,event,xp,first_at)
      select $1,(x.t at time zone 'Asia/Tokyo')::date,'gym_session',50,x.t
      from (select (date_trunc('day', now() at time zone 'UTC') - make_interval(days=>$2) + interval '30 minutes') at time zone 'UTC' t) x`, [U, d]);
  }
  eq(await one("select invite_progress_days($1, now()-interval '10 days', now())", [U]), 3, 'días de progreso sin inflar');
  await db.query('update xp_daily_ledger set first_at=null where user_id=$1', [U]);
  await db.query('delete from completions where user_id=$1', [U]);
  eq(await one("select invite_progress_days($1, now()-interval '10 days', now())", [U]), 3, 'las filas antiguas cuentan por su día');

  console.log(`OK: ${checks} comprobaciones de la 0145.`);
} finally {
  await db.close();
}
