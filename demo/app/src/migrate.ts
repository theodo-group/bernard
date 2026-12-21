import { readdir, readFile } from 'node:fs/promises'
import type { Db } from './db.ts'

const MIGRATIONS = new URL('../db/migrations/', import.meta.url)

/** Applies the `db/migrations/*.sql` files not applied yet, in name order. */
export async function migrate(db: Db): Promise<void> {
  await db.query('create table if not exists schema_migrations (name text primary key)')
  const applied = await db.query<{ name: string }>('select name from schema_migrations')
  const done = new Set(applied.rows.map((row) => row.name))
  const files = (await readdir(MIGRATIONS)).filter((file) => file.endsWith('.sql')).sort()
  for (const file of files) {
    if (done.has(file)) {
      continue
    }
    await db.query(await readFile(new URL(file, MIGRATIONS), 'utf8'))
    await db.query('insert into schema_migrations (name) values ($1)', [file])
  }
}
