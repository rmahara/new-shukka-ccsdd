import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const SERVER_PATTERNS = ['@/server', '@/server/*', '**/server', '**/server/*'];
const UI_PATTERNS = ['@/ui', '@/ui/*', '**/ui', '**/ui/*'];
const APP_PATTERNS = ['@/app', '@/app/*'];

const restrict = (patterns, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }],
});

export default tseslint.config(
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'coverage/**',
      'next-env.d.ts',
      'tests/lint-fixtures/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  // 純粋ロジック(domain)は、サーバー・画面・Next.js・React・DB を読み込めない
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: restrict(
      [
        ...SERVER_PATTERNS,
        ...UI_PATTERNS,
        ...APP_PATTERNS,
        'next',
        'next/*',
        'react',
        'react/*',
        'react-dom',
        'react-dom/*',
        'better-sqlite3',
        'pino',
        'pino/*',
      ],
      'domain 層は server / ui / app / Next.js / React / DB を読み込めません。',
    ),
  },
  // 画面(ui)は、サーバーの層と DB を読み込めない
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: restrict(
      [...SERVER_PATTERNS, ...APP_PATTERNS, 'better-sqlite3', 'pino', 'pino/*'],
      'ui 層は server / app / DB を読み込めません。',
    ),
  },
);
