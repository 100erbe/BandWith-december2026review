// Migration 349: who may say how a musician plugs in, whose channels go with
// it, and "Ask".
//
//   cd <dir with @electric-sql/pglite> && node plug_ins.pglite.mjs <repo> [349-file]
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const REPO = process.argv[2];
const MIG = readFileSync(process.argv[3] ?? `${REPO}/supabase/migrations/349_plug_ins.sql`, 'utf8');
const db = new PGlite();
process.on('unhandledRejection', (e) => { console.log('ERROR', e.message); process.exit(2); });
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [BAND, LEO, SAM, MARTA, STRANGER] = [id(100), id(1), id(2), id(3), id(9)];

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
CREATE TABLE public.bands (id uuid PRIMARY KEY, name text);
CREATE TABLE public.band_members (band_id uuid, user_id uuid, role text, is_active boolean DEFAULT true);
CREATE TABLE public.events (id uuid PRIMARY KEY, band_id uuid, event_type text);
CREATE TABLE public.event_stage (event_id uuid PRIMARY KEY, band_id uuid, plots jsonb, inputs jsonb, input_details jsonb, plot_extras jsonb, mixer text, band_brings jsonb, venue_provides jsonb);
CREATE TABLE public.notifications (user_id uuid, band_id uuid, type text, title text, body text, data jsonb, read boolean, reference_id uuid, reference_type text);
CREATE FUNCTION public.bw_is_band_admin(p_band_id uuid, p_user_id uuid DEFAULT auth.uid()) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT EXISTS (SELECT 1 FROM public.band_members WHERE band_id = p_band_id AND user_id = p_user_id AND role = 'admin' AND is_active); $f$;
CREATE FUNCTION public.bw_is_band_member(p_band_id uuid, p_user_id uuid DEFAULT auth.uid()) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT EXISTS (SELECT 1 FROM public.band_members WHERE band_id = p_band_id AND user_id = p_user_id AND is_active); $f$;
CREATE FUNCTION public.bw_series_lang(p_user uuid) RETURNS text LANGUAGE sql AS $f$ SELECT CASE WHEN p_user = '${SAM}' THEN 'it' ELSE 'en' END $f$;
INSERT INTO auth.users VALUES ('${LEO}'), ('${SAM}'), ('${MARTA}'), ('${STRANGER}');
INSERT INTO bands VALUES ('${BAND}', 'Velvet Static');
INSERT INTO band_members VALUES ('${BAND}', '${LEO}', 'admin'), ('${BAND}', '${SAM}', 'member'), ('${BAND}', '${MARTA}', 'member');
`);
await db.exec(readFileSync(`${REPO}/supabase/migrations/208_band_stage.sql`, 'utf8'));
await db.exec(MIG);
await db.exec(MIG); // twice: safe to run again

const as = async (who, sql, p) => {
  await db.exec(`BEGIN; SET LOCAL ROLE ${who ? 'authenticated' : 'anon'}; SELECT set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who, role: 'authenticated' }) : ''}', true);`);
  try { const r = await db.query(sql, p); await db.exec('COMMIT'); return r.rows; } catch (e) { await db.exec('ROLLBACK'); return e.code ?? e.message; }
};
const set = async (who, whose, key, picks, seen = null, inputs = null, details = null) => {
  const r = await as(who, 'SELECT bw_set_plug_in($1,$2,$3,$4,$5::text::timestamptz,$6,$7) r', [BAND, whose, key, picks, seen, inputs && JSON.stringify(inputs), details && JSON.stringify(details)]);
  return Array.isArray(r) ? r[0].r : r;
};
const ask = async (who, whose) => { const r = await as(who, 'SELECT bw_ask_plug_in($1,$2) r', [BAND, whose]); return Array.isArray(r) ? r[0].r : r; };
const plug = async (whose, key) => (await db.query('SELECT picks, set_by FROM band_plug_ins WHERE user_id=$1 AND instrument=$2', [whose, key])).rows[0];
const stage = async () => (await db.query('SELECT inputs, input_details, updated_at::text seen FROM band_stage')).rows[0];
const mine = (who, src) => ({ id: `m.${who.slice(-8)}.guitar.${src}`, source: src, mic: 'DI', kind: 'di', who: 'x' });

