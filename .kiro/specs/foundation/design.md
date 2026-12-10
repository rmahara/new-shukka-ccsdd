# Design Document: foundation

## Overview
**Purpose**: Foundation は、生コン出荷管理システムの後続 spec(master-data、shukka-flow、tanniryo-calc、report-pdf)が共有する土台を提供する。プロジェクト雛形、データの保存とマイグレーション、10進演算と丸め、入力検証、設定の読み書き、共通の画面部品、同時利用時の整合性、エラーの扱いを1つにまとめる。
**Users**: 後続 spec の開発者(部品を利用する)、運用担当者(起動・サンプル投入・ログ確認)、最終利用者(共通操作と入力エラーの表示を通して間接的に利用する)。
**Impact**: コードのない状態から、Next.js(App Router)のプロジェクトを新規に作る。業務画面は作らない。

### Goals
- 手順どおりに起動・テスト・静的チェックができ、起動時にデータ保存先を自動で整える(1.1〜1.5)
- 現行の全データを保存でき、DB 制約が重複・参照・日付時刻の形式を守る(2.1〜2.9)
- 現行と同じ結果になる数値演算・丸め・表示、入力検証、設定の読み書きを純粋関数として提供する(4〜6)
- 一覧+入力欄の共通操作とコード欄の連動を部品として提供する(7)
- 同時利用と予期しないエラーに対して、データを壊さず利用者に分かりやすく示す(8、9)

### Non-Goals
- 契約・配合・ビンの業務画面、出荷系の画面と採番、単位量計算、PDF(後続 spec)
- 認証・権限・監査ログ、会社名・工場名の編集画面、旧 `shukka.db` からの移行
- 複数サーバーでの DB 共有、ネットワーク共有上の DB

## Boundary Commitments

### This Spec Owns
- プロジェクト雛形(Next.js・TypeScript・lint・テスト基盤)と、起動時の初期化(設定検証・DB 接続・マイグレーション適用)
- **全テーブルのスキーマ定義**(初回マイグレーション)と、マイグレーションの仕組み。後続 spec が列やテーブルを足す場合は、新しいマイグレーションファイルを追加する形で行う
- 数値層(`Decimal`、丸め、書式)、検証層(フィールド部品・メッセージ辞書)、設定(M_SETTEI)の読み書き
- トランザクション境界(`runInTransaction`)、DB エラーの分類(`AppError`)、サーバーアクションの共通ラッパー、ログ
- 共通UI部品(編集状態、確認ダイアログ、コード欄とコンボ、エラー表示)
- サンプルデータ(架空)の定義と投入コマンド

### Out of Boundary
- 業務ルール(配合の反映、削除ガード、採番の規則、計算式、帳票レイアウト)。採番の**実装**は shukka-flow が持ち、Foundation は「トランザクション内で衝突なく採番できる土台」までを提供する
- 材料区分の名称・ビン数上限などの業務コード表(master-data)
- 業務画面、画面遷移のメニュー内容(トップページは空のメニュー枠のみ)
- 認証・権限

### Allowed Dependencies
- 外部: Next.js、React、better-sqlite3、decimal.js、zod、pino(いずれも固定バージョン。Technology Stack 参照)
- 依存方向は `domain` → (参照のみ) `server` / `ui` → `app`。**`domain` は server・ui・Next.js・DB を import しない。`ui` は `server` を import しない**(ESLint の `no-restricted-imports` で強制)
- 後続 spec は Foundation の公開 API(下記 Components の Contracts)のみを使い、`src/server/db/connection.ts` の内部状態を直接触らない

### Revalidation Triggers
次の変更は、後続 spec の再確認を要する。
- `Decimal`・丸め・書式 API の仕様変更(丸めモードや精度を含む)
- フィールド部品・メッセージ辞書の変更(エラーメッセージの文言を含む)
- `AppError` の種別、`defineAction` の入出力、`runInTransaction` の意味の変更
- 初回マイグレーションの既存テーブル・列・制約の変更(後続 spec は新しいマイグレーションで変更する)
- DB 接続の PRAGMA、パス検証、起動時の初期化手順の変更
- 共通UI部品の props と、編集状態遷移の変更

## Architecture

### Architecture Pattern & Boundary Map
層分離(domain / server / ui / app)。純粋ロジックは `domain` に隔離し、DB・ログ・環境変数は `server`、画面部品は `ui`、ルートは `app` に置く。

```mermaid
graph TB
    subgraph app
        Layout
        TopPage
        HealthRoute
        ErrorBoundary
    end
    subgraph ui
        EditorKit
        ConfirmDialog
        CodeComboField
        FieldError
    end
    subgraph server
        Config
        Logger
        Connection
        Migrator
        Transaction
        DbErrorMap
        SettingsRepo
        Seed
        DefineAction
    end
    subgraph domain
        Decimal
        Validation
        CodeMatch
        SettingsRules
        AppError
    end
    Instrumentation --> Config
    Instrumentation --> Connection
    Instrumentation --> Migrator
    HealthRoute --> Connection
    DefineAction --> Validation
    DefineAction --> Transaction
    DefineAction --> DbErrorMap
    DefineAction --> Logger
    Transaction --> Connection
    SettingsRepo --> Connection
    SettingsRepo --> SettingsRules
    Seed --> Transaction
    EditorKit --> AppError
    EditorKit --> Validation
    CodeComboField --> CodeMatch
    Validation --> Decimal
```

**Architecture Integration**:
- Selected pattern: 層分離。依存の向きは `domain ← server`、`domain ← ui`、`app → ui, server`
- 新規コンポーネントの理由: 後続 4 spec が丸め・検証・採番の土台を重複して作らないため
- Steering compliance: 純粋ロジックを分離(tech.md)、DB に触れるのは `src/server/db` のみ(structure.md)、`number` を業務数値に使わない(tech.md)

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Frontend | Next.js 16.5.x(App Router)+ React 19.3 | ルート、Server Actions、UI 部品 | **最新パッチ版を固定**。素の CSS(CSS Modules) |
| Language | TypeScript 6.0.x(strict) | 型安全 | 7.x は typescript-eslint が未対応のため固定(research.md) |
| Backend | Next.js Route Handlers / Server Actions | 保存処理、ヘルスチェック | 業務ロジックは `domain` の純粋関数 |
| Data | SQLite + better-sqlite3 13.x | 保存。WAL、同期トランザクション | サーバーのローカルディスク限定 |
| Numeric | decimal.js 10.6.x | 10進演算 | 専用コンストラクタ(precision 28、ROUND_HALF_UP) |
| Validation | zod 4.6.x | フィールド部品、共通スキーマ | クライアント・サーバー共有 |
| Logging | pino 10.x | 構造化ログ(ファイル + 標準出力) | `redact` で秘密情報を除外 |
| Test | Vitest 5.1.x、@testing-library/react 16、happy-dom、Playwright 1.65.x | 単体・結合・コンポーネント・起動スモーク | |
| Runtime | Node.js 24 LTS(22.12 以上) | | サーバーで `npm ci`(ネイティブモジュール) |

