# Design Document: tanniryo-calc

## Overview

**Purpose**: 出荷実績(伝票)と動荷重から、単位量の順算・逆算、〔A〕〔B〕、差(%)、合否を現行どおりに求め、帳票の行の形(印字行)に整え、画面で確認できるようにする。
**Users**: 出荷担当者が、出力条件を指定して結果を確かめ、判定基準を保存する。report-pdf が印字行を PDF にする。
**Impact**: 新しいテーブルは作らない。純粋な計算ロジック(`src/domain/tanniryo/`)、読み取りの読み込み処理、出力条件の保存、出力条件+結果の確認の画面を追加する。

### Goals
- 順算・逆算・〔A〕〔B〕・差・合否が、`03-reports-and-calc.md` §3 の式と丸め位置のとおりに出る(要件 6〜9、12)
- ビンから 15 列への割り当てと、対象外・あふれの警告が現行と同じになる(要件 5)
- 印字行(行の並び・桁・書式)を report-pdf がそのまま使える文字列の表で返す(要件 10)
- 判定基準・差の桁は保存の操作だけで保存し、結果の確認では何も書き換えない(要件 2、11.8)

### Non-Goals
- PDF の描画・用紙・罫線・改ページ・プレビューの拡大縮小・印刷(report-pdf)
- 動荷重・伝票・予定・マスタの登録(shukka-flow、master-data)
- 出荷指示配合値の入力画面(現行にも無い)
- 認証・権限・監査(現行に無い。roadmap の範囲外)

## Boundary Commitments

### This Spec Owns
- 出力条件の型・検証(範囲、形式、判定基準 6 区分、差の桁、基準を印字するか)
- 出荷No の前方一致による伝票の絞り込み
- ビン → 15 列の割り当てと警告
- 順算・逆算・判定の計算と、計算できない伝票の扱い
- 印字行モデル(`PrintTable`)、計算式の説明(22 行)
- 判定基準・差の桁を保存する操作
- 出力条件+結果の確認の画面(`/report/tanniryo`)と、トップ画面のリンク

### Out of Boundary
- PDF の生成と、その操作(ボタン)。report-pdf が出力条件画面にボタンを足す
- 動荷重・伝票・配合・ビン・契約の書き込み。本 spec はこれらを**読むだけ**
- 設定値のうち会社名・工場名(読み取りのみ。編集画面は作らない)
- 納入書の項目の算出

### Allowed Dependencies
- `@/domain/numeric/*`(10 進演算・丸め・書式)、`@/domain/settings/*`(判定基準・差の桁の検証、キー)、`@/domain/master/material-kind`(区分名)、`@/domain/shukka/keys`(出荷No の整形)、`@/domain/result`、`@/domain/validation`
- `@/server/db/*`(ビン・配合・伝票・動荷重・予定・設定の読み取りと設定の書き込み。既存のリポジトリを使い、本 spec は読み込み専用のリポジトリを足す)、`@/server/actions/define-action`
- `@/ui/*` の共通部品(`FieldError`、`ConfirmDialog` など)
- 依存の向きは `domain ← (server, ui) ← app`。`ui` は `server`・`app` を import しない

### Revalidation Triggers
次の変更があれば、report-pdf と本 spec のテストを再確認する。
- `PrintTable` の型(列・ブロック・行・結合セル・警告)の変更
- 計算の丸め位置・桁・列の並びの変更
- 設定値のキー(`HANTEI_KIJUN_1〜6`、`GOSA_INJI_KETA`)の変更
- shukka-flow の動荷重・伝票の列の意味の変更(特に練量・表面水率・累計台数)、master-data のビンの区分・桁の変更

## Architecture

### Existing Architecture Analysis
- 純粋ロジックは `src/domain/<ドメイン>/`、DB は `src/server/db/<対象>-repo.ts`、書き込みは `defineAction`、画面は `src/app/<領域>/<画面>/` の 3 点セット(page / actions / Screen)と `src/ui/<領域>/` の部品、という配置が確立している
- 業務数値は `DecimalText`(文字列)で受け渡し、計算は `Decimal`、丸めは `roundTo` のみを使う
- 結果の表示は読み取りだけなので、書き込みトランザクションを取る Server Action を使わず、ページ(Server Component)で行う(`research.md` の決定)

### Architecture Pattern & Boundary Map

```mermaid
graph TB
  subgraph App
    Page[page.tsx 検証 抽出 計算]
    Actions[actions.ts 保存]
    Screen[TanniryoScreen 画面の包み]
  end
  subgraph Ui
    Form[ConditionForm]
    View[ResultView]
  end
  subgraph Server
    Loader[tanniryo-repo 一括読み込み]
    Build[build-results 条件から結果]
    SaveAct[condition-actions 保存]
    Settings[settings-repo 既存]
  end
  subgraph Domain
    Cond[condition 条件の検証]
    Filter[ticket-filter 出荷No の絞り込み]
    Cols[columns 列の割り当て]
    Calc[calculate 順算 逆算 判定]
    Print[print-table 印字行]
  end
  Page --> Cond
  Page --> Build
  Build --> Loader
  Build --> Filter
  Build --> Calc
  Build --> Print
  Calc --> Cols
  Actions --> SaveAct
  SaveAct --> Cond
  SaveAct --> Settings
  Screen --> Form
  Screen --> View
```

