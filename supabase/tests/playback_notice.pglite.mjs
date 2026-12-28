// Migration 347: the notice to whoever an admin names for playback, in the
// words the app uses, in six languages; the rest of 259's function unchanged.
//
//   cd <dir with @electric-sql/pglite> && node playback_notice.pglite.mjs <repo> [347-file]
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const REPO = process.argv[2];
const MIG = process.argv[3] ?? `${REPO}/supabase/migrations/347_playback_notice.sql`;
const db = new PGlite();
process.on('unhandledRejection', (e) => { console.log('ERROR', e.message); process.exit(2); });
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const def = async () => (await db.query(`SELECT pg_get_functiondef('public.bw_trg_stage_manager_notify()'::regprocedure) d`)).rows[0].d;

await db.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
const s259 = readFileSync(`${REPO}/supabase/migrations/259_band_today_former_members.sql`, 'utf8');
const from = s259.indexOf('CREATE OR REPLACE FUNCTION public.bw_trg_stage_manager_notify()');
await db.exec(s259.slice(from, s259.indexOf('$$;', from) + 3));
const was = await def();

const mig = readFileSync(MIG, 'utf8');
try { await db.exec(mig); } catch (e) { console.log('migration failed:', e.message); process.exit(2); }
const now = await def();
for (const [lang, words] of Object.entries({ it: "'La regia è tua: '", es: "'Llevas la cabina: '", fr: "'Tu as la régie : '", de: "'Du hast die Regie: '", pt: "'A cabine é sua: '" })) {
  ok(now.includes(`WHEN '${lang}' THEN ${words} || v_title`), `${lang}: ${words}`);
}
ok(now.includes("ELSE 'You run playback: ' || v_title END"), 'en: You run playback');
ok(!/stage manager/i.test(now.replace(/kind', 'stage_manager'/g, '')), 'no "stage manager" left in what is read');
const lines = (d) => d.split('\n');
ok(lines(now).filter((l, i) => l !== lines(was)[i]).length === 6 && lines(now).length === lines(was).length, 'six lines changed, no other');
await db.exec(mig);
ok((await def()) === now, 'run twice: the same');
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