## File Structure Plan

### Directory Structure
```
.
├── package.json                      # scripts: dev build start test lint typecheck db:migrate db:seed
├── tsconfig.json                     # strict、paths: @/* → src/*
├── next.config.ts                    # serverExternalPackages: better-sqlite3(自動除外でも明示)
├── eslint.config.mjs                 # 層の import 制限、any 禁止
├── vitest.config.mts / vitest.setup.ts / playwright.config.ts   # vitest は node と ui の 2 プロジェクト、網羅率の下限は 80%(`npm run coverage`)
├── .gitattributes                    # 改行は LF 固定(Prettier の endOfLine と一致)
├── .env.example                      # DATABASE_PATH、LOG_DIR、LOG_LEVEL(値はサンプル)
├── migrations/
│   ├── 202612090001_init_masters.sql   # マスタ系・設定のテーブル(STRICT、FK、CHECK)
│   └── 202612090002_init_shipment.sql  # 出荷系のテーブル(UNIQUE、日付・時刻の CHECK)
├── scripts/
│   ├── db-migrate.ts                 # マイグレーションの手動適用
│   └── db-seed.ts                    # サンプルデータ投入(明示実行)
├── e2e/
│   ├── prepare.mjs                   # 実行前に一時保存先(test-results/e2e-data)を削除
│   ├── smoke.spec.ts                 # トップページ
│   ├── startup.spec.ts               # 正常起動: ヘルスチェック・スキーマ・サンプルデータ 0 件・404
│   └── failed-startup.spec.ts        # 保存先の設定欠落・不正値での起動失敗(設定名と終了コード非 0)
└── src/
    ├── instrumentation.ts            # 起動時: server/startup.ts の initializeServer を呼ぶ(失敗時は abortStartup)
    ├── app/                          # layout.tsx, page.tsx(空メニュー枠), error.tsx, global-error.tsx, globals.css
    │   └── api/health/route.ts       # DB 接続とマイグレーション状態
    ├── domain/                       # 純粋ロジック。Node/DB/React に依存しない
    │   ├── result.ts                 # Result<T, AppError> と AppError(判別共用体)
    │   ├── numeric/                  # decimal.ts(専用 Decimal。丸め roundTo を含む)、format.ts、decimal-text.ts
    │   ├── validation/               # fields.ts(zod 部品)、messages.ts(日本語辞書)、date-time-fields.ts、to-field-errors.ts、index.ts
    │   ├── code-match.ts             # コード欄とコンボの照合(純粋関数)
    │   └── settings/                 # keys.ts、rules.ts(既定値・値の検証)
    ├── server/
    │   ├── config/env.ts             # 環境変数の検証(zod)、UNC パス拒否
    │   ├── startup.ts                # initializeServer(設定検証 → 接続 → マイグレーション)、abortStartup
    │   ├── health.ts                 # checkHealth(200 / 503 と固定本文)
    │   ├── logging/                  # logger.ts(pino、logUnexpected)、sanitize.ts(キー名ベースのマスク。redact は不採用)
    │   ├── db/
    │   │   ├── connection.ts         # openDatabase、getDb(HMR 対応の単一接続)、PRAGMA
    │   │   ├── migrate.ts            # applyMigrations(チェックサム検証)
    │   │   ├── transaction.ts        # runInTransaction(BEGIN IMMEDIATE)
    │   │   ├── error-map.ts           # mapDbError: SQLite エラー → { kind }
    │   │   ├── health-probe.ts       # probeDatabase(SELECT 1 とスキーマ版)
    │   │   ├── settings-repo.ts      # M_SETTEI 相当の読み書き
    │   │   └── seed/                 # index.ts(投入・空判定)、data-*.ts(架空データ。出荷系は data-shipment-batch*.ts で生成)
    │   └── actions/                  # define-action.ts(共通ラッパー)、classify-error.ts、revalidate.ts
    └── ui/
        ├── Editor.tsx                # 共通の画面構成(一覧・入力欄・新規/登録/削除/閉じる。ActionBar 等は同ファイル内の小部品)。useEditorState.ts と editor-reducer.ts(状態遷移)が同じ階層。公開パスは `@/ui/Editor`
        ├── ErrorScreen.tsx           # error.tsx / global-error.tsx の共通表示(内部情報なし)
        ├── ConfirmDialog.tsx
        ├── CodeComboField.tsx
        └── FieldError.tsx
```
後続 spec は `src/domain/<feature>/`、`src/server/db/<feature>-repo.ts`、`src/app/<group>/<screen>/` を同じパターンで追加する。

### Modified Files
- なし(新規プロジェクト)

## System Flows

```mermaid
sequenceDiagram
    participant U as User
    participant C as Client Form
    participant A as defineAction
    participant V as Validation
    participant T as runInTransaction
    participant D as SQLite
    U->>C: 登録を押す
    C->>V: 同じスキーマで検証
    V-->>C: 誤りがあれば項目別に表示して中止
    C->>A: FormData を送信
    A->>V: サーバーで再検証
    V-->>A: 項目別エラー
    A->>T: 検証済みの値で handler を実行
    T->>D: BEGIN IMMEDIATE と更新
    D-->>T: 制約違反 または BUSY
    T-->>A: 例外
    A-->>C: Result の conflict busy not_found unexpected
    C-->>U: メッセージを表示
```