ok((await set(LEO, SAM, 'guitar', ['amp'])) === 'ok' && (await plug(SAM, 'guitar')).set_by === 'admin', 'an admin answers for who hasn’t');
ok((await set(SAM, SAM, 'guitar', ['stereo'])) === 'ok' && (await plug(SAM, 'guitar')).set_by === 'self', 'they change it themselves');
ok((await set(LEO, SAM, 'guitar', ['amp'])) === 'theirs' && (await plug(SAM, 'guitar')).picks[0] === 'stereo', 'then the admin can’t');
ok((await set(SAM, MARTA, 'drums', ['one'])) === '42501', 'a member can’t answer for someone else');
ok((await set(STRANGER, STRANGER, 'drums', ['one'])) === '42501' && (await set(LEO, STRANGER, 'drums', ['one'])) === '42501', 'nobody outside the band');
ok((await set(null, SAM, 'guitar', ['amp'])) === '42501', 'nobody signed out');
ok((await set(SAM, SAM, 'guitar', [])) === '23514', 'an answer has something in it');
ok((await as(MARTA, 'SELECT 1 FROM band_plug_ins')).length === 1 && (await as(STRANGER, 'SELECT 1 FROM band_plug_ins')).length === 0, 'the band reads it, others don’t');
ok((await as(SAM, `UPDATE band_plug_ins SET set_by='self'`)) === '42501', 'nobody writes the table');

const [kick, amp, left, right] = [{ id: 'hand1', source: 'Kick', mic: 'Beta 52', kind: 'mic', who: 'Marta' }, mine(SAM, 'amp'), mine(SAM, 'l'), mine(SAM, 'r')];
ok((await set(SAM, SAM, 'guitar', ['mono'], null, [left])) === 'stale', 'no band rider: only the answer can be saved');
await as(LEO, `INSERT INTO band_stage (band_id, inputs, input_details) VALUES ($1, $2, $3)`, [BAND, JSON.stringify([kick, amp]), JSON.stringify({ hand1: { notes: 'port' }, [amp.id]: { stand: 'short' } })]);
let s = await stage();
ok((await set(SAM, SAM, 'guitar', ['stereo'], s.seen, [kick, left, right], { hand1: { notes: 'port' } })) === 'ok', 'a member’s answer brings their channels');
let n = await stage();
ok(n.inputs.length === 3 && n.input_details[amp.id] === undefined && n.seen !== s.seen, 'the list has them');
ok((await set(SAM, SAM, 'guitar', ['amp'], s.seen, [kick, amp], {})) === 'stale' && (await plug(SAM, 'guitar')).picks[0] === 'stereo', 'over an older list: nothing is written');
ok((await set(SAM, SAM, 'guitar', ['amp'], n.seen, [{ ...kick, mic: 'D6' }, amp], { hand1: { notes: 'port' } })) === '42501', 'not somebody else’s channel');
ok((await set(SAM, SAM, 'guitar', ['amp'], n.seen, [amp], { hand1: { notes: 'port' } })) === '42501', 'nor take one away');
ok((await set(SAM, SAM, 'guitar', ['amp'], n.seen, [kick, amp], {})) === '42501', 'nor its notes');
ok((await set(SAM, SAM, 'guitar', ['amp'], n.seen, [kick, ...Array.from({ length: 17 }, (_, i) => mine(SAM, `x${i}`))], { hand1: { notes: 'port' } })) === '42501', 'nor fill the list');
ok((await set(LEO, MARTA, 'drums', ['one'], n.seen, [{ ...kick, mic: 'D6' }, amp], {})) === 'ok', 'an admin writes the whole list');
ok((await as(SAM, `UPDATE band_stage SET inputs='[]'`)).length === 0 && (await stage()).inputs.length === 2, 'band_stage is still the admins’');

ok((await ask(SAM, MARTA)) === '42501' && (await ask(LEO, STRANGER)) === '42501' && (await ask(LEO, LEO)) === '42501', 'only an admin asks, and a member');
ok((await ask(LEO, SAM)) === 'ok' && (await ask(LEO, SAM)) === 'recent', 'once a day');
const told = (await db.query('SELECT * FROM notifications')).rows;
ok(told.length === 1 && told[0].user_id === SAM && told[0].title === 'Come ti colleghi?' && told[0].body.startsWith('Velvet Static · ') && told[0].data.kind === 'plug_in', 'one notice, in their language');
await db.exec(`UPDATE band_plug_asks SET asked_at = now() - interval '1 day'`);
ok((await ask(LEO, SAM)) === 'ok', 'again the day after');

await db.exec(MIG.split('-- @undo')[1].split('-- @end')[0].replace(/^-- ?/gm, ''));
ok((await db.query(`SELECT to_regclass('public.band_plug_ins') t`)).rows[0].t === null, 'the undo takes it off');
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
