import { join } from 'node:path';
import { describeConfigError, loadConfig } from '@/server/config/env';
import { openDatabase } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedSampleData } from '@/server/db/seed';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'migrations');

function main(): void {
  const loaded = loadConfig(process.env);
  if (!loaded.ok) throw new Error(describeConfigError(loaded.error));

  const db = openDatabase(loaded.value.databasePath);
  try {
    applyMigrations(db, MIGRATIONS_DIR);
    const result = seedSampleData(db);
    if (result.status === 'skipped') {
      console.log(`データがあるため投入しません: ${result.nonEmptyTables.join(', ')}`);
      return;
    }
    console.log('サンプルデータを投入しました。');
    for (const [table, count] of Object.entries(result.counts)) {
      console.log(`  ${table}: ${count} 件`);
    }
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