- **選択したパターン**: 純粋関数(入力モデル → 結果 → 印字行)+ 一括読み込み。読み込み(server)と計算(domain)を分け、特性化テストは DB 不要で行う
- **新しい部品の理由**: 列の割り当て・計算・印字行は変更の理由が別で、別ファイルに分ける(1 ファイル 800 行以下、関数 50 行以下)

### Technology Stack
| Layer | Choice / Version | Role | Notes |
|---|---|---|---|
| Domain | TypeScript strict、`decimal.js`(`@/domain/numeric/decimal` 経由のみ) | 計算・丸め・書式 | `number` は業務数値に使わない |
| Data | better-sqlite3(同期)、既存テーブルの読み取り | 一括読み込み | 新しいテーブル・マイグレーションなし |
| Validation | zod 4、既存の `parseHanteiKijun` / `parseGosaInjiKeta` | 条件の検証 | 画面・保存・ページで共有 |
| UI | React 19、Next.js 16 App Router | 条件フォーム・結果の表 | 結果は Server Component が描画 |
| Test | Vitest、Playwright | 特性化テスト、E2E | 下記 Testing Strategy |

## File Structure Plan

### Directory Structure
```
src/domain/tanniryo/
├── types.ts            # 入力・結果・警告・条件・印字行の型(読み取り専用の型のみ。ロジックなし)
├── condition.ts        # 出力条件の検証(parseTanniryoCondition)・形式・URL との相互変換。出荷No の範囲比較は ticket-filter を使う
├── ticket-filter.ts    # 出荷No の前方比較(範囲の大小・前方一致 matchesShipNoRange)と伝票の並び順。出荷No の比較の唯一の持ち主
├── shared-rules.ts     # 順算・逆算・判定の共通規則(usableVolumeFactor、usableBatches、surfaceRateOf、divisor、骨材の表面水の合計)
├── columns.ts          # 15 列の定義と、ビンの割り当て(assignColumns)・警告
├── forward.ts          # 順算(c〜m)
├── backward.ts         # 逆算(q〜w)
├── judge.ts            # 設定値計・計量値計・〔A〕〔B〕・差・合否
├── calculate.ts        # 1 伝票の計算の入口(calculateTicket)。計算できない伝票の判定もここ
├── print-rows.ts       # 結果 → 3 ブロックの行(並び・桁・書式・単位・結合セル・基準行の除外)
├── print-table.ts      # 行 + ヘッダ・列見出し・警告・全体の合否 → PrintTable(buildPrintTable)
├── formulas.ts         # 計算式の説明 22 行(定数)
├── messages.ts         # 文言(検証エラー・警告・計算できない理由・注意)
└── *.test.ts           # 各ファイルの単体テスト
src/server/db/tanniryo-repo.ts            # 出荷日の範囲で、計算の入力を一括で読む(読み取りのみ)
src/server/tanniryo/build-results.ts      # 条件 → 抽出 → 計算 → 印字行(読み込みと domain をつなぐ。書き込みなし)
src/server/tanniryo/condition-actions.ts  # 判定基準・差の桁の保存(defineAction)
src/ui/tanniryo/ConditionForm.tsx         # 出力条件の入力欄・注意・保存/結果を表示のボタン
src/ui/tanniryo/ResultView.tsx            # 伝票ごとの結果(PrintTable の表・警告・合否のまとめ)
src/ui/tanniryo/PrintTableView.tsx        # PrintTable を表にする部品(結合セル・「不合格」の表示)
src/app/report/tanniryo/page.tsx          # 検索条件を検証し、結果を計算して画面に渡す(Server Component)
src/app/report/tanniryo/actions.ts        # 'use server'。保存の薄い入口
src/app/report/tanniryo/TanniryoScreen.tsx# クライアントの薄い包み(条件の入力状態・検索条件への遷移)
tests/tanniryo-fixtures.ts                # 一時 DB にサンプルデータを入れる共通処理
tests/tanniryo-reference.ts               # 期待値を作る別実装(03 の式から独立に書く。本番コードは型(import type)以外を import しない)
tests/tanniryo-characterization.test.ts   # サンプル全伝票を別実装の期待値と比べる特性化テスト(domain の外に置く。層の規則のため)
e2e/tanniryo-calc.spec.ts                 # 画面の主要フロー
```

### Modified Files
- `src/app/page.tsx` — 「帳票」の枠に「単位量計算」へのリンク(`/report/tanniryo`)を足す。テスト(`page.test.tsx`)も更新
- `.kiro/steering/structure.md` — `domain/tanniryo`、`report/` ルート、結果表示は GET のページで行う規則を追記(実装の最後)

## System Flows

```mermaid
sequenceDiagram
  participant U as 利用者
  participant P as page.tsx
  participant B as build-results
  participant L as tanniryo-repo
  participant D as domain
  U->>P: 条件つきで結果を表示
  P->>D: parseTanniryoCondition
  alt 誤りあり
    P-->>U: 項目ごとの誤りを表示
  else 誤りなし
    P->>B: buildResults
    B->>L: 範囲の入力を一括読み込み
    B->>D: 出荷No で絞り込み
    alt 0 件
      P-->>U: 条件に合う出荷実績がありません
    else 1 件以上
      B->>D: calculateTicket と buildPrintTable
      P-->>U: 伝票ごとの結果と警告
    end
  end
```

