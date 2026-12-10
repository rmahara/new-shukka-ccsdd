# Design Document

## Overview
**Purpose**: 契約・計量ビン・配合の 3 マスタを、現行(FrmKeiyaku / FrmBin / FrmHaigo と HaigoHanei)と同じ入力ルール・削除の拒否・配合表単位量への反映で登録・更新・削除できるようにする。
**Users**: マスタを保守する工場の担当者と、契約・配合・ビンの選択肢と配合表単位量を使う後続の機能(shukka-flow、tanniryo-calc、report-pdf)の開発者。
**Impact**: foundation が用意した検証部品・共通画面構成・保存処理の上に、3 つの画面と配合反映の純粋ロジックを追加する。foundation の既存の公開契約は変えない。ただし `defineAction` の handler は値を返すだけで件数付きの拒否など個別のエラーを返せないため、**handler が投げる `ActionFailure` を 1 つ追加する**(後方互換の追加。foundation の tasks.md の対象外の上流の補修として、本 spec の最初のタスクで行う)。

### Goals
- 要件 1〜11 を、現行と同じ結果で満たす
- 配合反映(HaigoHanei)を画面・DB から独立した純粋関数にし、現行の挙動を特性化テストで固定する
- 他のデータで使われているマスタの削除と、使用中ビンの小数桁を減らす登録を、確認と件数付きの拒否で守る

### Non-Goals
- 出荷予定・実績・動荷重の画面と採番(shukka-flow)、単位量の計算と合否判定(tanniryo-calc)、帳票(report-pdf)
- 会社名・工場名・合否判定基準の編集画面、出荷指示配合値の入力画面(現行にもない)
- 認証・権限・監査ログ

## Boundary Commitments

### This Spec Owns
- 契約・計量ビン・配合(ヘッダと配合表単位量)の登録・更新・削除の規則と、その画面(`/master/contracts`、`/master/bins`、`/master/mixes`)
- 配合反映の純粋関数と、材料区分の名称・ビン数上限・ビン番号の上限(13)の定義
- 契約・配合の選択肢を返す読み取り関数(shukka-flow が使う)と、ビンの一覧・使用状況を返す読み取り関数(tanniryo-calc が使う)
- `bins.bin_symbol` の大文字小文字を区別しない一意制約(新しいマイグレーション)
- メニュー(`/`)から 3 画面へのリンク

### Out of Boundary
- 出荷系データ(予定・指示配合値・伝票・動荷重)の登録・採番・画面。マスタ側は**それらの有無を読み取るだけ**で、書き込まない
- 帳票の列割り当て(材料区分から列への割り当て)。材料区分ごとのビン数上限だけを定義して公開する
- 設定値の編集と保存(`settings-repo` の利用は読み取りに限らず想定しない)
- foundation の公開契約の**破壊的変更**(追加は 1 点のみ許す: `ActionFailure`。下記 Modified Files)

### Allowed Dependencies
- foundation の `src/domain/*`(Result、validation、numeric、code-match、settings/keys の `MaterialKind`)、`src/server/actions`、`src/server/db`(getDb、runInTransaction、migrate)、`src/ui`(Editor、ConfirmDialog、FieldError)
- 層の依存方向: `domain` ← (`server`, `ui`) ← `app`。`ui` は `server` と `app` を import しない(Server Action は `app` のページが props で `ui` のクライアントコンポーネントへ渡す)
- 新しい外部ライブラリは追加しない

### Revalidation Triggers
- `MaterialKind` の名称・上限、`MAX_BIN_NO` の変更 → tanniryo-calc(列割り当て)、report-pdf
- `applyMix` の入出力の型、配合表単位量の文字列表現(桁)の変更 → tanniryo-calc、report-pdf
- `contracts-repo` / `mixes-repo` / `bins-repo` の読み取り関数の戻り値の形の変更 → shukka-flow、tanniryo-calc
- `bins` / `mix_bin_amounts` の列・制約の変更(新しいマイグレーション) → 上記すべてと foundation のスキーマテスト
- 削除ガードの検索対象テーブル(`shipment_*`、`plan_instructed_amounts`、`batch_records`)の列名変更 → master-data(本 spec)の再検証

## Architecture

### Existing Architecture Analysis
foundation は 層(domain / server / ui / app)と ESLint の import 規則、`defineAction`(同期 handler・`BEGIN IMMEDIATE`・Result)、`Editor`(一覧+入力欄+確認+通知)を提供済み。リポジトリは `src/server/db/<feature>-repo.ts` の同期関数(`(db, ...)`)、画面は `src/app/<group>/<screen>/` が規約。Server Action の置き場は未確定だったため、本 spec で `src/app/master/<screen>/actions.ts`(`'use server'` の薄い入口)に決める。

