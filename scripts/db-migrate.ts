import { join } from 'node:path';
import { describeConfigError, loadConfig } from '@/server/config/env';
import { openDatabase } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'migrations');

function main(): void {
  const loaded = loadConfig(process.env);
  if (!loaded.ok) throw new Error(describeConfigError(loaded.error));

  const db = openDatabase(loaded.value.databasePath);
  try {
    const result = applyMigrations(db, MIGRATIONS_DIR);
    console.log(`適用したマイグレーション: ${result.applied.length} 件`);
    for (const name of result.applied) console.log(`  ${name}`);
    console.log(`最新バージョン: ${result.version ?? '(なし)'}`);
  } finally {
    db.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