保存は別の流れで、`ConditionForm` → Server Action `saveJudgeSettings` →(検証 → `writeSetting` を 1 トランザクションで 7 件)→ 結果(成功の通知/項目ごとの誤り)。結果の表示では保存を呼ばない。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces / Flows |
|---|---|---|---|
| 1.1, 1.2 | 出荷日の初期値(最小〜最大、実績なしは今日) | page.tsx、tanniryo-repo | `readShipDateBounds` |
| 1.3, 1.4 | 保存値の初期表示、未登録は 0 | page.tsx、settings-repo(既存) | `readHanteiKijun` / `readGosaDigits` |
| 1.5 | 基準 0 の注意 | ConditionForm、messages | `zeroKijunNotice` |
| 1.6, 1.7, 1.9 | 出荷No の形式・範囲 | condition.ts、ticket-filter.ts | `parseTanniryoCondition` / `compareShipNoRange` |
| 1.8 | 出荷日の範囲 | condition.ts | `parseTanniryoCondition` |
| 1.10, 1.11 | 判定基準・差の桁の検証 | condition.ts、settings/rules(既存) | `parseTanniryoCondition` |
| 1.12 | すべての誤りを項目ごとに表示 | condition.ts、ConditionForm、FieldError | `FieldErrors` |
| 2.1, 2.2, 2.4 | 保存・誤りのとき保存しない・再表示 | condition-actions.ts | `saveJudgeSettings` |
| 2.3, 2.5 | 確認表示は保存しない、範囲は保存しない | page.tsx、condition-actions.ts | GET の検索条件、保存の対象は 7 件のみ |
| 2.6 | 会社名・工場名の編集欄なし | ConditionForm | (欄を作らない) |
| 3.1, 3.2, 3.3 | 抽出・前方一致・並び | tanniryo-repo、ticket-filter.ts | `loadTanniryoInputs`、`matchesShipNoRange` |
| 3.4, 3.5 | 0 件の表示・件数の表示 | page.tsx、ResultView、messages | `noTicketsMessage` |
| 4.1〜4.4 | 読み込み | tanniryo-repo | `loadTanniryoInputs`(下記 Data Models) |
| 4.5 | 指示値なしはビンごとに配合計画値 | forward.ts | `instructedOrPlanned` |
| 4.6 | 計算できない伝票 | calculate.ts | `TicketOutcome.failed` |
| 5.1〜5.5 | 15 列・割り当て・警告 | columns.ts | `assignColumns` |
| 5.6 | 使われている列だけを出し、計の列で骨材をまとめる | columns.ts、print-table.ts | `ColumnPlan` |
| 6.1, 6.2, 6.8, 6.9 | 丸め・途中値・桁 | forward/backward/judge、decimal(既存) | `roundTo` |
| 6.3, 6.4 | 割る数 | shared-rules.ts | `divisor` |
| 6.5, 6.6, 6.7 | 容積割増・練量・表面水率 | shared-rules.ts | `usableVolumeFactor`、`usableBatches`、`surfaceRateOf` |
| 7.1〜7.5 | 順算 | forward.ts | `calculateForward` |
| 8.1〜8.7 | 逆算 | backward.ts | `calculateBackward` |
| 9.1〜9.9 | 判定 | judge.ts | `calculateJudge` |
| 10.1〜10.3, 10.10 | 行の並び・ヘッダ | print-rows.ts、print-table.ts | `buildPrintTable` |
| 10.4 | 基準を印字しない | print-rows.ts | `PrintOptions.showKijun` |
| 10.5〜10.8 | 桁・書式・単位・結合 | print-rows.ts | 書式の定数、`PrintCell` |
| 10.9 | 計算式の説明 | formulas.ts | `FORMULA_LINES` |
| 11.1, 11.6, 11.7 | 結果の表・使った条件・置き換え | ResultView、PrintTableView、page.tsx | GET の再読み込み |
| 11.2, 11.3 | 合否のまとめ・「不合格」の文字 | ResultView、PrintTableView、judge.ts | `TicketVerdict` |
| 11.4, 11.5 | 警告・計算できない理由の位置 | ResultView | `TicketOutcome` |
| 11.8 | 書き換えない | build-results.ts、tanniryo-repo | 読み取りだけ(書き込み関数を import しない) |
| 12.1〜12.4 | 現行との一致の検証 | tanniryo-characterization.test.ts、tanniryo-reference.ts | 下記 Testing Strategy |

## Components and Interfaces

| Component | Layer | Intent | Req Coverage | Key Dependencies |
|---|---|---|---|---|
| condition.ts | domain | 条件の検証と URL 変換 | 1、2.1〜2.2 | settings/rules (P0) |
| ticket-filter.ts | domain | 出荷No の前方一致・並び | 3.2、3.3 | keys (P1) |
| columns.ts | domain | 15 列の割り当て・警告 | 5 | material-kind (P0) |
| shared-rules.ts / forward.ts / backward.ts / judge.ts | domain | 共通規則・順算・逆算・判定 | 6〜9 | decimal (P0)、columns (P0) |
| calculate.ts | domain | 1 伝票の計算の入口 | 4.5、4.6 | 上記 (P0) |
| print-rows.ts / print-table.ts / formulas.ts | domain | 印字行・計算式 | 10 | calculate (P0) |
| tanniryo-repo.ts | server | 一括読み込み | 1.1、1.2、3.1、4 | 既存テーブル (P0) |
| build-results.ts | server | 条件から結果 | 3、11 | repo、domain (P0) |
| condition-actions.ts | server | 保存 | 2 | defineAction、settings-repo (P0) |
| ConditionForm / ResultView / PrintTableView | ui | 入力と表示 | 1.5、1.12、2.6、11 | domain の型 (P0) |
| page / actions / Screen | app | 結線 | 1〜3、11 | server、ui (P0) |

