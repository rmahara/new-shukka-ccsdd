# Technology Stack

## Architecture

Next.js(App Router)によるフルスタック構成。UI・サーバー処理・帳票生成を1つのTypeScriptコードベースで持つ。
業務ロジック(採番、単位量計算、配合反映、入力検証)は、UI・DBに依存しない**純粋関数**として分離する(現行の `TanniryoCalc` / `HaigoHanei` と同じ方針)。

## Core Technologies

- **Language**: TypeScript(strict)
- **Framework**: Next.js(App Router、Server Actions / Route Handlers)
- **Runtime**: Node.js(LTS)
- **Database**: SQLite(現行継続)
- **Report output**: サーバー側で PDF 生成(日本語フォント埋め込み)

## Key Libraries(方針。具体名は design で確定)

- **10進演算ライブラリ**(decimal.js 等): 計算は必ずこれを使う
- **SQLite ドライバ / クエリ層**(同期ドライバ + 軽量クエリビルダ/ORM): トランザクション内採番が書きやすいもの
- **PDF 生成ライブラリ**: pdfkit を第一候補(座標描画・フォント埋め込み・保守継続)。pdf-lib 本家は更新停止のため避ける
- **帳票フォント**: BIZ UDGothic(Regular と Bold、OFL)を `assets/fonts/` に同梱する。等幅ではないが、全角を半角の 2 倍幅で描くので、現行の MS Gothic 系の桁の感覚に合う。.ttc は pdfkit で扱いにくいので使わない。`process.cwd()` 基準で読むため、`next start` はリポジトリのルートで起動する
- **スキーマ検証ライブラリ**(zod 等): 入力検証をサーバー・クライアントで共有

## Development Standards

### Numeric Correctness(最重要)
- 業務数値(量・単位量・比率・差)に JavaScript の `number` を使わない。10進型で計算し、永続化・受け渡しは文字列
- 丸めは四捨五入(0から遠ざかる方向、現行の `AwayFromZero`)。**どの行で丸めるかは現行の指定どおり**。途中値は丸めない
- 差(%)の合否判定は丸めた後の値で行う
- 小数桁はビン(`KEIRYO_KETA`)ごとに異なる。〔A〕〔B〕・設定値単位量は +1 桁

### Type Safety
- `strict: true`、`any` 禁止。キー(出荷日・出荷No・枝番・累計台数)は専用の型で扱う

### Code Quality
- ESLint + Prettier。ファイルは 800 行以下、関数は 50 行以下を目安にする
- 状態は不変に扱う(新しいオブジェクトを返す)

### Testing
- **Vitest** による単体テスト。計算ロジックは**特性化テスト**(レガシーのサンプルデータでの結果と一致)を必須とする
- カバレッジ 80% 以上。主要フローは E2E(Playwright)で確認
- テストはテスト対象ごとに隔離し、DB を使うテストは一時DBを使う

### 入力検証・エラー処理
- 検証は境界(Server Action / Route Handler)で必ず行い、現行の桁・形式ルール(`docs/legacy-analysis/02-business-rules.md`)に合わせる
- エラーは握りつぶさず、利用者向けメッセージとサーバーログ(詳細)を分ける

## Development Environment

### Required Tools
- Node.js(LTS)、npm
- Git、GitHub CLI(`gh`)

### Common Commands
```bash
# Dev:   npm run dev
# Build: npm run build
# Test:  npm test
# Lint:  npm run lint
```
(Next.js プロジェクトの作成後に確定。実際の package.json に合わせて更新する)

## Key Technical Decisions

| 決定 | 理由 |
|---|---|
| Next.js フルスタック(TypeScript) | 1言語で UI・サーバー・帳票を完結させるため |
| 10進演算ライブラリを必須とする | 現行は C# `decimal`。2進浮動小数では丸め結果が変わるため |
| SQLite を継続 | ユーザー決定。小数の保存形式(TEXT か整数スケールか)と同時書き込みの扱いは design で決める |
| SQLite ファイルはサーバーのローカルディスクに置く | WAL はネットワーク共有上で動かず破損の危険があるため。端末はブラウザ経由のみ。WAL と `busy_timeout` を設定し、複数サーバーでの共有はしない |
| ネイティブモジュールはサーバー側で `npm ci` | better-sqlite3 の .node は OS・Node ごとに別物のため |
| Next.js は最新のパッチ版を使う | 2025年末に重大な脆弱性(CVE-2025-55182 ほか)があったため。内部サーバーでも例外にしない |
| サーバー側 PDF 生成 | 端末・ブラウザによらず同一レイアウトにするため。現行の「Microsoft Print to PDF」依存は使えない |
| 帳票フォントは BIZ UDGothic を埋め込む | 現行の MS Gothic は再配布できないため。OFL で再配布でき、全角:半角が 2:1 になり、単体の TTF で pdfkit に渡せる |
| pdfkit は `serverExternalPackages` に入れる | Server Component(プレビュー画面)が pdfkit を読み込むと、ICC プロファイルのパス解決でビルドが失敗するため(Route Handler だけなら通る)。pdfkit・fontkit のテストでの確認は `pdfjs-dist`(legacy ビルド、worker なし)で行う |
| 採番は DB のトランザクションと UNIQUE 制約で守る | 現行はアプリ側の `MAX+1` のみで、同時利用で衝突しうるため |

---
_Document standards and patterns, not every dependency_
_updated_at: 2026-12-17_