### Architecture Pattern & Boundary Map
```mermaid
graph TB
    Page[App page server component] --> Repo[Repo read functions]
    Page --> Editor[UI editor client component]
    Editor --> Domain[Domain rules and applyMix]
    Editor --> ActionEntry[App actions use server]
    ActionEntry --> Service[Server master actions]
    Service --> Domain
    Service --> Repo
    Service --> Define[defineAction foundation]
    Repo --> Db[Foundation db]
```
- **Selected pattern**: 画面ごとの縦割り(契約・ビン・配合)。共通の土台は foundation にあり、汎用 CRUD 基盤は作らない
- **Domain boundaries**: 規則(検証・反映・文言)は domain、SQL は repo、トランザクションと結果の変換は `server/master`、画面の組み立ては ui と app
- **Existing patterns preserved**: Result を返す Action、同期の repo 関数、固定メッセージ、`Editor` の `onRegister`/`onDelete` の契約
- **Steering compliance**: 現行再現が最優先、Decimal 経由の演算、`any` 禁止、層規則

### Technology Stack
| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Frontend | Next.js 16.5.1 App Router / React 19.3.1 | 3 画面(Server Component のページ+クライアントのエディタ) | 追加依存なし |
| Backend | Server Actions + `defineAction`(foundation) | 登録・削除 | 追加依存なし |
| Data | SQLite(better-sqlite3 13.2.0、STRICT) | 3 マスタの保存、新マイグレーション 1 本 | 追加依存なし |
| Validation / Numeric | zod 4.6.7、decimal.js(`@/domain/numeric/decimal` 経由) | 検証と配合反映の演算 | 追加依存なし |

## File Structure Plan

### Directory Structure
```
migrations/
└── 202612100001_bins_symbol_unique.sql      # bin_symbol の大文字小文字無視の一意制約(部分インデックス)
src/
├── domain/master/
│   ├── material-kind.ts      # 材料区分の名称・ビン数上限・表示ラベル(混和材/混和剤を区別)、MAX_BIN_NO
│   ├── messages.ts           # 3 マスタの固定文言(エラー・拒否・警告・確認)
│   ├── contract.ts           # 契約の入力型 ContractInput、zod スキーマ、ContractRow 型(ui が使う行の型はすべて domain に置く)
│   ├── bin.ts                # ビンの入力型、zod スキーマ、ビン固有の検査(ビン数上限・使用中の桁減らし判定の純粋部分)
│   ├── mix-header.ts         # 配合ヘッダの入力型・zod スキーマ(容積割増・細骨材率)
│   ├── mix-rows.ts           # validateMixRows(ビンごとの単位量・比率の検証。保存済みの値を考慮)
│   ├── mix-apply.ts          # applyMix: 配合反映(HaigoHanei)の純粋関数
│   └── mix-reflect-check.ts  # checkReflected / isUnchangedFromStored(登録時の「反映済み」判定)
├── server/db/
│   ├── contracts-repo.ts     # 契約の一覧・取得・追加・更新・削除、使用件数(予定・伝票)、選択肢
│   ├── bins-repo.ts          # ビンの一覧・取得・追加・更新・削除、区分内ビン数、使用状況(配合表単位量・動荷重)
│   └── mixes-repo.ts         # 配合ヘッダ+配合表単位量の一覧・取得・保存・削除、使用件数、選択肢
├── server/master/
│   ├── contract-actions.ts   # defineAction で registerContract / deleteContract を定義(handler と保護)
│   ├── bin-actions.ts        # registerBin(2 段階の確認を含む)/ deleteBin
│   └── mix-actions.ts        # registerMix / deleteMix
├── ui/master/
│   ├── ContractEditor.tsx    # Editor を使う契約画面のクライアントコンポーネント(+ .module.css)
│   ├── BinEditor.tsx         # ビン画面(桁減らしの確認ダイアログを含む)
│   ├── MixEditor.tsx         # 配合画面(ビンごとの表、反映ボタン、反映の確認)
│   └── MixAmountsTable.tsx   # 配合のビンごとの表(単位量・比率・配合表単位量)。MixEditor の小部品
└── app/
    ├── page.tsx              # (変更)メニューのマスタ項目を 3 画面へのリンクにする
    └── master/
        ├── contracts/{page.tsx, actions.ts}   # page: repo から読み取り→ContractEditor。actions: 'use server' の入口
        ├── bins/{page.tsx, actions.ts}
        └── mixes/{page.tsx, actions.ts}
e2e/
└── master-data.spec.ts       # 実ブラウザの通し確認(ビン→配合の登録、反映、確認ダイアログ、キー操作)
```
各画面は同じパターン(ページ=読み取りと props の受け渡し、`ui/master/*Editor`=画面状態、`app/master/*/actions.ts`=入口)で、契約を基準に、ビン・配合が同じ構造に従う。