### Domain

#### domain/tanniryo/types.ts と calculate.ts

**Responsibilities & Constraints**
- 入力・結果の型を定める。すべて読み取り専用(`readonly`)。業務数値は `DecimalText | null`(空欄は `null`)
- `calculateTicket` は副作用を持たず、同じ入力から同じ結果を返す(要件 12.3)。日時・環境に依存しない

**Contracts**: Service [x]

##### Service Interface
```typescript
type ColumnIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

interface BinInfo {
  readonly binNo: number;
  readonly materialKind: number;        // マスタの値。1〜6 以外は「区分不正」として対象外にする
  readonly symbol: string | null;
  readonly decimals: number;            // 計量桁(KEIRYO_KETA 相当)
  readonly isActive: boolean;
}

interface BatchDetailInput {
  readonly binNo: number;
  readonly setValue: DecimalText | null;
  readonly measuredValue: DecimalText | null;
  readonly surfaceWaterRate: DecimalText | null;
}

interface BatchInput {
  readonly batchNo: number;
  readonly weighTime: string | null;
  readonly volume: DecimalText | null;  // 練量 n
  readonly details: readonly BatchDetailInput[];
}

interface TicketHeader {
  readonly shipDate: string;
  readonly shipNo: number;
  readonly branchNo: number;
  readonly ticketSeq: number;           // 画面・帳票の「伝票No」
  readonly contractorName: string;
  readonly siteName: string;
  readonly mixNo: string | null;
  readonly callName: string;            // 呼び方
  readonly vehicleNo: string;
  readonly departureTime: string | null;
  readonly producedQuantity: DecimalText | null;  // 製造量
  readonly volumeFactor: DecimalText | null;      // 容積割増
}

interface TicketInput {
  readonly header: TicketHeader;
  readonly bins: readonly BinInfo[];                            // 全ビン
  readonly plannedAmounts: Readonly<Record<number, DecimalText>>;   // 配合計画値(ビン番号 → 値)。空のビンは含めない
  readonly instructedAmounts: Readonly<Record<number, DecimalText>>;// 出荷指示配合値。値のある行だけ
  readonly batches: readonly BatchInput[];                      // バッチ番号の順
}

interface JudgeSettings {
  readonly kijunByKind: Readonly<Record<MaterialKind, DecimalText>>;
  readonly gosaDigits: 0 | 1 | 2;
}

type TicketOutcome =
  | { readonly kind: 'calculated'; readonly header: TicketHeader; readonly result: TicketResult }
  | { readonly kind: 'failed'; readonly header: TicketHeader; readonly reason: string };

function calculateTicket(input: TicketInput, settings: JudgeSettings): TicketOutcome;
```
- Preconditions: `batches` はバッチ番号の昇順、`details` はビン番号の昇順(読み込み側が保証する)
- Postconditions: `failed` は「配合が見つからない」「ビンが 0 件」のときだけ(要件 4.6)。それ以外は `calculated`
- Invariants: 入力を変更しない。`TicketResult` に結果の列(`ColumnResult`)・警告(`TicketWarning`)・全体の判定(`TicketVerdict`: `fail` / `pass` / `none`)を持つ

```typescript
interface ColumnResult {
  readonly index: ColumnIndex;
  readonly kind: MaterialKind;
  readonly binNo: number;
  readonly symbol: string | null;
  readonly keta: number;                       // 計量桁
  readonly planned: DecimalText | null;        // c
  readonly instructed: DecimalText | null;     // d
  readonly forward: ForwardColumn;
  readonly backward: BackwardColumn;
  readonly judge: JudgeColumn;                 // 個別列の〔A〕〔B〕・差・合否(骨材の個別列は差・合否が null)
}
interface AggregateResult {                    // 細骨材計・粗骨材計(計の列)
  readonly kind: 4 | 5;
  readonly a: Decimal | null; readonly b: Decimal | null;
  readonly diff: Decimal | null; readonly pass: boolean | null; readonly kijun: DecimalText;
}
type TicketWarning =
  | { readonly kind: 'excluded'; readonly binNo: number; readonly reason: 'inactive' | 'unknown' | 'invalidKind' }
  | { readonly kind: 'overflow'; readonly binNo: number; readonly materialKind: MaterialKind };
```

#### columns.ts
##### Service Interface
```typescript
interface ColumnPlan {
  readonly slots: readonly (BinInfo | null)[];   // 長さ 15。計の列(7、11)は常に null
  readonly warnings: readonly TicketWarning[];
}
function assignColumns(input: TicketInput): ColumnPlan;
```
- 列の並び: `[セメント, 混和材×2, 水, 細骨材×3, 細骨材計, 粗骨材×3, 粗骨材計, 混和剤×3]`(要件 5.1)
- 区分内の割り当て: (1) 配合計画値のあるビンをビン番号の昇順 (2) 配合にないが、動荷重に設定値または計量値があるビンをビン番号の昇順で後ろに足す(表面水率だけのビンは足さない)。区分の列数を超えたビンは `overflow` にする(要件 5.2〜5.5)
- 使用が外れたビン・マスタに無いビン(動荷重が参照するがビン一覧に無い)・区分が不正なビンは割り当てず `excluded`(要件 5.4)。**集計(計・〔A〕〔B〕・判定)には含めない**

