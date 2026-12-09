import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const SERVER_PATTERNS = ['@/server', '@/server/*', '**/server', '**/server/*'];
const UI_PATTERNS = ['@/ui', '@/ui/*', '**/ui', '**/ui/*'];
const APP_PATTERNS = ['@/app', '@/app/*'];
const FRAMEWORK_PATTERNS = ['next', 'next/*', 'react', 'react/*', 'react-dom', 'react-dom/*'];
const DB_PATTERNS = ['better-sqlite3', 'pino', 'pino/*'];
// 10進演算ライブラリは、専用の入り口(src/domain/numeric/decimal.ts)以外から直接読み込まない
const DECIMAL_LIB_PATTERNS = ['decimal.js', 'decimal.js/*'];

const DOMAIN_PATTERNS = [
  ...SERVER_PATTERNS,
  ...UI_PATTERNS,
  ...APP_PATTERNS,
  ...FRAMEWORK_PATTERNS,
  ...DB_PATTERNS,
];
const DOMAIN_MESSAGE = 'domain 層は server / ui / app / Next.js / React / DB を読み込めません。';
const DECIMAL_MESSAGE = '10進演算は @/domain/numeric/decimal を経由してください。';

const restrict = (patterns, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }],
});

// no-restricted-imports は後勝ち(マージされない)ため、ファイル群ごとに禁止の全体を指定する
export default tseslint.config(
  {
    ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'test-results/**', 'next-env.d.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  // 10進演算ライブラリの直接読み込みを禁止する(既定。tests・e2e・設定ファイルも対象)
  {
    files: ['**/*.{ts,tsx,mts,mjs}'],
    rules: {
      ...restrict(DECIMAL_LIB_PATTERNS, DECIMAL_MESSAGE),
      // 動的 import は no-restricted-imports の対象外のため、別の規則で禁止する
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression[source.value=/^decimal\\.js/]',
          message: DECIMAL_MESSAGE,
        },
      ],
    },
  },
  // 純粋ロジック(domain)は、サーバー・画面・Next.js・React・DB・10進演算ライブラリを読み込めない
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: restrict([...DOMAIN_PATTERNS, ...DECIMAL_LIB_PATTERNS], DOMAIN_MESSAGE),
  },
  // 画面(ui)は、サーバーの層・DB・10進演算ライブラリを読み込めない
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: restrict(
      [...SERVER_PATTERNS, ...APP_PATTERNS, ...DB_PATTERNS, ...DECIMAL_LIB_PATTERNS],
      'ui 層は server / app / DB を読み込めません。',
    ),
  },
  // 専用の入り口だけは 10進演算ライブラリを直接読み込める(domain の他の制限は維持する)
  {
    files: ['src/domain/numeric/decimal.ts'],
    rules: restrict(DOMAIN_PATTERNS, DOMAIN_MESSAGE),
  },
);