### Modified Files
- `src/server/actions/classify-error.ts` — **追加のみ**: `ActionFailure`(後述)と `classifyError` の分岐を追加。既存の分類・文言・署名は変えない。`define-action.test.ts`(または `classify-error` のテスト)に追加ケース
- `src/app/page.tsx` — マスタ項目を 3 画面へのリンクにする(出荷・帳票は変更しない)
- `src/server/db/seed/`(必要な場合のみ)— 比率なしビンに入力単位量がある混在ケースは、シードではなくテストの入力で用意する(シードの件数は変更しない)
- `tests/shared-messages.test.ts` — 変更しない(ui 側に固定文言を複製しない。ui は domain の文言を使う)

## System Flows

### 配合の登録(Requirement 8、9)
```mermaid
sequenceDiagram
    participant U as User
    participant M as MixEditor
    participant D as Domain applyMix
    participant A as registerMix
    participant R as mixes repo
    U->>M: 単位量と比率を入力
    U->>M: 反映を押す
    M->>D: applyMix with bins and inputs
    D-->>M: 配合表単位量 または 比率エラー
    M-->>U: 変わる行があれば確認(既定は いいえ)
    U->>M: 登録を押す
    M->>A: FormData header and rows
    A->>A: 検証 → 反映の再計算 → 一致確認 → 使用中配合の空欄化検査
    A->>R: ヘッダ保存 と ビン行の入れ替え(全体で 1 回)
    R-->>A: 成功 または 失敗で全体を取り消し
    A-->>M: Result
```
サーバーは画面の状態を持たず、**送られた入力値から配合表単位量を再計算して一致を確認**する(Design Decisions: research.md)。

### ビンの小数桁を減らす登録(Requirement 4)
```mermaid
stateDiagram-v2
    [*] --> Submit: 登録を押す
    Submit --> Saved: 使用中でない、または桁を減らさない
    Submit --> NeedConfirm: 使用中で桁を減らす
    NeedConfirm --> Resubmit: 警告に同意
    NeedConfirm --> Declined: 警告に同意しない
    Resubmit --> Saved
    Declined --> [*]: 保存せず小数桁の項目にエラー
    Saved --> [*]
```
サーバーは確認済みの印があっても使用状況を再確認する。印は警告の確認だけを省く。

## Requirements Traceability
| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1, 1.2, 1.6 | 契約の検証・保存 | `domain/master/contract.ts`、`contract-actions.ts`、`ContractEditor` | `contractSchema`、`registerContract` | — |
| 1.3, 1.4, 1.5 | 契約の重複・同時登録・キー固定 | `contracts-repo.ts`(追加時の存在確認を handler 内で実行)、`Editor` のキー固定 | `insertContract` | — |
| 2.1〜2.4 | 契約の削除ガード | `contracts-repo.countContractUsage`、`contract-actions.ts` | `deleteContract` | — |
| 3.1〜3.4, 3.7〜3.10 | ビンの検証・重複・キー固定・既定・区分名 | `domain/master/bin.ts`、`material-kind.ts`、`bins-repo.ts`、`BinEditor`、新マイグレーション | `binSchema`、`registerBin` | — |
| 3.5, 3.6 | 区分内のビン数上限(未使用も数える) | `bins-repo.countBinsOfKind`、`bin.ts` | `checkKindLimit` | — |
| 4.1〜4.4 | 桁を減らす警告と 2 段階登録 | `bins-repo.findBinUsage`、`bin-actions.ts`、`BinEditor` | `registerBin`(`needs_confirmation`) | ビンの小数桁を減らす登録 |
| 5.1〜5.3 | ビンの削除ガード | `bins-repo.findBinUsage`、`bin-actions.ts` | `deleteBin` | — |
| 6.1〜6.7 | 配合ヘッダの検証・初期値・重複・キー固定 | `domain/master/mix-header.ts`、`mix-actions.ts`、`MixEditor` | `mixHeaderSchema`、`registerMix` | — |
| 7.1〜7.5 | ビンごとの単位量・比率の入力と検証 | `domain/master/mix-rows.ts`、`MixAmountsTable`、`mixes-repo.loadMixDetail` | `validateMixRows` | — |
| 8.1〜8.10 | 配合反映と確認 | `domain/master/mix-apply.ts`、`MixEditor` | `applyMix` | 配合の登録 |
| 9.1〜9.9 | 配合の登録(反映済み確認・全体保存) | `mix-reflect-check.ts`、`mix-actions.ts`、`mixes-repo.saveMix` | `checkReflected`、`registerMix` | 配合の登録 |
| 10.1〜10.4 | 配合の削除 | `mixes-repo.countMixUsage`、`mix-actions.ts` | `deleteMix` | — |
| 11.1〜11.5 | 共通操作・同時利用・桁の表示 | foundation の `Editor`、`formatDecimal`/`displayDigits`、各 `*-actions.ts` の `revalidate` | `Editor` props | — |

