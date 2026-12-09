import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const lint = async (filePath: string, code: string): Promise<readonly string[]> => {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? '');
};

describe('層の依存規則(静的チェック)', () => {
  it('domain から server を読み込むとエラーになる', async () => {
    const rules = await lint(
      'src/domain/a.ts',
      "import { x } from '@/server/db';\nexport const y = x;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('domain から React / Next.js / DB を読み込むとエラーになる', async () => {
    for (const mod of ['react', 'next/headers', 'better-sqlite3']) {
      const rules = await lint('src/domain/a.ts', `import x from '${mod}';\nexport const y = x;\n`);
      expect(rules, mod).toContain('no-restricted-imports');
    }
  });

  it('ui から server を読み込むとエラーになる', async () => {
    const rules = await lint(
      'src/ui/a.tsx',
      "import { x } from '@/server/db';\nexport const y = x;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('入り口以外から decimal.js を読み込むとエラーになる', async () => {
    for (const file of [
      'src/domain/a.ts',
      'src/domain/numeric/other.ts',
      'src/ui/a.tsx',
      'src/server/a.ts',
      'src/app/a.ts',
      'scripts/a.ts',
      'tests/a.ts',
      'e2e/a.ts',
      'next.config.ts',
    ]) {
      const rules = await lint(file, "import D from 'decimal.js';\nexport const y = D;\n");
      expect(rules, file).toContain('no-restricted-imports');
    }
  });

  it('動的 import でも decimal.js の直接読み込みはエラーになる', async () => {
    for (const file of ['src/domain/a.ts', 'src/ui/a.tsx', 'src/server/a.ts', 'tests/a.ts']) {
      const rules = await lint(file, "export const y = import('decimal.js');\n");
      expect(rules, file).toContain('no-restricted-syntax');
    }
  });

  it('専用の入り口(domain/numeric/decimal.ts)は decimal.js を読み込める', async () => {
    const rules = await lint(
      'src/domain/numeric/decimal.ts',
      "import D from 'decimal.js';\nexport const y = D;\n",
    );
    expect(rules).toEqual([]);
  });

  it('any を使うとエラーになる', async () => {
    const rules = await lint('src/domain/a.ts', 'export const y: any = 1;\n');
    expect(rules).toContain('@typescript-eslint/no-explicit-any');
  });

  it('規則に沿ったコードはエラーにならない', async () => {
    const rules = await lint(
      'src/ui/a.tsx',
      "import { z } from '@/domain/z';\nexport const y = z;\n",
    );
    expect(rules).toEqual([]);
  });
});
