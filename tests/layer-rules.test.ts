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