## Components and Interfaces
| Component | Layer | Intent | Req | Key Dependencies | Contracts |
|-----------|-------|--------|-----|------------------|-----------|
| `material-kind.ts` | domain | 区分の名称・上限・ビン番号上限 | 3.2, 3.5, 3.10 | settings/keys (P0) | State |
| `mix-apply.ts` | domain | 配合反映(純粋関数) | 8.1〜8.8 | numeric (P0) | Service |
| `mix-rows.ts` / `mix-reflect-check.ts` | domain | 行の検証、反映済み判定 | 7, 9.4〜9.6 | validation, mix-apply (P0) | Service |
| `*-repo.ts` | server/db | SQL と使用状況 | 1〜3, 5, 6, 9, 10 | Db (P0) | Service |
| `*-actions.ts` | server/master | 検証→検査→保存→Result | 1〜6, 9, 10 | defineAction, repo, domain (P0) | Service |
| `*Editor.tsx` | ui | 画面状態、確認、事前検証 | 4, 6〜8, 11 | Editor, domain (P0) | State |

### Domain

#### `material-kind.ts`
```ts
export type MaterialKind = 1 | 2 | 3 | 4 | 5 | 6; // settings/keys から再公開
export const MAX_BIN_NO = 13;
export const MATERIAL_KINDS: readonly { readonly kind: MaterialKind; readonly name: string; readonly label: string; readonly maxBins: number }[];
export function materialName(kind: MaterialKind): string;   // 'セメント' '混和材' '水' '細骨材' '粗骨材' '混和剤'
export function materialLabel(kind: MaterialKind): string;  // 画面の表示。混和材は '混和材(粉体)'、混和剤は '混和剤(液体)'
export function maxBinsOf(kind: MaterialKind): number;      // 1,2,1,3,3,3
export function isMaterialKind(n: number): n is MaterialKind;
```
- 名称は選択肢と一覧で `label` を使い、エラー文では `name` を使う(要件 3.10)。区分は 1〜6 の順に並べる。

#### `mix-apply.ts`(配合反映。HN-01〜08)
```ts
export interface MixApplyBin {
  readonly binNo: number;
  readonly materialKind: MaterialKind;
  readonly weighDecimals: number;            // ビンの小数桁(0〜4)
  readonly ratio: DecimalText | null;        // 比率(%)。null は比率なし
  readonly inputAmount: DecimalText | null;  // 入力単位量
}
export type MixApplyOutput = ReadonlyMap<number, DecimalText | null>; // binNo → 配合表単位量(null は空欄)
export function applyMix(bins: readonly MixApplyBin[]): Result<MixApplyOutput>;
```
- 全ビンの `inputAmount` が null なら、全ビン null の `ok`(8.2)。
- 材料区分ごとに(1〜6 の順)処理する。**比率あり** = `ratio !== null` かつ 0 より大きい(比率が 0 以下で渡された場合は比率なし扱い)。
  - 比率なしの区分: 各ビンの入力単位量をそのまま結果にする(8.3)。
  - 比率ありで、その区分の入力単位量がすべて空欄: 全ビン null、比率合計は見ない(8.4)。
  - 比率ありで入力単位量あり: 比率合計(0 より大きい比率のみ)が 100 でなければエラー(8.5)。`fieldErrors` のキーは `ratioTotal.<区分番号>`、文言は「〇〇の比率の合計が 100 になっていません(合計 x)。比率を直してください。」。**全区分を検査して全エラーを返す**(`ok` を返すのは全区分が通ったときだけ)。
  - 合計が 100: 総量 = 区分内の全ビンの入力単位量の合計(比率なしのビンの値も含む)。比率ありのビンをビン番号順に処理し、最後以外は `roundTo(総量 × 比率 ÷ 100, ビンの小数桁)`、最後は `総量 − それまでの割当合計`(丸めない)。比率なしのビンの結果は null(8.6、8.7)。
- 文字列表現: 丸めたビンは `toDecimalText(値, ビンの小数桁)`(固定桁)。最後のビンは `toDecimalText(値, max(ビンの小数桁, 値の実際の小数桁))`(8.8: 100.3 を 50:50 → `50.2` と `50.1`)。完全手入力の区分は入力単位量の文字列をそのまま使う。
- **Preconditions**: `bins` のビン番号は一意。**Postconditions**: `ok` のとき全 `binNo` がキーに含まれる。DB・React・Next.js に依存しない。