#### forward.ts / backward.ts / judge.ts
##### Service Interface
```typescript
function calculateForward(input: TicketInput, plan: ColumnPlan): ForwardResult;
function calculateBackward(input: TicketInput, plan: ColumnPlan): BackwardResult;
function calculateJudge(input: TicketInput, plan: ColumnPlan, settings: JudgeSettings): JudgeResult;
```
- 共通: 丸めは `roundTo`(要件 6.1)。丸める式は 03 §3-3〜3-4 の指定の行だけ(6.2)。練量が 0 より大きいバッチだけを使う(6.6)。容積割増が正の数でなければ順算・逆算は空欄(6.5、7.5、8.7)
- 順算(7): バッチごとの行は `Record<バッチ番号, ForwardBatchRow>`。水の補正値は、同じバッチの骨材列の `f × g/100` の合計を `f` から引く。骨材の `f` が空の列は 0 として足す
- 逆算(8): `w` は値のあるバッチだけを使い、`Σ(v × n) ÷ Σn`。値のあるバッチが 0 件なら空欄
- 判定(9): 列ごとの設定値計・計量値計はバッチをまたいで合計(練量の条件は掛けない)。割る数は `製造量 × 容積割増` で、どちらかが空または 0 以下なら空欄(6.3、6.4)。計の列は個別列の**丸めた後の**〔A〕〔B〕の合計。差は丸めた後の A・B から求める(9.4)。合否は `−基準 ≤ 差 ≤ +基準`(9.7)。基準は材料区分から引く(計の列は 4・5)。基準 0 でも判定する(9.8)。差が空欄なら合否は `null`(9.9)

#### print-table.ts
##### Service Interface
```typescript
interface PrintOptions { readonly showKijun: boolean; }   // 基準を印字する

interface PrintCell {
  readonly text: string;
  readonly colSpan: number;          // 結合セルの先頭だけ 2 以上。通常は 1
  readonly covered: boolean;         // 結合された側(text は空)
  readonly failed: boolean;          // 「不合格」のセル
}
type PrintBlockKind = 'forward' | 'judge' | 'backward';
interface PrintRow {
  readonly id: string;               // 'c' 'd' 'e' ... 'w' 'A' 'B' 'diff' 'kijun' 'verdict'
  readonly title: string;
  readonly unit: string;             // 'kg/m3' | 'kg' | '%' | ''
  readonly batchNo: number | null;   // バッチごとの行のみ
  readonly cells: readonly PrintCell[];  // 列と同じ長さ
}
interface PrintColumn { readonly index: ColumnIndex; readonly kind: MaterialKind; readonly heading: string; readonly symbol: string; }
interface PrintTable {
  readonly header: PrintHeader;      // 出荷日付、出荷No-枝番、伝票No、施工者名、現場名、呼び方、車番、製造量、容積割増、配合番号、発時刻、計量時刻の並び
  readonly columns: readonly PrintColumn[];   // 使われている材料の列だけ(計の列は含まない)
  readonly blocks: readonly { readonly kind: PrintBlockKind; readonly rows: readonly PrintRow[] }[];
  readonly warnings: readonly TicketWarning[];
  readonly verdict: 'fail' | 'pass' | 'none';
}
function buildPrintTable(outcome: Extract<TicketOutcome, { kind: 'calculated' }>, options: PrintOptions): PrintTable;
const FORMULA_LINES: readonly { readonly symbol: string; readonly text: string }[]; // 22 件
```
- 行の並びは要件 10.1〜10.3 のとおり。バッチごとの行(e、g〜k、m、n、q〜v)はバッチ番号の昇順で並べ、バッチごとに 1 行ずつ出す。バッチが 0 件ならバッチごとの行を出さない
- 桁と書式は要件 10.5〜10.7 の表のとおり。差は符号つき(`+1%`、`0%`、`-1%`)で、桁は `settings.gosaDigits`。基準は `±` + 末尾の 0 を除いた値 + `%`(小数 12 桁まで)
- 骨材の〔A〕〔B〕・差・基準・合否の行は、区分内の最初の列に値、他の列は `covered`(要件 10.8)
- `verdict`: 不合格の列が 1 つでもあれば `fail`、判定できた列がすべて合格なら `pass`、判定できる列が無ければ `none`(要件 11.2)

