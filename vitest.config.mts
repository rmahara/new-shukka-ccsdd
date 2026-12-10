import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    coverage: {
      provider: 'v8',
      // 純粋ロジック(domain)とサーバーのコード(server)が対象。ui・app は E2E とコンポーネントテストで確認する
      include: ['src/domain/**', 'src/server/**'],
      // 除外は最小限: テストファイルと、ロジックを持たない純粋なシードデータ定義のみ
      exclude: ['**/*.test.{ts,tsx}', 'src/server/db/seed/data-*.ts'],
      reporter: ['text', 'text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      // 全体の平均で隠れないよう、ファイルごとにも下限を課す
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 80, perFile: true },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/domain/**/*.test.ts', 'src/server/**/*.test.ts', 'tests/**/*.test.ts'],
          // ESLint の初回起動や DB を伴うテストは、並列実行の負荷で 5 秒を超えることがある
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          environment: 'happy-dom',
          include: ['src/ui/**/*.test.{ts,tsx}', 'src/app/**/*.test.{ts,tsx}'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
    ],
  },
});