**Key decisions**:
- 検証は画面とサーバーで同一のスキーマ(5.12)。サーバーの結果を最終とする
- 例外は `defineAction` が分類して `Result` に変換する。予期しない例外だけを記録し、利用者には内部情報を出さない(9.1、9.2)
- 起動時の初期化(`instrumentation.ts`): `loadConfig` → `openDatabase` → `applyMigrations`。失敗した場合は設定名や原因を出して中止(1.4)

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 起動して利用可能にする | Instrumentation、App Shell | `npm run dev/start` | 起動時の初期化 |
| 1.2 | テスト実行 | Test Harness | `npm test` | — |
| 1.3 | 静的チェック | Test Harness | `npm run lint`、`npm run typecheck` | — |
| 1.4 | 設定不足で起動中止 | Config | `loadConfig` | 起動時の初期化 |
| 1.5 | 保存先を自動で整える | Migrator、Connection | `applyMigrations` | 起動時の初期化 |
| 2.1 | 全データの保存 | Schema(init.sql) | 論理データモデル | — |
| 2.2 | 未適用のみ順に適用 | Migrator | `applyMigrations` | — |
| 2.3 | 空の保存先に全テーブル作成、再実行で不変 | Migrator、Schema | `applyMigrations` | — |
| 2.4 | 主キー重複の拒否 | Schema、DbErrorMap | `mapDbError` → `conflict` | 登録フロー |
| 2.5 | 同日・同契約・同配合の予定の重複拒否 | Schema(UNIQUE)、DbErrorMap | `conflict` | 登録フロー |
| 2.6 | 存在しない親の参照を拒否 | Schema(FK)、Connection(`foreign_keys=ON`) | `mapDbError` → `reference` | 登録フロー |
| 2.7 | 日付・時刻の形式と順序 | Schema(CHECK GLOB)、Date/Time Validation | `dateText`、`timeText` | — |
| 2.8 | 小数の桁を保存で変えない | Decimal Text、Schema(TEXT) | `DecimalText` | — |
| 2.9 | 一括更新は全体成功か全体取消 | Transaction | `runInTransaction` | 登録フロー |
| 3.1 | 空の保存先にサンプル投入(件数) | Seed | `seedSampleData` | — |
| 3.2 | 業務データがあれば投入しない | Seed | `SeedResult.skipped` | — |
| 3.3 | 架空データのみ | Seed Data | `seed/data-*.ts` | — |
| 3.4 | 検証用ケースを含める | Seed Data | 同上 | — |
| 3.5 | 失敗時は投入前に戻す | Seed、Transaction | `runInTransaction` | — |
| 3.6 | 通常起動では自動投入しない | Instrumentation、Seed | `db:seed` は明示実行のみ | — |
| 4.1 | 誤差なしの演算 | Decimal | `Decimal`、`add/sub/mul/div` | — |
| 4.2 | 0 から遠ざかる四捨五入 | Rounding | `roundTo` | — |
| 4.3 | 値なしは値なしのまま | Rounding | `roundTo(null)` | — |
| 4.4 | 負のゼロの正規化 | Rounding、Format | `roundTo`、`formatFixed` | — |
| 4.5 | 表示桁の規則 | Format | `displayDigits`、`formatDecimal` | — |
| 4.6 | float を受け付けない | Decimal | `toDecimal`(number を拒否)、`DecimalText` | — |
| 4.7 | 小数点は常にピリオド | Format、Decimal | 地域設定に依存しない実装 | — |
| 5.1 | 必須の未入力 | Validation | `requiredText` | 登録フロー |
| 5.2 | 最大桁数 | Validation | `requiredText`、`optionalText` | 登録フロー |
| 5.3 | 数値の整数・小数桁、符号・全角・指数 | Validation | `decimalText` | 登録フロー |
| 5.4 | 小数桁 0 では小数点不可 | Validation | `decimalText({ fracDigits: 0 })` | — |
| 5.5 | 日付の形式と年の範囲 | Date/Time Validation | `dateText` | — |
| 5.6 | 時刻の形式 | Date/Time Validation | `timeText` | — |
| 5.7 | コード形式 | Validation | `codeText` | — |
| 5.8 | 必須の選択 | Validation | `requiredSelect` | — |
| 5.9 | 変更していない保存値は表示桁まで許容 | Validation | `decimalText` の `unchangedFrom` | — |
| 5.10 | 新規入力はビンの桁まで | Validation | `decimalText({ fracDigits })` | — |
| 5.11 | 誤りの項目を特定し保存しない | Validation、DefineAction | `FieldErrors`、`validation` エラー | 登録フロー |
| 5.12 | 画面とサーバーで同じルール | Validation、DefineAction | 共有スキーマ | 登録フロー |
| 6.1 | 未登録・不正は既定値 | Settings Rules、Settings Repo | `readSetting` | — |
| 6.2 | 保存は更新または新規 | Settings Repo | `writeSetting`(UPSERT) | — |
| 6.3 | 材料区分 1〜6 の範囲外を拒否 | Settings Rules | `hanteiKijunKey` | — |
| 6.4 | 差の小数桁 0〜2 | Settings Rules | `parseGosaInjiKeta` | — |
| 6.5 | 判定基準は 0 以上の数値 | Settings Rules | `parseHanteiKijun` | — |
| 6.6 | 会社名・工場名の編集画面は作らない | (非提供) | — | — |
| 7.1 | 共通の画面構成 | Editor Kit | `Editor` | — |
| 7.2 | 一覧の選択で更新状態 | Editor Kit | `useEditorState` | — |
| 7.3 | 新規で初期状態 | Editor Kit | `useEditorState` | — |
| 7.4 | 更新状態でキーを読み取り専用 | Editor Kit | `isKeyLocked` | — |
| 7.5 | 登録・削除の確認(削除は既定「いいえ」) | ConfirmDialog | `ConfirmDialog` | — |
| 7.6 | 新規で既存キーの登録を拒否 | DefineAction、DbErrorMap | `conflict` | 登録フロー |
| 7.7 | 更新対象が削除済み | DefineAction | `not_found` | 登録フロー |
| 7.8 | コード欄の照合と連動 | Code Match、CodeComboField | `matchCode` | — |
| 7.9 | コンボ選択でコード欄に反映 | CodeComboField | `onSelect` | — |
| 7.10 | コード欄が空のまま登録 | Code Match | `checkCodeSelection` → `empty` | — |
| 7.11 | 未登録コード | Code Match | `checkCodeSelection` → `unregistered` | — |
| 7.12 | 完了後に一覧を更新して結果を示す | DefineAction、Editor Kit | `revalidate` オプション | 登録フロー |
| 8.1 | 途中状態を見せない | Transaction、Connection(WAL) | `runInTransaction` | — |
| 8.2 | 同時採番で重複を保存しない | Transaction(IMMEDIATE)、Schema | `runInTransaction`、`conflict` | 登録フロー |
| 8.3 | 競合で失敗したら示す | DbErrorMap、DefineAction | `busy` | 登録フロー |
| 8.4 | 端末から保存先を直接操作させない | Config、運用手順 | UNC パス拒否、サーバーのみがアクセス | — |
| 8.5 | 単一サーバーの1か所に置く | Config、運用手順 | `loadConfig` の UNC 拒否(ベストエフォート) | — |
| 9.1 | 内部情報を出さず失敗を示す | DefineAction、ErrorBoundary | `unexpected` | 登録フロー |
| 9.2 | 詳細な記録を残す | Logger | `logUnexpected` | — |
| 9.3 | 接続できない場合 | DbErrorMap、DefineAction | `unavailable` | — |
| 9.4 | 記録に秘密情報を含めない | Logger | pino `redact` | — |
| 9.5 | エラー中も他の利用者は継続 | DefineAction、ErrorBoundary | 例外を `Result` に変換 | — |