#### condition.ts
##### Service Interface
```typescript
interface TanniryoCondition {
  readonly shipDateFrom: string; readonly shipDateTo: string;     // yyyy-MM-dd
  readonly shipNoFrom: string;   readonly shipNoTo: string;       // '' は指定なし
  readonly kijunByKind: Readonly<Record<MaterialKind, DecimalText>>;
  readonly gosaDigits: 0 | 1 | 2;
  readonly showKijun: boolean;
}
// 実装(2.7)の公開関数。戻り値は ConditionResult<T> = { ok: true; value: T } | { ok: false; errors: ConditionErrors }
function validateCondition(raw: RawCondition): ConditionResult<TanniryoCondition>;          // 全項目を検証(誤りは項目ごとにすべて返す)
function validateJudgeSettings(raw: RawJudgeSettings): ConditionResult<JudgeSettingsValue>; // 基準 6 区分と差の桁だけ(保存用)
function parseCondition(params: SearchParamsInput, defaults: RawCondition): ConditionResult<TanniryoCondition>; // 検索条件 → 検証済み条件
function searchParamsToRaw(params: SearchParamsInput, defaults: RawCondition): RawCondition;
function conditionToRaw(c: TanniryoCondition): RawCondition;
function conditionToSearchParams(c: TanniryoCondition): URLSearchParams;                   // showKijun は '1' / '0'
```
- `ConditionErrors` は項目キー(`ConditionFieldKey`)から文言への部分レコードで、foundation の `FieldErrors` にそのまま代入できる。保存の操作(3.2)は handler 内で `throw new ActionFailure({ kind: 'validation', fieldErrors: result.errors })` と包む
- 範囲の誤りは「開始」の項目(`shipDateFrom`、`shipNoFrom`)に付ける
- `showKijun`: HTML のチェックボックスはオフのとき値を送らない。検索条件を作る側(4.2 / 5.1)は `showKijun=0` を必ず併送するか `conditionToSearchParams` で URL を作る。検索条件に無いときは `defaults.showKijun` を使い、ページ(5.2)の既定値は false にする
- 出荷No の形式: `^[0-9]{3}(-[0-9]{2,3}){0,2}$`(要件 1.6)。範囲: 短い方の桁数まで文字コード順で比べ、開始 > 終了は誤り(1.9)
- 誤りは項目ごとの `fieldErrors` にすべて入れる(1.12)。キー: `shipDateFrom` `shipDateTo` `shipNoFrom` `shipNoTo` `kijun1`〜`kijun6` `gosaDigits`
- 判定基準の文言は「合否判定基準(区分名)は 0 以上の数値を入力してください。」(1.10)。区分名は `materialName`
- 出荷No の範囲の大小比較と前方一致(`matchesShipNoRange`、`compareShipNoRange`)は `ticket-filter.ts` が持ち、`condition.ts` はそれを呼ぶ。`matchesShipNoRange` のキー文字列は `出荷No(3 桁)-枝番(2 桁)-伝票No(2 桁以上)` の形(`formatPlanNo` + `-` + ゼロ埋め)

### Server

#### tanniryo-repo.ts
##### Service Interface
```typescript
function readShipDateBounds(db: Db): { min: string; max: string } | null;   // 実績が無ければ null
function loadTanniryoInputs(db: Db, dateFrom: string, dateTo: string): readonly TicketInput[];
```
- 読み取りだけ。`loadTanniryoInputs` は出荷日の範囲で、伝票(契約・配合を結合)、動荷重(全ビン行)、出荷指示配合値(値のある行)、配合単位量(伝票の配合ぶん)、ビン(全件)を各 1 回読み、伝票ごとに組み立てる。並びは出荷日・出荷No・枝番・伝票No(3.3)
- バッチの練量 `batch_volume` と計量時刻はバッチの先頭行から取り、全ビンの行を `details` にする(shukka-flow の保存形式と同じ)
- 配合単位量が空の行は `plannedAmounts` に含めない。指示値が空の行は含めない(4.4)

#### build-results.ts
```typescript
// 型は domain/tanniryo/types.ts に置く(ui の ResultView が使うため。ui は server を import できない)
interface TicketResultEntry { readonly outcome: TicketOutcome; readonly table: PrintTable | null }
type BuildResult =
  | { readonly kind: 'empty' }
  | { readonly kind: 'ok'; readonly tickets: readonly TicketResultEntry[] };
function buildResults(db: Db, condition: TanniryoCondition, deps?: { logTicketFailure?: (ticketKey: string, error: unknown) => void }): BuildResult;
```
- `deps` はテストでログ出力を差し替えるための任意引数(既定は pino で伝票キーとエラーだけを出す)。想定外の失敗のログは、既存の `logUnexpected`(requestId 必須)ではなく伝票キーつきの専用の出力にする
- 読み込み → 出荷No の絞り込み → 計算 → 印字行。書き込み関数を import しない(11.8)。0 件は `empty`(3.4)

#### condition-actions.ts
```typescript
function saveJudgeSettings(formData: FormData): Promise<Result<{ saved: true }>>;
```
- 入力: `kijun1`〜`kijun6`、`gosaDigits`。検証は `parseTanniryoCondition` の部分(基準 6 区分と差の桁だけ)。全項目が正しいときだけ `writeSetting` を同じトランザクションで 7 回行う(2.1、2.2)。範囲・基準を印字するかは保存しない(2.5)
- 失敗は項目ごとの `validation` エラー(2.2)。想定外は既存の `classifyError` に従う

### UI / App

- `ConditionForm`: 出荷日・出荷No の範囲、基準 6 区分、差の桁、「基準を印字する」、「保存」、「結果を表示」。基準が 0 の区分があれば注意を常時表示(1.5)。会社名・工場名の欄は作らない(2.6)。誤りは `FieldError` で項目の位置に出す(1.12)
- `ResultView`: 条件の要約(使った基準・差の桁・基準を印字するか)(11.6)、伝票数(3.5)、伝票ごとの見出しに合否のまとめ(11.2)と警告・計算できない理由(11.4、11.5)、本体は `PrintTableView`
- `PrintTableView`: `PrintTable` を表にする。`colSpan` / `covered` を結合セルに、`failed` のセルは「不合格」の文字+枠線で示す(色だけに頼らない。11.3)
- `page.tsx`: `searchParams` から条件を作る。検索条件が無いときは保存済みの値と初期の出荷日で条件フォームだけを出す。検索条件があれば検証し、誤りはフォームに、正しければ `buildResults` の結果を `ResultView` に渡す。`export const dynamic = 'force-dynamic'`
- `TanniryoScreen`: 「結果を表示」で検索条件つきの URL へ遷移し、「保存」で `saveJudgeSettings` を呼ぶ(保存は結果を書き換えない)。「閉じる」はメニューへ戻る

## Data Models

