// E2E の起動前に、前回の一時保存先を削除する(Playwright の webServer.command から呼ばれる)
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

const E2E_DATA_DIR = resolve('test-results', 'e2e-data');
const REMOVE_RETRIES = 5;
const RETRY_DELAY_MS = 200;

rmSync(E2E_DATA_DIR, {
  recursive: true,
  force: true,
  maxRetries: REMOVE_RETRIES,
  retryDelay: RETRY_DELAY_MS,
});