## Components and Interfaces

| Component | Domain/Layer | Intent | Req Coverage | Key Dependencies (P0/P1) | Contracts |
|-----------|--------------|--------|--------------|--------------------------|-----------|
| Config | server | 環境変数の検証 | 1.4、8.4、8.5 | zod (P0) | Service |
| Logger | server | 構造化ログと秘密情報の除外 | 9.2、9.4 | pino (P0) | Service |
| Connection | server/db | 単一接続と PRAGMA | 1.5、2.6、8.1 | better-sqlite3 (P0)、Config (P0) | Service、State |
| Migrator | server/db | 前進のみのマイグレーション | 1.5、2.2、2.3 | Connection (P0) | Batch |
| Schema | migrations | 全テーブル定義 | 2.1、2.4〜2.8 | — | — |
| Transaction | server/db | 書き込みの原子性と直列化 | 2.9、8.1、8.2 | Connection (P0) | Service |
| DbErrorMap | server/db | SQLite エラーの分類 | 2.4〜2.6、8.3、9.3 | — | Service |
| Seed | server/db | サンプル投入 | 3.1〜3.6 | Transaction (P0) | Batch |
| Decimal / Rounding / Format | domain/numeric | 数値演算と表示 | 4.1〜4.7、2.8 | decimal.js (P0) | Service |
| Validation | domain/validation | フィールド部品 | 5.1〜5.12 | zod (P0)、Decimal (P1) | Service |
| Settings Rules / Repo | domain + server | 設定の読み書き | 6.1〜6.6 | Connection (P0)、Validation (P1) | Service |
| DefineAction | server/actions | Server Action の共通ラッパー | 5.11、5.12、7.6、7.7、7.12、8.3、9.1〜9.5 | Validation、Transaction、DbErrorMap、Logger (P0) | Service |
| Code Match | domain | コード照合 | 7.8、7.10、7.11 | — | Service |
| Editor Kit / ConfirmDialog / CodeComboField / FieldError | ui | 共通の画面操作 | 7.1〜7.12 | domain (P0) | State |
| Instrumentation / App Shell / HealthRoute | app | 起動とヘルスチェック | 1.1、1.4、1.5、9.5 | Config、Connection、Migrator (P0) | API |
| Test Harness | tooling | テスト・lint・型検査 | 1.2、1.3 | Vitest、ESLint、tsc | — |

### domain

#### Decimal / Rounding / Format(`src/domain/numeric/`)

| Field | Detail |
|-------|--------|
| Intent | 現行の C# `decimal` と同じ結果になる10進演算・丸め・表示 |
| Requirements | 2.8、4.1〜4.7 |

**Responsibilities & Constraints**
- `Decimal` は `decimal.js` の専用コンストラクタ(precision 28、rounding ROUND_HALF_UP = 0 から遠ざかる)。後続 spec は `decimal.js` を直接 import しない(ESLint で制限)
- `number` は業務数値として受け付けない。型は `DecimalText`(ブランド付き文字列)または `Decimal` に限る
- ロケールに依存する関数(`toLocaleString` など)を使わない(4.7)

**Contracts**: Service [x]

##### Service Interface
```typescript
declare const decimalTextBrand: unique symbol;
export type DecimalText = string & { readonly [decimalTextBrand]: true };

export function parseDecimalText(text: string): Result<DecimalText, AppError>; // 形式のみ検証。number は型で排除
export function toDecimal(value: DecimalText | Decimal): Decimal;             // 実行時に number が来たら TypeError
export function toDecimalText(value: Decimal, digits: number): DecimalText;    // 固定桁。-0 は 0
export function roundTo(value: Decimal | null, digits: number): Decimal | null; // null は null。0 から遠ざかる丸め
export function displayDigits(binDigits: number, saved: DecimalText | null): number; // max(binDigits, 保存値の小数桁)
export function formatDecimal(value: Decimal | null, digits: number): string;  // null は空文字。負のゼロは出さない
export function countFracDigits(text: string): number;
```
- Preconditions: `digits` は 0 以上の整数
- Postconditions: `roundTo` の結果が 0 のとき符号を持たない。`formatDecimal` は小数点にピリオドを使う
- Invariants: 丸めは「指定した行だけ」で行う。途中値は呼び出し側が丸めない限り丸めない

**Implementation Notes**
- Integration: 丸めの境界ケース(0.5 → 1、-0.5 → -1、2.675 → 2.68)を単体テストで固定する
- Risks: 除算の桁数が C# decimal と一致しない可能性。tanniryo-calc の特性化テストで検出する

#### Validation(`src/domain/validation/`)

| Field | Detail |
|-------|--------|
| Intent | 現行の `NyuryokuCheck` に対応する入力検証。クライアントとサーバーで同一 |
| Requirements | 5.1〜5.12 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export type FieldErrors = Readonly<Record<string, string>>; // フィールド名 → 日本語メッセージ