#### `mix-rows.ts`・`mix-reflect-check.ts`
```ts
export interface MixRowInput { readonly binNo: number; readonly inputAmount: string; readonly ratio: string; readonly unitAmount: string } // フォームの文字列(空は '')
export interface MixRowStored { readonly binNo: number; readonly inputAmount: DecimalText | null; readonly ratio: DecimalText | null; readonly unitAmount: DecimalText | null }
export interface MixBinInfo { readonly binNo: number; readonly materialKind: MaterialKind; readonly weighDecimals: number; readonly isActive: boolean }
export interface ValidMixRow { readonly binNo: number; readonly inputAmount: DecimalText | null; readonly ratio: DecimalText | null; readonly unitAmount: DecimalText | null }

export function validateMixRows(bins: readonly MixBinInfo[], stored: readonly MixRowStored[], rows: readonly MixRowInput[]): Result<readonly ValidMixRow[]>;
export function checkReflected(bins: readonly MixBinInfo[], stored: readonly MixRowStored[], rows: readonly ValidMixRow[]): Result<null>;
export function isUnchangedFromStored(stored: readonly MixRowStored[], rows: readonly ValidMixRow[]): boolean;
```
- `validateMixRows`: 単位量は `decimalText({intDigits:5, fracDigits: ビンの小数桁, required:false, unchangedFrom: 保存値})`、比率は `decimalText({intDigits:3, fracDigits:1, required:false, exclusiveMin:'0'})` かつ 100 以下。使用中でないビンの行(未使用ビン)は無視しない(HG-08 のとおり登録時に取り除くため、行は受け取るが検査対象外)。`fieldErrors` のキーは `<binNo>.inputAmount` / `<binNo>.ratio`(7.5)。
- `checkReflected`: `applyMix` を実行し、全ビンについて送られた `unitAmount` と数値として等しいか(null 同士は等しい)を確認する。`applyMix` のエラーはそのまま返す。不一致は `ok` ではなく `validation` エラー(キー `reflect`、文言は 9.4)。**保存済みから変わっていない(`isUnchangedFromStored` が true)場合は一致確認を省く**(9.6)。

### 型の置き場所(層規則)
`ui` は `server` / `app` / DB を import できないため、画面の props が使う型 `ContractRow`・`BinRow`・`MixHeaderRow`・`MixRowStored`・`BinRegisterOutcome`・`MixRegisterOutcome` は **`domain/master` に定義する**(`contract.ts`、`bin.ts`、`mix-header.ts`、`mix-rows.ts`)。下記の repo と actions の記述中の同名の型は、domain からの import を指す。

### Server

#### リポジトリ(`src/server/db/*-repo.ts`。すべて `(db: Db, ...)` の同期関数)
```ts
// contracts-repo.ts
export interface ContractRow { contractCode: string; contractorName: string | null; siteName: string | null; siteAddress: string | null; phone: string | null; remarks: string | null }
export function listContracts(db: Db): readonly ContractRow[];           // 契約コード順
export function listContractOptions(db: Db): readonly { code: string; label: string }[]; // shukka-flow 向け(label は 現場名)
export function findContract(db: Db, code: string): ContractRow | undefined;
export function insertContract(db: Db, row: ContractRow): void;
export function updateContract(db: Db, row: ContractRow): number;        // 更新件数(0 = 対象なし)
export function deleteContract(db: Db, code: string): number;
export function countContractUsage(db: Db, code: string): { tickets: number; plans: number };

// bins-repo.ts
export interface BinRow { binNo: number; materialKind: MaterialKind; materialName: string | null; weighDecimals: number; isActive: boolean; binSymbol: string | null }
export function listBins(db: Db): readonly BinRow[];                     // ビン番号順
export function findBin(db: Db, binNo: number): BinRow | undefined;
export function insertBin(db: Db, row: BinRow): void;
export function updateBin(db: Db, row: BinRow): number;
export function deleteBin(db: Db, binNo: number): number;
export function countBinsOfKind(db: Db, kind: MaterialKind, exceptBinNo: number | null): number; // 未使用も数える
export function findBinSymbolOwner(db: Db, symbol: string): number | null;                       // 大文字小文字無視。ビン番号
export function findBinUsage(db: Db, binNo: number): { mixRows: number; batchRows: number };

// mixes-repo.ts
export interface MixHeaderRow { mixNo: string; nominalName: string | null; nominalStrength: number | null; slumpCm: number | null; maxAggregateMm: number | null; cementType: string | null; volumeFactor: DecimalText | null; fineAggregateRatio: DecimalText | null; remarks: string | null }
export interface MixDetail { header: MixHeaderRow; rows: readonly MixRowStored[] }
export function listMixes(db: Db): readonly MixHeaderRow[];
export function listMixOptions(db: Db): readonly { code: string; label: string }[]; // shukka-flow 向け(label は 呼び方)
export function loadMixDetail(db: Db, mixNo: string): MixDetail | undefined;
export function listMixDetails(db: Db): ReadonlyMap<string, readonly MixRowStored[]>; // 画面の一覧に使う
export function saveMix(db: Db, header: MixHeaderRow, rows: readonly ValidMixRow[], mode: 'new' | 'update'): number; // 更新は更新件数。ビン行は削除→挿入
export function deleteMix(db: Db, mixNo: string): void;                   // ビン行→ヘッダの順
export function countMixUsage(db: Db, mixNo: string): { tickets: number; plans: number; amountRows: number };
export function hasMixUsageByTickets(db: Db, mixNo: string): boolean;     // HG-10 の判定用
```
- 取り出した小数列は TEXT のまま `DecimalText` として扱う。数値の比較が要る箇所は `CAST(... AS NUMERIC)`。検索対象のテーブル/列は `shipment_plans`、`shipment_tickets`(`contract_code`/`mix_no`)、`mix_bin_amounts.bin_no`、`batch_records.bin_no`(読み取りのみ)。
- **Invariants**: repo は検証・文言・トランザクションの開始を持たない(呼び出し側の handler が `tx` を渡す)。

