/**
 * Saari branches, branch admins, trainers, students aur unka poora data mitata hai.
 * Bachta hai: institute + settings, roles/permissions, Super Admin/Developer users,
 * sab-branch wale courses (+ modules, thumbnail, institute logo), audit log, platform settings.
 *
 * Default = DRY RUN: sab kuch ek transaction mein delete karke ginti dikhata hai, phir ROLLBACK.
 * Database mein kuch nahi badalta. Asli delete ke liye --apply (institute slug type karna hoga).
 *
 * Chalana (folder: apps\backend):
 *   npx tsx prisma/wipe-branches.ts            # dry run
 *   npx tsx prisma/wipe-branches.ts --apply    # asli delete (slug poochega)
 *   npx tsx prisma/wipe-branches.ts --apply --confirm=syntax-world
 * Doosre database par:
 *   $env:DOTENV_CONFIG_PATH=".env.local-db"; npx tsx prisma/wipe-branches.ts
 */
import dns from 'node:dns';
import { createInterface } from 'node:readline/promises';
import { config } from 'dotenv';
import pg from 'pg';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

// Kuch routers ka DNS Neon host ko "refuse" karta hai: tab public DNS se IP lo.
// Sirf IP lookup badalta hai; TLS certificate abhi bhi hostname se check hota hai.
const publicDns = new dns.Resolver();
publicDns.setServers(['8.8.8.8', '1.1.1.1']);
const systemLookup = dns.lookup;
(dns as { lookup: unknown }).lookup = (host: string, opts: unknown, cb?: unknown) => {
  const callback = (typeof opts === 'function' ? opts : cb) as (...a: unknown[]) => void;
  const options = (typeof opts === 'function' ? {} : (opts ?? {})) as dns.LookupOptions;
  systemLookup(host, options, (err, address, family) => {
    if (!err) return callback(null, address, family);
    publicDns.resolve4(host, (e2, ips) => {
      if (e2 || !ips?.length) return callback(err);
      if (options.all) return callback(null, ips.map((a) => ({ address: a, family: 4 })));
      callback(null, ips[0], 4);
    });
  });
};

const APPLY = process.argv.includes('--apply');

/** In tables ko poora nahi mitana (kuch mein sirf kuch rows jaati hain) */
const KEEP = new Set([
  '_prisma_migrations',
  'institutes',
  'institute_settings',
  'roles',
  'permissions',
  'role_permissions',
  'users',
  'user_roles',
  'courses',
  'course_modules',
  'files',
  'file_blobs',
  'audit_logs',
  'system_settings',
  'platform_admins',
  'scheduled_job_runs',
]);


const KEPT_USERS = `(SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id
  WHERE r.key IN ('super_admin', 'developer') AND ur.branch_id IS NULL)`;
const KEPT_FILES = `(SELECT thumbnail_file_id FROM courses WHERE branch_id IS NULL AND thumbnail_file_id IS NOT NULL
  UNION SELECT (branding->>'logoFileId')::uuid FROM institute_settings WHERE branding->>'logoFileId' IS NOT NULL)`;