### Domain Model
- 入力: `TicketInput`(伝票 1 件 + ビン全件 + 配合計画値 + 指示値 + バッチ)。出力: `TicketOutcome` → `PrintTable`
- 設定値は保存済みの文字列。未登録・不正は 0(基準)・0(桁)として扱う

### Logical Data Model(読み取りのみ。新しい永続データなし)
| 入力 | 取得元(テーブル) | 備考 |
|---|---|---|
| 伝票・ヘッダ | `shipment_tickets` + `contracts` + `mixes` | 施工者名、現場名、呼び方、製造量、容積割増 |
| 動荷重 | `batch_records` | バッチ番号・ビン番号の順。練量・計量時刻はバッチの先頭行 |
| 出荷指示配合値 | `plan_instructed_amounts` | 値のある行。ビン番号で突き合わせ |
| 配合計画値 | `mix_bin_amounts.unit_amount` | 空の行は無し扱い |
| ビン | `bins` | 全件(使用の有無・区分・桁・記号) |
| 設定値 | `settings` | `HANTEI_KIJUN_1〜6`、`GOSA_INJI_KETA`。保存は `HANTEI_KIJUN_*` と `GOSA_INJI_KETA` の 7 件だけ |

- 読み込みは書き込みトランザクションを取らない。保存だけが `BEGIN IMMEDIATE` を取る
- 同時利用: 結果表示の途中で他の利用者が動荷重を更新しても、1 回の読み込み内で整合した値を使う(1 つの読み取りトランザクションの中で読む)

### 仕様に無い境界の扱い
`03` が触れていない境界は、次のとおり決める(ユーザー承認で確定し、特性化テストで固定する)。
1. 指示値も配合計画値も空の列(動荷重だけにある列)は、順算(d 以降)を空欄にする
2. 製造量が空で容積割増が正の数のとき、順算・逆算は計算し、〔A〕〔B〕だけ空欄にする(割る数が違うため。03 §3-1)
3. 練量が空または 0 以下のバッチは、順算・逆算の行を空欄にし、`w` の平均から除く。設定値計・計量値計には値があれば含める
4. 骨材の `f` が空のとき、水の補正では 0 として足す
5. 03 の「e 容積保証(バッチごと)」に従い、`e` は各バッチの行に同じ値で出す。ただし練量が使えない(空または 0 以下の)バッチの行は、e も空欄にする
6. 計算式の説明 22 行(c〜w、〔A〕〔B〕、差)の文面は 03 に無いため、本 spec で式から書く(現行の文面とは一致しない)
7. 表示で負のゼロを出さない(丸めて 0 になった値は `0.0000` のように符号なしで出す。差の「-0 は 0」と同じ扱い)。差が 0 のときは、差の桁に合わせて `0%`・`0.0%`・`0.00%` と出す
8. 警告の対象は、配合計画値があるビン、または動荷重に設定値か計量値があるビンだけ(どこにも使われていないビンは警告しない)。1 つのビンに複数の理由があるときは、使用外 → 区分不正 → マスタに無い、の順で最初のものを理由にする。警告はビン番号の昇順に並べる
9. 表面水率(g)は骨材の列だけに出し(空欄は `0.0`)、単位列に `%` を出すので値に `%` は付けない。水の補正(h、i)は常に行い、骨材がなければ h は `0.0000`
10. 骨材の計の〔A〕〔B〕は、区分内の先頭の個別列の計量桁+1 桁で書式化する。基準の行は、差を求める列(セメント・混和材・水・混和剤の個別列と骨材の計)に、差が空欄でも出す
11. 製造量が正で容積割増が 0 以下(または負)のときは、容積割増が正の数でないので順算・逆算の値を空欄にし(6.5、7.5、8.7)、割る数(製造量×容積割増)が 0 以下なので〔A〕〔B〕・差・合否も空欄にする(6.4)。計量値と運搬車 1 台分の計量値計は出す。伝票の合否は判定できる列が無いので「判定なし」とする(特性化テストで固定)

## Error Handling

### Error Strategy
- 条件の誤り: 画面の項目ごとに出し、計算しない(要件 1)。伝票の計算できない理由: その伝票の位置に出し、他は続ける(4.6、11.5)
- 保存の誤り・想定外・同時利用の待ちは、既存の `defineAction` の分類と文言に従う(利用者向けの文言とログの詳細を分ける)
- 計算中の想定外(不正な数値の保存値など)は、`calculateTicket` / `buildPrintTable` が例外を投げ、`build-results.ts` が伝票ごとに捕まえて `failed`(理由「データを読み取れません」)にし、サーバーログに伝票キーと原因を残す。画面全体は止めない。`calculateTicket` が自分で `failed` にするのは「配合が見つからない」「ビンが 0 件」だけ

### Error Categories and Responses
| 種類 | 例 | 応答 |
|---|---|---|
| 条件の誤り | 出荷No の形式、基準が負 | 項目ごとのメッセージ、計算しない |
| 該当なし | 0 件 | 「条件に合う出荷実績がありません。」 |
| 計算できない伝票 | 配合なし、ビン 0 件 | その伝票に理由、他は表示 |
| 警告 | 対象外のビン、あふれ | 伝票の位置に警告(エラーではない) |

### Monitoring
- 結果表示の想定外エラーは `logUnexpected`(操作名 `tanniryo.build`)。保存は `defineAction` の既存のログに従う

## Testing Strategy