#### アクション(`src/server/master/*-actions.ts`)
```ts
// foundation 追加(classify-error.ts): 件数付きの拒否など、handler が個別の AppError を返すための例外
export class ActionFailure extends Error { constructor(readonly appError: AppError) }
// classifyError: ActionFailure は appError をそのまま返す(shouldLog: false)。name での判定も併用する(NotFoundError と同じ)
export const contractActions: { register: (fd: FormData) => Promise<Result<ContractRow>>; remove: (fd: FormData) => Promise<Result<null>> };
export const binActions: { register: (fd: FormData) => Promise<Result<BinRegisterOutcome>>; remove: (fd: FormData) => Promise<Result<null>> };
export const mixActions: { register: (fd: FormData) => Promise<Result<MixRegisterOutcome>>; remove: (fd: FormData) => Promise<Result<null>> };
export type BinRegisterOutcome = { status: 'saved'; row: BinRow } | { status: 'needs_confirmation'; message: string };
```
- すべて `defineAction({ name, schema, handler, revalidate: ['/master/<screen>'] })`。handler は**成功時は値を返し、失敗は `ActionFailure` を投げる**(handler が値以外を返す契約はない)。`ActionFailure` の失敗は書き込み前に投げ、投げた時点でトランザクションが取り消される。FormData のフィールドは各 domain のスキーマのキーと同名で、配合の行は `rows`(JSON 文字列)で渡し、zod の `preprocess` で解釈する。
- **handler(`tx` は `runInTransaction` の中の接続)の順序**: (1) 書き込み前の検査(存在・重複・上限・使用状況)をすべて行い、(2) 検査が通ってから書き込む。検査の失敗は書き込み前に `ActionFailure` を投げる。確認と書き込みは同じ `BEGIN IMMEDIATE` の中にあり、他の利用者が間に割り込めない(1.4、2.3)。
- 契約: 新規は存在すれば conflict(1.3、1.4)。更新は 0 件なら `NotFoundError`(11.3)。削除は件数を取り、実績(tickets)>0 なら実績の件数を、そうでなく予定(plans)>0 なら予定の件数を示して `reference` で拒否(2.2)。
- ビン: 検査の順は ビン番号の重複(新規)→ ビン記号の重複 → 区分内のビン数 → 桁減らし(`findBinUsage` の合計 > 0 かつ新しい桁 < 現在の桁、確認済みの印がなければ `needs_confirmation` を返して保存しない)(3.4〜3.8、4.1〜4.4)。削除は `findBinUsage` で配合表単位量と動荷重の件数を示して拒否(5.2)。
- 配合: ヘッダを `mixHeaderSchema`、行を `validateMixRows`(ビン一覧と保存済みの行を repo から読む)で検証 → `checkReflected` → HG-10(`hasMixUsageByTickets` が真で、保存済みの配合表単位量が非 null のビンの結果が null になる行があれば拒否)→ `saveMix`。削除は `countMixUsage` の予定・伝票の件数を示して拒否(10.2)。
- 検証エラー(`validation`)・存在確認(`conflict`/`not_found`)・使用中の拒否(`reference`)の文言は `domain/master/messages.ts`(現行の趣旨。件数と案内を含む)。`defineAction` の既定文言を上書きする必要がある場合は `messages` で渡す。