async function counts(c: pg.PoolClient, tables: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const t of tables) {
    const r = await c.query(`SELECT count(*)::int AS n FROM "${t}"`);
    m.set(t, r.rows[0].n as number);
  }
  return m;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL nahi mila');
  const host = new URL(url).host;
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const c = await pool.connect();
  try {
    const tables = (
      await c.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
      )
    ).rows.map((r) => r.table_name as string);
    const inst = (await c.query('SELECT slug, name FROM institutes WHERE deleted_at IS NULL')).rows;
    const kept = (
      await c.query(`SELECT u.email, u.phone FROM users u WHERE u.id IN ${KEPT_USERS} AND u.deleted_at IS NULL`)
    ).rows;

    console.log(`\nDatabase: ${host}`);
    console.log(`Institute: ${inst.map((i) => `${i.name} (${i.slug})`).join(', ')}`);
    console.log(`Bachne wale users (Super Admin/Developer): ${kept.map((u) => u.email ?? u.phone).join(', ') || 'KOI NAHI'}`);
    if (kept.length === 0) throw new Error('Koi Super Admin/Developer nahi mila - ruk gaya (warna login ke liye koi nahi bachega)');

    const before = await counts(c, tables);
    // Append-only triggers (paisa/history) delete rokte hain: jin tables ko mitana hai unpar band karo
    const guarded = (
      await c.query(
        `SELECT DISTINCT c.relname AS t FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE NOT g.tgisinternal AND n.nspname = 'public' AND c.relname <> 'audit_logs'`,
      )
    ).rows.map((r) => r.t as string);

    await c.query('BEGIN');
    for (const t of guarded) await c.query(`ALTER TABLE "${t}" DISABLE TRIGGER USER`);

    // Rakhi jaane wali files ka uploader agar mit raha hai to Super Admin ko de do
    await c.query(
      `UPDATE files SET uploaded_by = (SELECT id FROM users WHERE id IN ${KEPT_USERS} ORDER BY created_at LIMIT 1)
       WHERE id IN ${KEPT_FILES} AND uploaded_by NOT IN ${KEPT_USERS}`,
    );

    const pending: string[] = [
      ...tables.filter((t) => !KEEP.has(t)).map((t) => `DELETE FROM "${t}"`),
      `DELETE FROM user_roles WHERE branch_id IS NOT NULL OR user_id NOT IN ${KEPT_USERS}`,
      `DELETE FROM course_modules WHERE batch_id IS NOT NULL OR course_id IN (SELECT id FROM courses WHERE branch_id IS NOT NULL)`,
      `DELETE FROM courses WHERE branch_id IS NOT NULL`,
      `DELETE FROM files WHERE id NOT IN ${KEPT_FILES}`,
      `DELETE FROM users WHERE id NOT IN ${KEPT_USERS}`,
    ];
    // Foreign keys ki wajah se order pata nahi: jo fail ho use baad mein dobara chalao
    let lastErr = new Map<string, string>();
    while (pending.length) {
      let progress = false;
      lastErr = new Map();
      for (const sql of [...pending]) {
        await c.query('SAVEPOINT s');
        try {
          await c.query(sql);
          await c.query('RELEASE SAVEPOINT s');
          pending.splice(pending.indexOf(sql), 1);
          progress = true;
        } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT s');
          const err = e as { code?: string; message: string };
          if (err.code !== '23503' && err.code !== '23001') throw e;
          lastErr.set(sql, err.message);
        }
      }
      if (!progress) {
        for (const [sql, msg] of lastErr) console.error(`  ATKA: ${sql.slice(0, 90)}\n        ${msg}`);
        throw new Error('Kuch rows foreign key ki wajah se nahi mit sakin - kuch nahi badla');
      }
    }
    await c.query('DELETE FROM branch_counters').catch(() => undefined);
    await c.query('DELETE FROM file_blobs WHERE key NOT IN (SELECT storage_key FROM files)');
    for (const t of guarded) await c.query(`ALTER TABLE "${t}" ENABLE TRIGGER USER`);

    const after = await counts(c, tables);
    console.log('\nTable                              pehle  ->  baad');
    for (const t of tables) {
      const b = before.get(t) ?? 0;
      const a = after.get(t) ?? 0;
      if (b !== a || KEEP.has(t)) console.log(`${t.padEnd(34)} ${String(b).padStart(6)}  -> ${String(a).padStart(5)}`);
    }

    if (!APPLY) {
      await c.query('ROLLBACK');
      console.log('\nDRY RUN: kuch nahi badla. Asli delete ke liye: npx tsx prisma/wipe-branches.ts --apply\n');
      return;
    }
    // --confirm=<slug> (bina keyboard wale terminal ke liye) ya slug type karo
    let typed = process.argv.find((a) => a.startsWith('--confirm='))?.slice('--confirm='.length) ?? '';
    if (!typed) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      typed = await rl.question(`\nPAKKA? Yeh wapas nahi hoga. Confirm ke liye institute slug likhein (${inst[0]?.slug}): `);
      rl.close();
    }
    typed = typed.trim();
    if (!inst.some((i) => i.slug === typed)) {
      await c.query('ROLLBACK');
      console.log('Slug match nahi hua - ROLLBACK, kuch nahi badla.');
      return;
    }
    await c.query('COMMIT');
    console.log('Ho gaya: saari branches, admins, trainers, students aur unka data mit gaya.');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