### Unit Tests(DB 不要)
- `columns.test.ts`: 15 列の並び(5.1)、配合のビン→動荷重だけのビンの順(5.2、5.3)、表面水率だけのビンは足さない(5.3)、使用外・マスタに無い・区分不正は `excluded`(5.4)、区分の列数超過は `overflow`(5.5)、計の列は常に空(5.6)
- `forward.test.ts` / `backward.test.ts`: 各式(e〜m、q〜w)を、骨材(補正あり)・水(補正の合計)・セメント(補正なし)で手計算の期待値と比較(7、8)。練量 0 以下・容積割増なし・表面水率空欄(6.5〜6.7)。丸め位置の境界(x.5)で 0 から遠ざかる(6.1)
- `judge.test.ts`: 〔A〕〔B〕の桁(計量桁+1、6.9)、計の列は丸めた後の合計(9.3)、差の丸めと `-0`(9.4)、A=0・空欄(9.5)、骨材の個別列は判定しない(9.6)、基準ちょうど(境界)・基準 0(9.7、9.8)、差なしは合否なし(9.9)、割る数が空(6.4)
- `print-table.test.ts`: 行の並び(10.1〜10.3)、基準行の除外(10.4)、桁・書式・単位(10.5〜10.7)、骨材の結合セル(10.8)、ヘッダ(10.10)、`FORMULA_LINES` が 22 件(10.9)
- `condition.test.ts`: 出荷No の形式・範囲(1.6、1.7、1.9)、日付の範囲(1.8)、基準・桁の検証と文言(1.10、1.11)、複数の誤りが同時に返る(1.12)、`matchesShipNoRange`(3.2)
- `calculate.test.ts`: 同じ入力で同じ結果(12.3)、`failed` の条件(4.6)。`print-rows.test.ts`・`shared-rules.test.ts` も同様に単体で持つ

### 特性化テスト(12.1、12.2、12.4)
- `tests/tanniryo-characterization.test.ts`: サンプルデータ(伝票 36 件、配合 5 件、ビン 13 件)を一時 DB に入れ、サンプルの SQL から独立に組み立てた入力(`tests/` の補助。本番のリポジトリは使わない)を `calculateTicket` と印字行の組み立てに通した結果を、**`tests/tanniryo-reference.ts` が 03 §3 の式から別に作った期待値**と全伝票・全行・全列で比べる。本番の読み込み(`loadTanniryoInputs`)の出力が、その独立な入力と一致することは `tanniryo-repo.test.ts` で確認する。不一致は「伝票キー・行 ID・列」を出して失敗させる(12.4)
- 期待値の別実装は、本番コードを import せず、03 の文面だけから書く(同じ誤りを二重に持たないため)
- 手計算の固定ケース(合格・不合格・基準ちょうど・基準 0・〔A〕0・製造量空・練量 0 以下・あふれ・対象外・表面水率空・骨材計が空)を、期待値を数値で直接書いたテストとして持つ(12.2)

### Integration Tests(一時 DB)
- `tanniryo-repo.test.ts`: 出荷日の範囲(3.1)、並び(3.3)、指示値・配合計画値の取り込み(4.4)、実績なしの `readShipDateBounds`(1.2)
- `build-results.test.ts`: 0 件は `empty`(3.4)、出荷No の前方一致の絞り込み、計算できない伝票があっても他を続ける(4.6)、**実行の前後でテーブルの内容が変わらない**(11.8)
- `condition-actions.test.ts`: 正しい入力で 7 件保存(2.1)、誤りがあれば 1 件も保存しない(2.2)、範囲・基準を印字するかを保存しない(2.5)、保存後に `readHanteiKijun` が値を返す(2.4)

### UI / Page Tests
- `ConditionForm`: 初期値(1.1〜1.4)、基準 0 の注意(1.5)、誤りの項目ごとの表示(1.12)、会社名の欄が無い(2.6)
- `PrintTableView`: 結合セル、「不合格」の文字(11.3)
- `page.test.tsx`: 検索条件なしでフォームのみ、誤りの条件でフォームに誤り、正しい条件で結果と伝票数(3.5、11.1、11.6)、保存済みの基準を初期表示(1.3)
- `src/app/page.test.tsx`: 帳票の枠に `/report/tanniryo` へのリンク

### E2E(Playwright。共有 DB は終了時に画面から後始末する)
- サンプルに近い 2 伝票(合格・不合格が出る基準)を画面から登録 → 出力条件で結果を表示 → 「不合格」の文字と合格の表示を確認(11.1〜11.3)
- 基準を変えて保存 → 開き直して保存値が出る(2.1、2.4)。「結果を表示」だけでは開き直しても変わらない(2.3)
- 条件に合う伝票が無い範囲で「条件に合う出荷実績がありません。」(3.4)
- 後始末: 登録した伝票・動荷重・予定と、保存した設定値(判定基準・差の桁)を元に戻す

## Security Considerations
- 条件は検索条件(URL)で受けるため、必ずサーバーで検証してから使う(形式・範囲・数値)。SQL は既存どおりパラメータ化する
- 結果の確認は読み取りだけで、副作用が無い。保存は設定値 7 件のキーに固定し、利用者の入力をキー名に使わない
- 認証・権限・監査は現行に無く、本 spec の範囲外

## Performance & Scalability
- 範囲の読み込みは問い合わせ数が一定(出荷日の範囲に対して各 1 回)。計算は 1 伝票あたりバッチ数 × 15 列の小さな計算で、数百伝票でも画面表示に支障が無い想定。全期間・大量の条件では描画量が増えるため、結果は伝票ごとの表に分け、必要なら折りたたみで抑える(件数の上限は設けない)