### UI(`src/ui/master/*Editor.tsx`、すべて `'use client'`)
```ts
export interface ContractEditorProps {
  readonly rows: readonly ContractRow[];
  readonly register: (fd: FormData) => Promise<Result<ContractRow>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}
// BinEditor は rows: BinRow[] と register/remove。MixEditor は rows: MixHeaderRow[]、details: Record<string, readonly MixRowStored[]>、bins: readonly BinRow[](使用中のビンの一覧用)、register/remove
```
- `Editor` の `onRegister` で、(1) 入力を domain の検証(契約・ビンの schema、配合の `validateMixRows`)にかけて、誤りがあれば `Result` の `validation` を返して送信しない(foundation 5.12 の方針)、(2) FormData を組み、(3) props の `register` を呼んで Result を返す。クライアントはサーバーの結果を最終とする。
- `BinEditor`: `register` が `needs_confirmation` を返したら、`ConfirmDialog`(既定「いいえ」、`open` プロパティで切り替え)で確認する。同意したら確認済みの印を付けて再送信し、同意しなければ `validation`(キー `weighDecimals`、文言は「小数桁を減らす変更は確認されなかったため、保存していません。」)を解決値として返す。
- `MixEditor`: `renderFields` で配合ヘッダの項目と `MixAmountsTable`(使用中のビンの行。単位量・比率は入力、配合表単位量は読み取り専用)を描く。「反映」ボタンは `applyMix` を呼び、変わる行(表示中の値とも入力単位量とも異なる行)があれば確認し(最大 3 行・超えると「など」)、同意したときだけ配合表単位量を更新し、同意しなければ変更しない(8.9、8.10)。反映の結果が比率エラーなら、区分ごとのエラーを表の上に表示する。
- 数値の表示桁は `displayDigits(ビンの小数桁, 保存値)`、保存値は丸めない(11.5)。ビンの区分は `materialLabel` で表示する(3.10)。

## Data Models

### Domain Model
- **契約**: キー=契約コード。施工者名・現場名は必須(任意の列は DB では NULL 可だが、画面検証で必須にする)。
- **ビン**: キー=ビン番号(1〜13)。属性=材料区分(1〜6)、材料名、小数桁(0〜4)、使用の有無、ビン記号(大文字小文字無視で一意)。**区分ごとのビン数は上限(1,2,1,3,3,3)以内**(合計が 13)。
- **配合**: キー=配合番号。属性=呼び方・強度・スランプ・寸法・セメントの種類・容積割増・細骨材率・備考。**配合表単位量**(配合×ビン)=入力単位量・比率・配合表単位量。
- 不変条件: 配合表単位量の行は、いずれかの値があるビンだけ存在する。未使用のビンの行は登録のたびに取り除かれる。

### Physical Data Model
```sql
-- 202612100001_bins_symbol_unique.sql(foundation のスキーマに追加。既存の表は変更しない)
CREATE UNIQUE INDEX ux_bins_bin_symbol_nocase
  ON bins (lower(bin_symbol))
  WHERE bin_symbol IS NOT NULL;
```
- 既存のシード(G1〜G3、S1〜S3、W1、C1、F1、F2、AE1〜AE3)は重複しないため適用できる。重複時は DB が UNIQUE で拒否し、`mapDbError` が conflict にする(画面では事前検査の文言を出すので通常は到達しない)。
- 列名・NOT NULL を固定している foundation の `schema-masters.test.ts` は、インデックスの追加では壊れない。インデックスの存在確認のテストを追加する。

### Data Contracts & Integration
- **shukka-flow への契約**: `listContractOptions`、`listMixOptions`、`findContract`、`loadMixDetail`。契約・配合の削除ガードは、shukka-flow が作る `shipment_*` のデータの有無を見て動く(shukka-flow はこの関数の戻り値の形を変えない)。
- **tanniryo-calc への契約**: `listBins`、`MATERIAL_KINDS`(`maxBins`)、`loadMixDetail` の `unitAmount`。配合表単位量は `unit_amount` が帳票・設定値計算の入力になる。
- FormData: 配合の `rows` は `[{binNo, inputAmount, ratio, unitAmount}]`(文字列、空は '')の JSON。

## Error Handling
- **ユーザーエラー**: 入力の誤りは `validation`(項目別)。重複は `conflict`。使用中の削除の拒否は `reference`(件数付き)。対象がないのは `not_found`。桁を減らす警告は `needs_confirmation`(エラーではなく確認)。
- **システムエラー**: foundation の `defineAction` の分類(busy・unavailable・unexpected)に従う。書き込みの途中で失敗した場合は全体を取り消す(9.8、9.9)。
- **想定しない状態**: 検査の後で DB の制約に当たった場合(UNIQUE・FK)は `mapDbError` の分類で汎用の文言になる。

## Testing Strategy
foundation の方針(80% 以上、AAA、実 DB は一時ファイル)に従う。

### Unit Tests(domain)
- `mix-apply.test.ts`(特性化): シードの A04163(細骨材 843 を 40/35/25 → 337/295/211、粗骨材 984 を 55/45 → 541/443)、A05301(粗骨材 1 ビンで比率なし)、B02418(混和材のみの区分)、A02418(比率すべて null で手入力)、A01808(比率なしの細骨材 500/380 の完全手入力)。8.2(全空欄)、8.4(入力単位量が区分内すべて空欄)、8.5(合計が 100 でない。比率が空欄のビンは 0 扱い、複数区分で全エラーを返す)、**8.7(比率あり区分に比率なしビンの入力単位量が混ざると、総量に含まれ、そのビンは null)**、**8.8(100.3 を 50:50 → 50.2 と 50.1)**、端数が最後のビンで調整されること
- `mix-rows.test.ts`: 7.3(整数 5 桁、ビンの小数桁、`unchangedFrom` で表示桁まで)、7.4(0 超〜100、小数 1 桁)、7.5(ビンと項目のキー)
- `mix-reflect-check.test.ts`: 9.4(未反映・反映後に変更で不一致)、9.5(入力・結果とも全空欄で通る)、9.6(保存済みと同一なら再計算の不一致を許す)
- `contract.test.ts` / `bin.test.ts` / `mix-header.test.ts` / `material-kind.test.ts`: 1.1(各項目の桁・形式、電話は半角数字とハイフン)、3.1〜3.3(ビン番号 1〜13、ビン記号 1〜5 文字)、3.10(混和材と混和剤のラベルが別)、6.2〜6.4(容積割増・細骨材率の範囲、初期値 1.015)