export const fields: {
  requiredText(label: string, opts: { max: number }): z.ZodType<string>;
  optionalText(label: string, opts: { max: number }): z.ZodType<string | null>;
  decimalText(label: string, opts: {
    intDigits: number;
    fracDigits: number;                 // 0 のとき小数点も不可
    required?: boolean;
    exclusiveMin?: DecimalText;         // 例: 0 より大きい
    unchangedFrom?: DecimalText | null; // 表示した保存値。一致する間は、その表示桁まで許容(5.9)
  }): z.ZodType<DecimalText | null>;
  dateText(label: string): z.ZodType<string>;   // yyyy-MM-dd、実在する日付、2000〜2099
  timeText(label: string): z.ZodType<string>;   // HH:mm、00:00〜23:59
  codeText(label: string, opts: { max: number }): z.ZodType<string>; // 半角英数字とハイフン
  requiredSelect(label: string): z.ZodType<string>;
};

export function toFieldErrors(error: z.ZodError): FieldErrors;
```
- メッセージは `messages.ts` の辞書(「〜を入力してください。」「〜は N 文字以内で入力してください。」「〜を選んでください。」、日付例 `2026-12-01`、時刻例 `08:30`)
- 数値はすべて文字列のまま検証し、パターンは `^[0-9]{1,a}(\.[0-9]{1,b})?$`。負・全角・指数は不一致になる(5.3)
- 日付は形式に加えてカレンダー上の実在を検証する(DB の CHECK は形式のみのため)

**Implementation Notes**
- Validation: 誤りは項目単位で返す。最初の1件で止めるか全件かは `toFieldErrors` が全件を返し、画面側が表示方針を選ぶ(現行は逐次、Web は一括を既定とし、後続 spec で変更可)
- Risks: 文言の変更は全 spec に影響する(Revalidation Triggers)

#### Code Match(`src/domain/code-match.ts`)

**Contracts**: Service [x]

##### Service Interface
```typescript
export interface CodeOption { readonly code: string; readonly label: string }
export type CodeMatch =
  | { readonly kind: 'matched'; readonly option: CodeOption }   // コード欄をマスタ表記に直す
  | { readonly kind: 'unregistered'; readonly input: string };  // 入力は欄に残す

export function matchCode(input: string, options: readonly CodeOption[]): CodeMatch | null; // 空入力は null
export function checkCodeSelection(
  input: string, options: readonly CodeOption[], label: string,
): Result<CodeOption, AppError>; // 空 → 「〜を入力するか、一覧から選んでください。」、未登録 → 「未登録の〜です(値)。」
```
- 照合は前後の空白と大文字小文字を無視し、完全一致を優先する(7.8)

#### Settings Rules(`src/domain/settings/`)

**Contracts**: Service [x]

##### Service Interface
```typescript
export const SETTING_KEYS: {
  readonly companyName: 'KAISHA_MEI';
  readonly factoryName: 'KOJO_MEI';
  readonly gosaDigits: 'GOSA_INJI_KETA';
};
export type MaterialKind = 1 | 2 | 3 | 4 | 5 | 6;
export function hanteiKijunKey(kind: number): string;  // 範囲外は RangeError(6.3)。例: HANTEI_KIJUN_4
export function parseHanteiKijun(text: string): Result<DecimalText, AppError>; // 0 以上、小数可
export function parseGosaInjiKeta(text: string): Result<0 | 1 | 2, AppError>;
export const SETTING_DEFAULTS: { readonly hanteiKijun: '0'; readonly gosaDigits: 0; readonly companyName: '' };
```

### server

#### Config(`src/server/config/env.ts`)

**Contracts**: Service [x]

##### Service Interface
```typescript
export interface AppConfig {
  readonly databasePath: string;      // 必須。ローカルディスクの絶対パス
  readonly logDir: string | null;
  readonly logLevel: 'debug' | 'info' | 'warn' | 'error';
}
export type ConfigError = { readonly kind: 'config'; readonly missing: readonly string[]; readonly invalid: readonly string[] };
export function loadConfig(env: NodeJS.ProcessEnv): Result<AppConfig, ConfigError>;
```
- 必須設定が不足・不正なら、設定名を列挙したエラーにする(1.4)
- `databasePath` が UNC パス(`\\` で始まる)の場合は不正とする(8.4、8.5。ドライブ文字にマップされた共有は検出できない=ベストエフォート)。運用手順書に「ローカルディスク限定」を明記する

#### Connection / Migrator / Transaction / DbErrorMap(`src/server/db/`)

| Field | Detail |
|-------|--------|
| Intent | 単一接続、マイグレーション、書き込みの原子性、DB エラーの分類 |
| Requirements | 1.5、2.2〜2.9、8.1〜8.3、9.3 |

**Responsibilities & Constraints**
- 接続は1プロセス1つ。開発時の HMR で増えないよう `globalThis` に保持する
- PRAGMA: `journal_mode=WAL`、`busy_timeout=5000`、`foreign_keys=ON`
- すべての書き込みは `runInTransaction` を通す。`db.transaction(fn).immediate()` で開始するため、トランザクション内の MAX+1 は他の書き込みと競合しない(8.2)。UNIQUE/PK が最後の防壁
- DB へのアクセスは `src/server/db` のみ。リポジトリの引数・戻り値の小数は `DecimalText` に限る(4.6)
- 数値の並べ替え・比較が必要な SQL は `CAST(col AS NUMERIC)` を使う。日付・時刻は ISO 文字列の辞書順で並ぶ(2.7)

**Dependencies**
- Inbound: DefineAction、Seed、SettingsRepo、HealthRoute (P0)
- Outbound: better-sqlite3、Config (P0)

**Contracts**: Service [x] / Batch [x] / State [x]

##### Service Interface
```typescript
export type Db = import('better-sqlite3').Database;
export function openDatabase(path: string): Db;      // PRAGMA 設定済み。テストは一時ファイルを渡す
export function getDb(): Db;                          // 起動時に初期化された単一接続

export function runInTransaction<T>(db: Db, fn: (tx: Db) => T): T; // BEGIN IMMEDIATE。例外でロールバック(2.9)。db は呼び出し側が渡す(通常は getDb())。fn は同期のみ(Promise を返すと型エラー・実行時は例外で取消)

