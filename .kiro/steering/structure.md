# Project Structure

## Organization Philosophy

**ドメイン別(機能別)+ 純粋ロジックの分離**。コードは業務ドメインごとに分け、各ドメインの中で「ロジック(純粋)/ データアクセス / UI」を分ける。
依存の向きは `UI → アクション(境界)→ ロジック・データアクセス` の一方向。ロジック層は UI・DB・Next.js に依存しない。

## Directory Patterns

### 画面・ルート
**Location**: `/src/app/`
**Purpose**: Next.js のルート。マスタ(`master/`)、出荷(`shukka/`)、帳票(`report/`)の3グループで構成。ページは薄く保ち、ロジックを持たない

### ドメイン
**Location**: `/src/domain/<domain>/`
**Purpose**: ドメインごとの純粋ロジック・型・検証スキーマ(例: `tanniryo/`(単位量計算)、`haigo/`(配合反映)、`shukka/`(採番・キー・日付・入力規則・文言))
**Example**: 単位量計算は入力(読み込んだデータ)から結果を返す純粋関数。DB を触らない
**単位量計算**: `domain/tanniryo/` は、検索条件の検証(`condition.ts`)、計算(順算・逆算・判定)、印字行・印字表の組み立て(`print-*.ts`)、文言(`messages.ts`)を持つ。数値は `domain/numeric/decimal.ts` 経由の 10 進数だけで扱う。DB の読み込みと伝票ごとの結果の集約は `server/tanniryo/`(`build-results.ts`)、表示は `ui/tanniryo/`(`PrintTableView`・`ResultView`・`ConditionForm`)に置く

### データアクセス
**Location**: `/src/server/db/`
**Purpose**: スキーマ定義、マイグレーション、リポジトリ(`<対象>-repo.ts`)。採番や親子の整合性はトランザクション内で処理する

### アクション(境界)
**Location**: `/src/server/actions/`(共通の `createAction`)、`/src/server/<領域>/<対象>-actions.ts`(領域ごとの登録・削除)
**Purpose**: 入力の検証、トランザクション(`BEGIN IMMEDIATE`)、番号の読み直し、結果の返却。ページ側の `actions.ts`(`'use server'`)は、これを呼ぶだけの薄い入口にする

### 画面の部品
**Location**: `/src/ui/`(共通の `Editor`、`useEditorState`)、`/src/ui/<領域>/`
**Purpose**: 入力画面の部品。server と app を import しない。`'use client'` のファイルから値(定数・関数)を export しない(Server Component が値として受け取れないため)。Server Component が使う定数は別ファイルに置く

### ページ
**Location**: `/src/app/<領域>/<画面>/`
**Purpose**: `page.tsx`(Server Component。DB を読み、Map は単純なオブジェクトに直して渡す)、`actions.ts`、`<画面>Screen.tsx`(クライアントの薄い包み)の 3 点セット

### 検索条件つきの確認画面(読み取りのみ)
**Location**: `/src/app/report/tanniryo/`(`/report/tanniryo`)
**Purpose**: 結果の確認表示は GET の Server Component ページで行い、出力条件は `searchParams` に載せる(開き直し・戻る・進むで同じ結果になる)。表示では何も書き込まない。書き込むのは「保存」(判定基準と差の桁だけ)の Server Action のみで、`actions.ts` は `conditionActions` を呼ぶだけの薄い入口にする。条件の検証は `domain/tanniryo/condition.ts`(`parseCondition`)に置き、誤りは項目別に入力欄へ戻す

### 帳票(PDF)
**Location**: `/src/domain/report/`(純粋)、`/src/server/report/`、`/src/server/db/nonyusho-repo.ts`、`/src/app/api/report/`、`/src/app/report/{tanniryo/pdf,nonyusho}/`、`/src/ui/report/`、`/assets/fonts/`
**Purpose**: 「描画命令を挟む 2 層」。`domain/report/` は、印字表や納入書の項目から、`PageDrawing[]`(文字・線・矩形の命令。単位は 1/100 インチ)を作る純粋関数(レイアウト定数は `layout-constants.ts` に集約)。pdfkit に触れるのは `server/report/pdf-renderer.ts` だけで、フォントは `font-files.ts` が 1 回だけ読む。`tanniryo-report.ts`・`nonyusho-report.ts` が「条件の検証 → 読み込み → 組み立て → PDF 化」を行い、結果は種類(誤り・該当なし・計算できない・載せられる)で返す。PDF 本体は Route Handler(`/api/report/*`、`inline` / `?download=1` で attachment)、画面は Server Component のプレビュー(iframe は `PdfPreview`)。印刷はブラウザ内蔵のビューアに任せる
**Example**: 帳票を足すときは、`domain/report/` にレイアウト、`server/report/` に準備と PDF 化、`app/api/report/` にルート、`app/report/` にプレビューを足す。検証の記録と目視比較の手順は `.kiro/specs/report-pdf/verification.md`

### テスト
**Location**: 対象と同じ階層の `*.test.ts`、E2E は `/e2e/`
**Purpose**: 計算ロジックは、レガシーのサンプルデータを使った特性化テストを置く。共有 DB を使う E2E は、各 spec が終了時に画面から後始末して全業務テーブルを空に戻す(`startup.spec.ts` の前提)。E2E の共通処理は `e2e/shukka-helpers.ts`、一時 DB 付きの単体テストの共通処理は `tests/shukka-fixtures.ts`

### ドキュメント
**Location**: `/docs/legacy-analysis/`
**Purpose**: 現行(レガシー)仕様の調査結果。刷新の一次資料として spec から参照する

## Naming Conventions

- **Files**: kebab-case(例: `tanniryo-calc.ts`)。React コンポーネントのファイルは PascalCase
- **Components**: PascalCase
- **Functions / variables**: camelCase、真偽値は `is` / `has` / `should` / `can` で始める
- **Constants**: UPPER_SNAKE_CASE
- **業務用語**: ドメイン用語はレガシーのローマ字(Yotei, Jisseki, Haigo 等)ではなく、意味の分かる英語を基本とする。対応表は `docs/` に置き、画面の表示は現行の日本語用語を維持する

## Import Organization

```typescript
import { calcTanniryo } from '@/domain/tanniryo'   // 絶対パス(ドメイン)
import { toRow } from './mapper'                    // 同一ディレクトリは相対
```

**Path Aliases**:
- `@/`: `src/`

## Code Organization Principles

- ロジック層(`/src/domain`)は DB・HTTP・React を import しない
- DB に触れるのは `/src/server/db` のみ。UI から直接 SQL を呼ばない
- 検証スキーマはドメイン側に置き、画面(クライアント)とアクション(サーバー)で共有する
- 外部入力は境界で必ず検証する。ロジック層は検証済みの値を受け取る
- 依存の向きは `domain ← (server, ui) ← app`。page は repo を直接読んでよい(書き込みはアクション経由)
- 「今日」は日本時間で決める(`todayText`。サーバーの TZ には依存しない)

---
_Document patterns, not file trees. New files following patterns shouldn't require updates_
_updated_at: 2026-12-17_