### Integration Tests(server/db と actions。一時 DB、`applyMigrations`)
- repo: 契約・ビン・配合の保存と取り出しで小数列の桁が変わらないこと(11.5 の前提)、`ux_bins_bin_symbol_nocase`(大文字小文字違いの重複を拒否、NULL は複数可)、`countBinsOfKind` が未使用ビンを数えること(3.6)
- `contract-actions`: 1.3(重複)、**1.4(同じコードの新規登録を 2 つの接続から行い、1 件だけ成功)**、2.1〜2.4(実績の件数を優先する拒否、予定のみの拒否、使われていないものの削除)、11.3(更新対象が削除済み)
- `bin-actions`: 3.4(記号の重複)、3.5・3.6(上限に達した区分、未使用ビンも数える、自分自身は数えない)、3.8、4.1〜4.4(使用中の桁減らしは `needs_confirmation`、印付きの再送信で小数桁だけ更新し既存の配合表単位量と動荷重は不変、未使用ビンは警告なし)、5.2(配合表単位量・動荷重の件数付き拒否)
- `mix-actions`: 6.5(重複)、9.1〜9.3(ビン行の入れ替え、全空欄の行を取り除く、未使用ビンの行を取り除く)、9.4・9.5・9.6、9.7(実績で使われている配合で保存済みの配合表単位量を空欄にする行を拒否)、**9.8・9.9(ビン行の挿入で失敗させたとき、ヘッダも含め保存前の状態のまま)**、10.2・10.3(件数付き拒否、全体削除)
- シードを投入した DB で、使用中の契約・配合・ビンの削除が拒否されること(シードの予定・伝票・動荷重を使う)

### UI Tests(ui プロジェクト、happy-dom)
- `ContractEditor` / `BinEditor` / `MixEditor`: 事前検証でサーバーを呼ばずに項目エラーが出る(foundation 5.12 の方針)、`BinEditor` の確認ダイアログ(既定「いいえ」、同意で再送信、拒否で小数桁の項目にエラー)、`MixEditor` の反映ボタン(変わる行の確認、最大 3 行と「など」、同意しない場合は変更なし、比率エラーの区分別表示)、配合表単位量が読み取り専用であること

### E2E(Playwright、`e2e/master-data.spec.ts`。実ブラウザ・実 DB)
- ビンを数件登録 → 配合を登録(反映ボタン → 確認 → 登録)→ 一覧で再表示 → 再度開いて変更なしで登録できる(9.6)→ 配合の削除。**画面での検証 → サーバーでの再検証 → 成功後の一覧再取得を通しで確認**(foundation からの引き継ぎ foundation の 5.12/7.12)
- **ConfirmDialog の実ブラウザ確認**(foundation からの引き継ぎ): Esc を連続で押しても確認状態と実際の表示が食い違わないこと、閉じた後に呼び出し元の要素へフォーカスが戻ること、ダイアログ表示中に Tab でダイアログの外へ出ないこと
- 同時利用: 2 つのブラウザコンテキストから同じ契約コードを新規登録して、1 件だけ成功すること(1.4、11.4)

## Security Considerations
- 入力はクライアントとサーバーの両方で検証し、サーバーの結果を最終とする(foundation 5.12 の方針)。SQL はすべて束縛パラメータを使う。エラー文に内部情報(SQL・パス)を含めない(foundation の固定文言)。認証・権限は範囲外(foundation と同じ)。

## Performance & Scalability
- 3 マスタは最大でも数百行で、一覧は全件を Server Component で読み取る。ページングや仮想化は行わない。配合の登録は 1 回の保存(`BEGIN IMMEDIATE`)で完結する。

## Migration Strategy
- 新しいマイグレーション `202612100001_bins_symbol_unique.sql` を追加する。起動時に foundation の仕組み(`applyMigrations`)が自動で適用する。既存データに大文字小文字違いのビン記号の重複がある保存先では、適用が失敗して起動が止まるため、`db:migrate` の失敗メッセージで重複するビン記号を確認して修正する(現行のサンプルには重複がない)。