export type DbErrorKind = 'conflict' | 'reference' | 'busy' | 'unavailable' | 'unexpected';
export function mapDbError(error: unknown): { readonly kind: DbErrorKind };
// SQLITE_CONSTRAINT_PRIMARYKEY / UNIQUE → conflict(2.4、2.5)
// SQLITE_CONSTRAINT_FOREIGNKEY → reference(2.6)
// SQLITE_BUSY / LOCKED → busy(8.3)、CANTOPEN / IOERR → unavailable(9.3)
```

##### Batch / Job Contract
- Trigger: 起動時(`instrumentation.ts`)、または `npm run db:migrate`
- Input / validation: `migrations/*.sql`(`YYYYMMDDHHMM_<name>.sql`)。辞書順に適用
- Output / destination: `schema_migrations(id, checksum, applied_at)` に記録
- Idempotency & recovery: 適用済みはスキップ。各ファイルは1トランザクションで適用し、失敗時はロールバックして起動を中止。**適用済みファイルのチェックサムが変わっていたらエラー**(2.2、2.3)

##### State Management
- State model: 接続は WAL。リーダーはライターをブロックしない(8.1)
- Persistence & consistency: ローカルディスク限定、単一サーバー(8.5)
- Concurrency strategy: 書き込みは SQLite のロックで直列。`busy_timeout` 超過は `busy` として利用者に再操作を促す(8.3)

**Implementation Notes**
- Integration: 後続 spec は新しい `migrations/*.sql` を足す。既存ファイルは変更しない
- Validation: 結合テストは一時ファイル DB を使い、テストごとに作り直す
- Risks: Windows での better-sqlite3 導入。最初のタスクで確認する

#### Schema(`migrations/202612090001_init_masters.sql`、`202612090002_init_shipment.sql`)
全テーブルは STRICT。FK と UNIQUE を宣言する(現行は未宣言)。日付列は `CHECK (col GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(col) IS col)`(実在する月日まで DB で守る。不正値では `date()` が NULL を返し、`=` だと CHECK を素通りするため `IS` を使う)、時刻は `CHECK (col IS NULL OR col GLOB '[01][0-9]:[0-5][0-9]' OR col GLOB '2[0-3]:[0-5][0-9]')`(00:00〜23:59。NULL 可の列)で形式と時分の範囲を守る(2.7)。日付・時刻の範囲はアプリ検証(3.6)とも二重に守る。小数列は TEXT(2.8)。

**論理データモデル**(現行名との対応は `docs/legacy-analysis/01-data-model.md`):

| テーブル(現行) | 主キー | 外部キー・一意制約 | 主な列(現行) |
|---|---|---|---|
| `contracts`(M_KEIYAKU) | `contract_code` | — | `contractor_name`(SEKOSHA_MEI)、`site_name`(GENBA_MEI)、`site_address`、`phone`、`remarks` |
| `mixes`(M_HAIGO) | `mix_no` | — | `nominal_name`(YOBIKATA)、`nominal_strength`、`slump_cm`、`max_aggregate_mm`、`cement_type`、`volume_factor`(YOSEKI_WARIMASHI)、`fine_aggregate_ratio`、`remarks` |
| `bins`(M_BIN) | `bin_no` | — | `material_kind`(ZAIRYO_KBN)、`material_name`、`weigh_decimals`(KEIRYO_KETA)、`is_active`(SHIYO_FLG)、`bin_symbol` |
| `mix_bin_amounts`(M_HAIGO_TANNI) | `mix_no`, `bin_no` | FK → `mixes`、`bins` | `input_amount`(HAIGO_RYO)、`unit_amount`(TANNI_RYO)、`blend_ratio`(KONGO_HIRITSU) |
| `shipment_plans`(T_YOTEI) | `ship_date`, `ship_no`, `branch_no` | FK → `contracts`、`mixes`。**UNIQUE(`ship_date`, `contract_code`, `mix_no`)**(2.5) | `planned_quantity`、`start_time`、`remarks` |
| `plan_instructed_amounts`(T_YOTEI_SHIJI) | 予定の3列 + `bin_no` | FK → `shipment_plans`、`bins` | `instructed_amount`(SHIJI_RYO) |
| `shipment_tickets`(T_JISSEKI) | 予定の3列 + `ticket_seq`(RUIKEI_DAISU) | FK → `shipment_plans`、`contracts`、`mixes` | `vehicle_no`(SHA_BAN)、`produced_quantity`(SEIZO_RYO)、`departure_time`、`daily_ticket_seq` |
| `batch_records`(T_DOKAJU) | 伝票の4列 + `batch_no` + `bin_no` | FK → `shipment_tickets`、`bins` | `daily_batch_seq`、`weigh_time`、`batch_volume`(NERI_RYO)、`set_value`、`measured_value`、`surface_water_rate` |
| `settings`(M_SETTEI) | `setting_key` | — | `setting_value`、`remarks` |
| `schema_migrations` | `id` | — | `checksum`、`applied_at` |

- 削除は FK で制限(カスケードしない)。業務上の削除ガードの文言は後続 spec が持つ
- 現行の「当日累計」等の採番の意味は shukka-flow が持つ。Foundation は列のみ定義する
- `bin_symbol` の大文字小文字無視の一意制約は master-data が新しいマイグレーションで追加する

#### Seed(`src/server/db/seed/`)

**Contracts**: Batch [x]

```typescript
export type SeedResult =
  | { readonly status: 'seeded'; readonly counts: Readonly<Record<string, number>> }
  | { readonly status: 'skipped'; readonly reason: 'not_empty'; readonly nonEmptyTables: readonly string[] };
export function seedSampleData(db: Db): SeedResult;
```
- 全業務テーブルが空のときだけ投入する(3.1、3.2)。1トランザクションで実行し、失敗は全体を取り消す(3.5)
- 件数は設定 9、ビン 13、契約 6、配合 5(単位量 39 行)、出荷予定 15、指示配合値 2、出荷実績 36、動荷重 66 バッチ(3.1)。**元データは現行 `DbInitSample.cs` から移植**し、架空であることを確認する(3.3)。不合格・境界値・同日同契約の枝番・骨材 3 ビン・混和材ありを含める(3.4)
- 起動では呼ばない。`npm run db:seed`(`scripts/db-seed.ts`)での明示実行のみ(3.6)

#### Settings Repo(`src/server/db/settings-repo.ts`)

```typescript
export function readSetting(db: Db, key: string): string | null;
export function writeSetting(db: Db, key: string, value: string): void; // INSERT ... ON CONFLICT DO UPDATE(6.2)
export function readHanteiKijun(db: Db, kind: MaterialKind): DecimalText;  // 未登録・不正 → '0'(6.1)
export function readGosaDigits(db: Db): 0 | 1 | 2;                          // 未登録・不正 → 0
export function readCompanyName(db: Db): string;                           // 未登録 → ''
```

#### Logger(`src/server/logging/logger.ts`)
```typescript
export function getLogger(): import('pino').Logger;
export function logUnexpected(context: { readonly operation: string; readonly requestId: string }, error: unknown): void;
```
- ファイル(`LOG_DIR`/`app.log`)と標準出力に JSON で出す。秘密情報は自前の再帰 sanitize(`sanitize.ts`)で、キー名の部分一致(大文字小文字を無視)により `[Redacted]` にする。環境変数をまとめて持つ `env`・`environment` 項目も同様(9.4)
- 記録項目: 発生時刻・操作名・リクエスト ID・エラーの種別とスタック(9.2)

#### DefineAction(`src/server/actions/define-action.ts`)

| Field | Detail |
|-------|--------|
| Intent | Server Action の共通ラッパー。検証・トランザクション・エラー分類・記録を一元化する |
| Requirements | 5.11、5.12、7.6、7.7、7.12、8.3、9.1、9.2、9.3、9.5 |

**Contracts**: Service [x]

##### Service Interface
```typescript
export type AppError =
  | { readonly kind: 'validation'; readonly fieldErrors: FieldErrors }
  | { readonly kind: 'conflict'; readonly message: string }     // 重複(2.4、2.5、7.6)
  | { readonly kind: 'reference'; readonly message: string }
  | { readonly kind: 'not_found'; readonly message: string }    // 他の利用者が削除済み(7.7)
  | { readonly kind: 'busy'; readonly message: string }         // 競合。再操作を促す(8.3)
  | { readonly kind: 'unavailable'; readonly message: string }  // 保存先に接続できない(9.3)
  | { readonly kind: 'unexpected'; readonly message: string };  // 内部情報を含まない(9.1)

export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export class NotFoundError extends Error {}  // handler が投げる。not_found に変換される

export function defineAction<S extends z.ZodTypeAny, T>(spec: {
  readonly name: string;                      // ログ用の操作名
  readonly schema: S;                         // 画面と共有するスキーマ(5.12)
  readonly handler: (input: z.output<S>, tx: Db) => T; // トランザクション内で実行(2.9)
  readonly messages?: Partial<Record<'conflict' | 'reference' | 'not_found', string>>; // 業務画面が文言を上書き
  readonly revalidate?: readonly string[];    // 成功後に再取得するパス(7.12)
}): (formData: FormData) => Promise<Result<T>>;
```
- 手順: ① スキーマで検証(失敗は `validation`) → ② `runInTransaction` で handler 実行 → ③ 例外を `mapDbError` と `NotFoundError` で分類 → ④ `unexpected`/`unavailable` は `logUnexpected` で記録し、内部情報を含まない固定メッセージを返す
- Postconditions: 例外は呼び出し元に伝播しない(9.5)。失敗時はトランザクションが取り消される
- Invariants: メッセージに SQL・パス・スタックを含めない(9.1)

### ui

#### Editor Kit / ConfirmDialog / CodeComboField / FieldError(`src/ui/`)

| Field | Detail |
|-------|--------|
| Intent | 「一覧 + 入力欄 + 新規/登録/削除/閉じる」の共通の画面操作 |
| Requirements | 7.1〜7.12 |

**Contracts**: State [x]

##### State Management
- State model(`useEditorState<K, V>`): `mode: 'new' | 'update'`、`selectedKey: K | null`、`values: V`、`fieldErrors`、`pendingConfirm: 'register' | 'delete' | null`、`notice`
- 遷移: 行の選択 → `update`(7.2)、「新規」→ `new` で値を初期化(7.3)、登録/削除の押下 → `pendingConfirm` を設定(7.5)、結果受信 → 一覧を更新して `notice` を表示(7.12)
- `isKeyLocked = mode === 'update'` で、キー項目を読み取り専用にする(7.4)
- Persistence & consistency: 一覧は Server Component が取得し、アクション成功後に `revalidate` で再取得する
- Concurrency strategy: `conflict`(7.6)と `not_found`(7.7)は `notice` に表示し、入力値は保持する

```typescript
export interface EditorProps<K, V> {
  readonly rows: readonly V[];
  readonly keyOf: (row: V) => K;
  readonly initialValues: () => V;
  readonly onRegister: (values: V, mode: 'new' | 'update') => Promise<Result<unknown>>;
  readonly onDelete: (key: K) => Promise<Result<unknown>>;
}
export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly message: string;
  readonly defaultChoice: 'yes' | 'no';   // 削除では 'no'(7.5)
  readonly onAnswer: (answer: 'yes' | 'no') => void;
}
export interface CodeComboFieldProps {
  readonly label: string;
  readonly options: readonly CodeOption[];
  readonly value: string;
  readonly onChange: (code: string) => void; // コンボ選択でコード欄に反映(7.9)
  readonly error?: string;
}
```

**Implementation Notes**
- Integration: 確認ダイアログは標準の `<dialog>`。既定ボタンのフォーカスを `defaultChoice` に合わせる
- Validation: コード欄は Enter とフォーカス離脱で `matchCode` を呼ぶ。未登録でも入力は残す(7.11)
- Risks: 業務画面ごとの細かな差(新規時の初期値など)は `initialValues` で吸収する

### app

#### Instrumentation / App Shell / HealthRoute(`instrumentation.ts`、`src/app/`)

**Contracts**: API [x]

| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | /api/health | — | `{ status: 'ok', schemaVersion: string }` | 503(DB に接続できない) |

- `register()`: `loadConfig` → `openDatabase` → `applyMigrations`。失敗は設定名・原因を標準エラーとログに出して例外にし、起動を中止する(1.4、1.5)
- `error.tsx` / `global-error.tsx`: 予期しない描画エラーを内部情報なしで表示する。他の利用者のリクエストには影響しない(9.1、9.5)
- トップページ: 空のメニュー枠(マスタ・出荷・帳票の3グループ)のみ。リンクは後続 spec が足す

## Data Models

### Domain Model
- 集約・不変条件の業務ルールは後続 spec が持つ。Foundation の不変条件は「小数は `DecimalText`」「日付は実在する `yyyy-MM-dd`」「時刻は `HH:mm`」「FK と UNIQUE を DB で守る」

### Physical Data Model
- 上記の論理データモデルを SQLite の STRICT テーブルで実装する。インデックスは主キーと UNIQUE のみ。検索用のインデックスは、必要になった spec が追加する
- 小数列(TEXT)の数値比較は `CAST(col AS NUMERIC)` を使う(Decision 2)

## Error Handling

### Error Strategy
- 利用者に見せるのは、項目別の検証エラー、業務的な失敗(重複・参照・削除済み・競合)、固定文言の予期しないエラーの3種
- 記録するのは `unexpected` と `unavailable` のみ(詳細をログに残す)

### Error Categories and Responses
- **User Errors**(`validation`): 項目単位で示し、保存しない(5.11)
- **Business Logic Errors**(`conflict`、`reference`、`not_found`、`busy`): 状況と次の操作を示す(7.6、7.7、8.3)
- **System Errors**(`unavailable`、`unexpected`): 「処理に失敗しました」の固定文言。内部情報は出さず、ログへ詳細を残す(9.1〜9.3)
- 起動時の失敗は、設定名または原因を標準エラーとログへ出して中止する(1.4)

### Monitoring
- ログは JSON で `LOG_DIR` に出力する。`/api/health` で DB 接続とスキーマの状態を確認できる

## Testing Strategy

### Unit Tests(Vitest、DB なし)
- `roundTo`: 0.5→1、-0.5→-1、2.675→2.68、-0.4→0(符号なし)、null→null(4.2〜4.4)
- `displayDigits`/`formatDecimal`: ビン桁 2 で保存値 `3.145` → 3 桁表示、保存値を丸めない(4.5)
- `toDecimal` に `number` を渡すと TypeError(4.6)
- `fields.decimalText`: 負・全角・指数・桁超過・小数桁 0 の小数点を拒否、`unchangedFrom` 一致時は表示桁まで許容(5.3、5.4、5.9、5.10)
- `fields.dateText`/`timeText`: 2026-02-31 を拒否、1999/2100 年を拒否、24:00 を拒否(5.5、5.6)
- `matchCode`/`checkCodeSelection`: 大文字小文字・空白無視、完全一致優先、空と未登録のメッセージ(7.8、7.10、7.11)
- 設定の既定値と検証: `hanteiKijunKey(7)` が RangeError、`parseGosaInjiKeta('3')` が失敗(6.1〜6.5)

### Integration Tests(Vitest、一時ファイル DB)
- マイグレーション: 空 DB に全テーブルを作成し、再実行しても不変。適用済みファイルの書き換えを検出して中止(1.5、2.2、2.3)
- 制約: 主キー重複、同日・同契約・同配合の予定重複、存在しない親の参照、日付・時刻の形式違反がそれぞれ拒否される(2.4〜2.7)
- 小数の往復: `3.30` を保存して取り出しても `3.30`(2.8)
- `runInTransaction`: 途中で例外を投げると全体が取り消される(2.9)。2 つの接続から同時に MAX+1 採番しても重複しない(8.1、8.2)
- `defineAction`: 検証失敗・conflict・not_found・busy・unexpected が `Result` に変換され、例外が伝播しない。unexpected はログに記録され、メッセージに内部情報を含まない(5.11、7.6、7.7、8.3、9.1、9.2、9.5)
- シード: 空 DB に件数どおり投入、非空では skipped、途中失敗で全体が取り消される(3.1、3.2、3.5)。サンプルに実在データが含まれないことは、投入データのレビュー項目とする(3.3)
- ログ: `redact` 対象のキーが記録に出ない(9.4)
- 設定: 未登録キーの既定値、UPSERT の更新(6.1、6.2)

### Component Tests(Vitest + Testing Library + happy-dom)
- `useEditorState`: 行の選択で update、「新規」で new、update でキー固定(7.2〜7.4)
- `ConfirmDialog`: 削除では既定が「いいえ」(7.5)
- `CodeComboField`: 入力確定でマスタ表記に直る、コンボ選択でコード欄に反映、未登録の入力は残る(7.8、7.9、7.11)

### E2E / 起動スモーク(Playwright)
- 設定が正しいとき起動してトップページが表示され、`/api/health` が ok を返す(1.1、1.5)
- `DATABASE_PATH` を未設定にした起動が失敗し、不足している設定名がエラーに出る(1.4)。**register 失敗時の挙動(プロセス終了か、エラー画面か)を確認し、必要なら起動スクリプトで検知する**(research.md Decision 4)
- `npm test`・`npm run lint`・`npm run typecheck` が CI 相当の手順で通る(1.2、1.3)

## Security Considerations
- DB ファイルの場所は `DATABASE_PATH` で指定し、UNC パスを拒否する。ファイルへのアクセス権限はサーバーのサービスアカウントに限定する運用とし、端末からはブラウザ経由のみ(8.4)
- ログに秘密情報を出さない(`redact`)。環境変数の値はログに出さない(名前のみ)(9.4)
- Next.js は最新のパッチ版に固定する(research.md の参照先)
- 認証・権限は本 spec の対象外。必要になった時点で別 spec とする

## Performance & Scalability
- 書き込みは SQLite のロックで直列。同時利用が数十人規模なら `busy_timeout=5000` で吸収できる想定。超える場合は DB の変更を別途検討する
- 単一サーバー・単一プロセス前提。複数サーバーでの DB 共有はしない(8.5)

## Supporting References
- 詳細な調査記録と決定の経緯: `research.md`
- 現行のデータ構造と検証ルール: `docs/legacy-analysis/01-data-model.md`、`02-business-rules.md`(A-1〜A-4)
