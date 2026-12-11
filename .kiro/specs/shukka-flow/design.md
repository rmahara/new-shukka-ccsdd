# Design Document: shukka-flow

## Overview
**Purpose**: 出荷の中核である「出荷予定 → 出荷実績(伝票)→ 動荷重」の登録・更新・削除と、出荷No-枝番・伝票No・当日伝票累計台数・バッチ数・当日累計バッチ数の採番を、現行(FrmYotei / FrmJisseki / FrmDokaju)と同じ入力ルール・削除ガードで提供する。
**Users**: 工場の出荷担当者が、予定の登録、伝票の発行、バッチごとの計量記録の登録に使う。後続の tanniryo-calc と report-pdf が、保存されたキーと値を参照する。
**Impact**: 画面は 3 つ(予定・実績・動荷重)を追加し、トップのメニューの「出荷」を有効にする。DB のスキーマは変えない(foundation の出荷系 4 表をそのまま使う)。共通 `Editor` に、登録結果から通知文言を作れる追加の機能を 1 つ足す。

### Goals
- 3 画面の入力ルール・削除の拒否・並び順を、現行と同じ結果にする
- 採番の規則を、UI と DB に依存しない純粋関数にする。保存は `BEGIN IMMEDIATE` の中で番号を読み直し、同時登録でも重複・欠落させない
- 食い違うバッチ単位の値を作らない

### Non-Goals
- 単位量の計算・合否判定・出力条件(tanniryo-calc)、帳票と「納入書」ボタン(report-pdf)、指示配合値の入力画面
- 認証・権限・監査ログ、旧 DB からの移行
- 予定数量と伝票の製造量・バッチの練量の突き合わせ(現行にない)

## Boundary Commitments

### This Spec Owns
- 予定・伝票・バッチの登録・更新・削除と、その画面(`/shukka/plans`、`/shukka/tickets`、`/shukka/batches`)
- キーの型と表示形式(`PlanKey` / `TicketKey` / `BatchKey`、`001-01`)、次の番号を決める規則(`nextPlanNumber`、`nextSequence`)
- 出荷系 4 表への書き込み(`shipment_plans`、`plan_instructed_amounts`(予定の削除時の削除のみ)、`shipment_tickets`、`batch_records`)と、その読み取りの問い合わせ
- 親子の削除ガード(予定→伝票、伝票→バッチ)と、その文言
- バッチ単位の値(当日累計バッチ数・計量時刻・練量)を全ビン行に同じ値で保存する規則

### Out of Boundary
- 契約・配合・ビンの登録と、それらの削除ガード(Master Data。使用件数は Master Data が `shipment_*` と `batch_records` を数える)
- 単位量の計算、合否判定、帳票、納入書ボタンと、その未選択メッセージ(tanniryo-calc、report-pdf)
- 出荷指示配合値の入力(現行にもない。予定の削除で消すだけ)
- foundation の共通機能の作り替え(追加は `Editor` の通知文言の 1 点のみ)

### Allowed Dependencies
- foundation: `createAction` / `defineAction`、`ActionFailure` / `NotFoundError`、`runInTransaction`、`fields`(`dateText`、`timeText`、`decimalText`、`requiredText`、`optionalText`)、`checkCodeSelection` / `CodeComboField`、`Editor` 系、`displayDigits` / `formatDecimal`、`Result` 型
- master-data: `listContractOptions`、`listMixOptions`、`listBins`(読み取りのみ)、`BinRow`(`materialKind`、`weighDecimals`、`isActive`)、`MaterialKind` 型(`src/domain/master/material-kind.ts`)
- 層の規則: `domain` ← (`server`, `ui`) ← `app`。`domain/shukka` は DB・React・Next.js を import しない。decimal.js は `domain/numeric/decimal.ts` 経由のみ

### Revalidation Triggers
- キーの形(`PlanKey` など)、表示形式(`001-01`)、採番の規則(再利用を含む)の変更 → tanniryo-calc、report-pdf を再確認
- バッチ単位の値の保存規則(全行同値、読み取りは最小ビン番号の行)の変更 → tanniryo-calc を再確認
- 出荷系 4 表のスキーマ変更、`batch_records` / `shipment_*` の使われ方の変更 → master-data の使用件数・削除ガードを再確認
- 共通 `Editor` / `useEditorState` の変更 → master-data の 3 画面と、この spec の 3 画面を再確認

## Architecture

### Existing Architecture Analysis
- master-data が確立した 4 層の形を踏襲する: `domain/<area>`(純粋な検証・規則)、`server/db/*-repo.ts`(SQL)、`server/<area>/*-actions.ts`(`createXActions(deps)` + 既定の実体)、`ui/<area>`(`'use client'`)、`app/<area>/<screen>/`(`page.tsx` は薄いサーバーコンポーネント、`actions.ts` は `'use server'` で委譲のみ、`*Screen.tsx` が `onClose` で `router.push('/')`)
- すべての書き込みは `createAction` の handler(同期、`BEGIN IMMEDIATE`)の中。失敗は `ActionFailure` / `NotFoundError` だけで返す。再取得は成功時のみ

### Architecture Pattern & Boundary Map

```mermaid
graph TB
  subgraph app
    PlansPage[plans page]
    TicketsPage[tickets page]
    BatchesPage[batches page]
  end
  subgraph ui
    PlanEditor
    TicketEditor
    BatchEditor
    BatchDetailsTable
    ShukkaDateField
    Editor[Editor foundation]
  end
  subgraph server
    PlanActions
    TicketActions
    BatchActions
    PlansRepo
    TicketsRepo
    BatchesRepo
  end
  subgraph domain
    Keys
    Numbering
    PlanSchema
    TicketSchema
    BatchSchema
    BatchDetails
    Messages
  end
  PlansPage --> PlanEditor
  TicketsPage --> TicketEditor
  BatchesPage --> BatchEditor
  BatchEditor --> BatchDetailsTable
  PlanEditor --> Editor
  TicketEditor --> Editor
  BatchEditor --> Editor
  PlansPage --> PlansRepo
  TicketsPage --> TicketsRepo
  BatchesPage --> BatchesRepo
  PlanActions --> PlansRepo
  PlanActions --> Numbering
  PlanActions --> PlanSchema
  TicketActions --> TicketsRepo
  TicketActions --> TicketSchema
  BatchActions --> BatchesRepo
  BatchActions --> BatchDetails
  BatchActions --> BatchSchema
  PlanEditor --> PlanSchema
  BatchDetailsTable --> BatchDetails
```

**Architecture Integration**:
- Selected pattern: master-data と同じ縦割り(予定・伝票・バッチの 3 つを、それぞれ schema / repo / actions / editor / page に分ける)。共通の規則(キー・採番・文言)だけを `domain/shukka` に置く
- 各画面の `page.tsx` は、`?date=` を検証して、その日のデータだけを repo から読み、クライアントの画面に渡す
- 新しい構成要素の理由: 親子の削除ガードと採番はそれぞれ変更の理由が違うため、3 つの actions に分ける

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Frontend | Next.js 16 App Router、React 19 | 3 画面。サーバーコンポーネント + クライアントの `*Screen` | 既存と同じ |
| Backend | Server Actions(`createAction`)、zod 4 | 登録・削除。入力検証は境界で行う | 既存と同じ |
| Data | SQLite(better-sqlite3)、既存の 4 表 | 保存。スキーマ変更なし | 外部キー有効、`BEGIN IMMEDIATE` |
| Numeric | decimal.js(`domain/numeric` 経由のみ) | 桁の検査・表示桁 | 計算はしない(検査と表示のみ) |

## File Structure Plan

### Directory Structure
```
src/
├── domain/shukka/
│   ├── keys.ts            # PlanKey / TicketKey / BatchKey、formatPlanNo(001-01)、キー文字列の変換
│   ├── numbering.ts       # nextPlanNumber、nextSequence、上限定数(純粋)
│   ├── dates.ts           # todayText(now)、resolveDate(query, fallback)(純粋)
│   ├── plan.ts            # planSchema(登録の入力)、PlanRow、toPlanRow
│   ├── ticket.ts          # ticketSchema、TicketRow、toTicketRow
│   ├── batch.ts           # batchHeaderSchema、BatchRow、日次連番の検査の要否(shouldCheckDailySeq)
│   ├── batch-details.ts   # validateBatchDetails(ビンごとの入力検査。DK-07〜09)、allowsSurfaceWater、表示桁
│   └── messages.ts        # shukkaMessages(固定文言と件数入りの文言)
├── server/db/
│   ├── plans-repo.ts      # 予定の読み書き。当日の番号一覧、使用件数、指示配合値の削除
│   ├── tickets-repo.ts    # 伝票の読み書き。予定ごとの最大伝票No、当日の最大累計台数、バッチ件数
│   └── batches-repo.ts    # バッチ(= 同じ伝票・バッチ数の行の集まり)の読み書き。置き換え保存
├── server/shukka/
│   ├── plan-actions.ts    # createPlanActions(deps) → { register, remove }
│   ├── ticket-actions.ts  # createTicketActions(deps) → { register, remove }
│   └── batch-actions.ts   # createBatchActions(deps) → { register, remove }
├── ui/shukka/
│   ├── PlanEditor.tsx     # Editor を使う予定の入力(+ .module.css, .test.tsx)
│   ├── TicketEditor.tsx   # Editor を使う伝票の入力(予定の選択、番号の目安の表示)
│   ├── BatchEditor.tsx    # Editor を使うバッチの入力(MixEditor と同じ組み立て)
│   ├── BatchDetailsTable.tsx # ビンごとの設定値・計量値・表面水率の表(MixAmountsTable と同じ組み立て)
│   └── ShukkaDateField.tsx   # 出荷日の選択(予定は「予定のある日」の選択、他は日付入力)。?date= を更新
└── app/shukka/
    ├── plans/    { page.tsx, actions.ts, PlansScreen.tsx, page.test.tsx }
    ├── tickets/  { page.tsx, actions.ts, TicketsScreen.tsx, page.test.tsx }
    └── batches/  { page.tsx, actions.ts, BatchesScreen.tsx, page.test.tsx }
e2e/
├── shukka-flow-main.spec.ts       # 予定 → 伝票 → バッチの通しと、番号の表示・再利用
├── shukka-flow-guards.spec.ts     # 削除の拒否、確認ダイアログ、更新の項目制限
└── shukka-flow-concurrent.spec.ts # 2 つのブラウザからの同時登録(番号の重複なし)
```
> 各 `domain/shukka/*.ts` と `server/**` のファイルには、同じ階層に `*.test.ts` を置く(ファイル別 80% のしきい値)。画面ごとの構造は `plans/` を手本に、`tickets/`・`batches/` で同じ形を繰り返す。E2E のファイル名は `startup.spec.ts` より前に並べる(共有 DB が空であることの確認が後に走るため)。

### Modified Files
- `src/ui/useEditorState.ts`、`src/ui/Editor.tsx` — `messages.registered` に `(value: unknown) => string` の形も許す(追加のみ。文字列の指定は従来どおり)。`.test.tsx` に追加
- `src/app/page.tsx`、`src/app/page.test.tsx` — メニューの「出荷」に 3 つのリンク(出荷予定・出荷実績・動荷重)を足す。「帳票」は「(準備中)」のまま
- `.kiro/steering/structure.md` — 実装が終わってから、`src/domain/shukka/` の実態に合わせて更新する(この spec の最後のタスクではなく、validate-impl の後でよい)

## System Flows

### 予定の新規登録(採番)
```mermaid
sequenceDiagram
  participant U as 利用者
  participant E as PlanEditor
  participant A as plan register
  participant R as plans repo
  U->>E: 登録 → 確認で はい
  E->>A: FormData(mode=new, 入力)
  A->>A: 検証(zod)と契約・配合のコード検査
  A->>R: BEGIN IMMEDIATE で当日の予定を読む
  R-->>A: その日の予定の番号一覧
  alt 同日同契約同配合が既にある
    A-->>E: conflict(出荷No-枝番入りの文言)
  else 採番できる
    A->>A: nextPlanNumber(一覧, 契約)
    A->>R: INSERT
    A-->>E: ok(shipDate, shipNo, branchNo)
    E-->>U: 登録しました(出荷No 001-01)
  end
```
同時登録は `BEGIN IMMEDIATE` で直列化され、後の側は先の側が保存した結果を読んで採番し直す(同じ契約・配合なら重複エラー)。主キーと `UNIQUE(ship_date, contract_code, mix_no)` は最後の砦で、衝突すれば foundation の conflict になる。

### バッチの登録(置き換え保存)
```mermaid
flowchart TB
  A[入力 FormData] --> B[ヘッダとビン行を検証]
  B -->|誤りあり| X[validation を返す]
  B --> C[BEGIN IMMEDIATE]
  C --> D{伝票が存在する}
  D -->|いいえ| N[not_found 伝票がない]
  D -->|はい| E{新規か更新}
  E -->|新規| F[バッチ数の重複を検査]
  E -->|更新| G[対象バッチが存在するか]
  F --> H[当日累計バッチ数の重複を検査]
  G --> H
  H -->|重複| X
  H --> I[そのバッチの行を削除して入力のあるビンの行を挿入]
  I --> J[全行に同じヘッダ値を書く]
```
更新で当日累計バッチ数を変えていないときは、当日累計バッチ数の重複を調べない(7.6)。

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1, 1.2 | 予定の入力検証 | `plan.ts`(planSchema)、PlanEditor | `createPlanActions.register` | 予定の新規登録 |
| 1.3, 1.4 | 同日同契約同配合の重複を拒否(同時登録を含む) | `plan-actions.ts`、`plans-repo.ts` | `register`(conflict) | 予定の新規登録 |
| 1.5, 1.6, 1.10 | 出荷No・枝番の採番 | `numbering.ts`(nextPlanNumber)、`plans-repo.ts` | `nextPlanNumber` | 予定の新規登録 |
| 1.7 | 999 / 99 の上限 | `numbering.ts`、`messages.ts` | `nextPlanNumber`(Err) | 予定の新規登録 |
| 1.8, 1.9 | 確認に番号を出さない、登録後に番号を知らせる | PlanEditor、`Editor`(追加の通知文言) | `messages.registered` の関数形 | 予定の新規登録 |
| 1.11 | `001-01` の表示 | `keys.ts`(formatPlanNo) | `formatPlanNo` | — |
| 2.1, 2.2, 2.3 | 更新はキー以外のみ、削除済みなら not_found | PlanEditor、`plan-actions.ts` | `register`(mode=update) | — |
| 2.4 | 削除の確認(既定いいえ) | `Editor`(foundation) | — | — |
| 2.5, 2.6 | 伝票があれば削除拒否(確認後の登録も) | `plan-actions.ts`、`plans-repo.ts`(countTicketsOfPlan) | `remove`(reference) | — |
| 2.7 | 指示配合値も同時に削除 | `plans-repo.ts`(deletePlan) | `remove` | — |
| 2.8, 2.9 | 削除後に振り直さない、最大番号の再利用 | `numbering.ts`(最大+1) | `nextPlanNumber` | — |
| 3.1, 3.2 | 予定のある日の選択、初期日、空の表示 | plans `page.tsx`、ShukkaDateField、`dates.ts` | `resolveDate`、`listPlanDates` | — |
| 3.3, 3.4, 3.5 | 日別の一覧、列、マスタ欠落時の空欄 | `plans-repo.ts`(listPlansOfDate) | `PlanRow` | — |
| 4.1, 4.2 | 当日の予定から選ぶ、無ければ案内 | TicketEditor、tickets `page.tsx` | `listPlansOfDate` | — |
| 4.3, 4.4 | 予定の選択で契約・配合と番号の目安を表示、読み取り専用 | TicketEditor、`tickets-repo.ts`(nextTicketNumbers) | `TicketFormContext` | — |
| 4.5, 4.8, 4.12 | 保存の時点で番号を決め直す、同時でも重複させない | `ticket-actions.ts`、`numbering.ts`(nextSequence) | `register` | — |
| 4.6, 4.7 | 伝票の入力検証 | `ticket.ts`(ticketSchema) | `register` | — |
| 4.9, 4.10 | 契約・配合を予定から写す、予定が消えていれば拒否 | `ticket-actions.ts`、`tickets-repo.ts`(insertTicket) | `register`(not_found) | — |
| 4.11, 4.13 | 登録後に番号を知らせる、伝票No の意味 | TicketEditor、`Editor`(追加の通知文言) | `TicketRegisterOutcome` | — |
| 5.1, 5.2 | 更新は車番・製造量・発時刻のみ | `ticket-actions.ts`、`tickets-repo.ts` | `register`(mode=update) | — |
| 5.3, 5.4, 5.5 | 削除の確認、バッチがあれば件数付きで拒否 | `ticket-actions.ts`、`tickets-repo.ts`(countBatchesOfTicket) | `remove`(reference) | — |
| 5.6, 5.7, 5.8 | 削除、振り直さない、再利用 | `ticket-actions.ts`、`numbering.ts` | `remove`、`nextSequence` | — |
| 6.1, 6.2, 6.3, 6.4 | 初期日、日別の一覧と並び順、列、行の選択 | tickets `page.tsx`、`tickets-repo.ts`(listTicketsOfDate、latestTicketDate)、TicketEditor | `TicketRow` | — |
| 7.1 | 出荷日に伝票がなければ案内 | batches `page.tsx`、BatchEditor | `listTicketsOfDate` | — |
| 7.2 | 番号の初期値、変更可 | BatchEditor、`batches-repo.ts`(nextBatchNumbers) | `BatchFormContext` | — |
| 7.3 | ヘッダの検証 | `batch.ts`(batchHeaderSchema) | `register` | バッチの登録 |
| 7.4, 7.5, 7.9 | バッチ数・当日累計バッチ数の重複(同時含む) | `batch-actions.ts`、`batches-repo.ts` | `register`(validation) | バッチの登録 |
| 7.6 | 変更なしなら日次連番を調べない | `batch.ts`(shouldCheckDailySeq) | `shouldCheckDailySeq` | バッチの登録 |
| 7.7 | 更新で伝票・バッチ数は固定、日次連番は変更可 | BatchEditor | `Editor` の `isKeyLocked` | — |
| 7.8 | 伝票が消えていれば拒否 | `batch-actions.ts` | `register`(not_found) | バッチの登録 |
| 7.10, 8.9, 8.10, 8.12 | バッチ単位の値は 1 つ、置き換え保存、全体成功/取り消し | `batches-repo.ts`(replaceBatch) | `replaceBatch` | バッチの登録 |
| 8.1 | 表示するビン(使用中 + 登録済み) | `batches-repo.ts`(listDetailBins)、BatchDetailsTable | `BatchDetailBin` | — |
| 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8 | ビンごとの入力検査 | `batch-details.ts`(validateBatchDetails) | `validateBatchDetails` | バッチの登録 |
| 8.11 | 設定値は入力のまま、自動計算なし | `batch-details.ts`、BatchDetailsTable | — | — |
| 8.13 | 桁を失わず保存・再表示 | `batch-details.ts`、`displayDigits`(foundation) | `formatStoredValue` | — |
| 9.1, 9.2, 9.3 | バッチの削除(確認、全行削除、削除済み) | `batch-actions.ts`、`batches-repo.ts`(deleteBatch) | `remove` | — |
| 9.4, 9.5 | 振り直さない、再利用 | `numbering.ts`、`batch-actions.ts` | `nextSequence` | — |
| 9.6, 9.7 | 日別の並び順と列 | `batches-repo.ts`(listBatchesOfDate)、BatchEditor | `BatchRow` | — |
| 10.1, 10.2 | 契約・配合の選択肢、未登録の拒否 | PlanEditor、`plan-actions.ts` | `listContractOptions`、`listMixOptions`、`checkCodeSelection` | — |
| 10.3 | 契約コード・配合番号・ビン番号を残す(使用件数のため) | 各 repo の INSERT | 既存の表の列 | — |
| 10.4 | 登録時の値を保存したまま表示 | 各 repo、`batch-details.ts` | — | — |
| 10.5 | 予定数量との突き合わせをしない | (実装しないことの確認) `plan-actions.ts`・`ticket-actions.ts` に比較処理を置かない | — | — |

## Components and Interfaces

| Component | Layer | Intent | Req Coverage | Key Dependencies | Contracts |
|-----------|-------|--------|--------------|------------------|-----------|
| keys / numbering / dates | domain | キー・番号・日付の純粋な規則 | 1.5–1.7, 1.11, 2.8–2.9, 3.1, 4.5, 5.7–5.8, 6.1, 9.4–9.5 | `Result`(P0) | Service |
| plan / ticket / batch schema | domain | 登録の入力検証と行の型 | 1.1, 4.6, 7.3, 6.3, 9.7 | `fields`(P0) | Service |
| batch-details | domain | ビンごとの入力検査(DK-07〜09) | 8.1–8.8, 8.11, 8.13 | `fields.decimalText`、`material-kind`(P0) | Service |
| plans / tickets / batches repo | server/db | SQL。番号の材料の取得、使用件数、置き換え保存 | 1–9, 10.3 | `Db`(P0) | Service |
| plan / ticket / batch actions | server/shukka | 登録・削除の保存の中身(検証 → 再確認 → 採番 → 保存) | 1, 2, 4, 5, 7, 8, 9 | `createAction`、repo、domain(P0) | API(Server Action) |
| PlanEditor / TicketEditor / BatchEditor | ui/shukka | `Editor` を使う入力画面 | 1–9 | `Editor`、`CodeComboField`(P0) | State |
| BatchDetailsTable | ui/shukka | ビンごとの明細の入力表 | 8 | `batch-details`(P0) | State |
| ShukkaDateField | ui/shukka | 出荷日の選択と `?date=` の更新 | 3.1, 6.1 | `next/navigation`(P0) | State |
| Editor(変更) | ui | 登録結果から通知文言を作れる | 1.9, 4.5, 4.11 | — | State |

### domain

#### keys / numbering / dates

| Field | Detail |
|-------|--------|
| Intent | キーの型と表示形式、次の番号を決める規則、日付の既定値 |
| Requirements | 1.5, 1.6, 1.7, 1.10, 1.11, 2.8, 2.9, 3.1, 4.5, 5.7, 5.8, 6.1, 9.4, 9.5 |

**Responsibilities & Constraints**
- 純粋関数のみ。DB・Date の現在時刻に触れない(`todayText` は `now: Date` を引数で受ける)
- 番号の再利用は「最大 + 1」で自然に起きる。「欠番を埋める」処理は作らない

```typescript
export interface PlanKey { readonly shipDate: string; readonly shipNo: number; readonly branchNo: number }
export interface TicketKey extends PlanKey { readonly ticketSeq: number }
export interface BatchKey extends TicketKey { readonly batchNo: number }

export const SHIP_NO_MAX = 999;
export const BRANCH_NO_MAX = 99;

/** 「001-01」。出荷No 3 桁・枝番 2 桁のゼロ埋め(1.11)。 */
export function formatPlanNo(key: Pick<PlanKey, 'shipNo' | 'branchNo'>): string;
/** 一覧の選択・FormData で使うキー文字列(`2026-12-01|1|1`)。往復できる。 */
export function planKeyToString(key: PlanKey): string;
export function parsePlanKey(text: string): PlanKey | null;

export interface DayPlanNumber { readonly contractCode: string; readonly shipNo: number; readonly branchNo: number }
export type PlanNumberingError = { readonly reason: 'ship_no_exhausted' | 'branch_no_exhausted' };
/** その日の予定の番号一覧と契約から、新しい予定の出荷No・枝番を決める(1.5, 1.6, 1.7)。 */
export function nextPlanNumber(
  dayPlans: readonly DayPlanNumber[],
  contractCode: string,
): Result<{ shipNo: number; branchNo: number }, PlanNumberingError>;

/** 番号の一覧(空・null を含む)から最大 + 1 を返す。空なら 1(4.5, 7.2, 9.4)。 */
export function nextSequence(current: readonly (number | null)[]): number;

export function todayText(now: Date): string;          // 'yyyy-MM-dd'(実行環境の現地時刻)
export function resolveDate(query: string | undefined, fallback: string): string;  // 検証に通らなければ fallback
```
- Preconditions: `dayPlans` は同じ出荷日の予定。Postconditions: 同日・同契約の予定があれば、その契約の最小の出荷No と、その出荷No の最大の枝番 + 1。なければ、その日の最大の出荷No + 1 と枝番 1
- Invariants: 返す番号は、入力の一覧のどの組とも重ならない

#### plan / ticket / batch schema と batch-details

| Field | Detail |
|-------|--------|
| Intent | 登録の入力検証(zod)と、画面・repo 共通の行の型 |
| Requirements | 1.1, 4.6, 6.3, 7.3, 8.2–8.8, 8.13, 9.7 |

```typescript
/** 予定の登録の入力(FormData)。mode=update では shipNo / branchNo でキーを特定する。 */
export const planSchema = z.object({
  mode: z.enum(['new', 'update']),
  shipDate: fields.dateText('出荷日'),
  contractCode: fields.codeText('契約', { max: 10 }),
  mixNo: fields.codeText('配合', { max: 10 }),
  plannedQuantity: fields.decimalText('予定数量', { intDigits: 3, fracDigits: 2, exclusiveMin: 0 }),
  startTime: fields.timeText('開始時刻'),
  remarks: fields.optionalText('備考', { max: 200 }),
  shipNo: keyNumber, branchNo: keyNumber,       // 更新のキー(新規では無視)
});
export const ticketSchema: z.ZodType<TicketInput>;   // mode, planKey(文字列)または ticketKey、vehicleNo(10)、producedQuantity(2.2, >0)、departureTime
export const batchHeaderSchema: z.ZodType<BatchHeaderInput>; // mode, ticketKey, batchNo(1以上・2桁)、dailyBatchSeq(1以上・3桁)、weighTime、batchVolume(2.2, >0)

export interface BatchDetailInput { readonly binNo: number; readonly setValue: string; readonly measuredValue: string; readonly surfaceWaterRate: string }
export interface BatchDetailStored extends BatchDetailInput {}
export interface BatchDetailBin { readonly binNo: number; readonly weighDecimals: number; readonly materialKind: MaterialKind; readonly label: string }
/** 表面水率を入力できる材料区分(4 細骨材・5 粗骨材。DK-09)。master-data は変更せず、この spec の中で判定する。 */
export function allowsSurfaceWater(kind: MaterialKind): boolean;
export interface ValidBatchDetail { readonly binNo: number; readonly setValue: DecimalText; readonly measuredValue: DecimalText; readonly surfaceWaterRate: DecimalText | null }

/** DK-07〜09。エラーのキーは `<binNo>.setValue` など、全ビン空欄は `rows`。 */
export function validateBatchDetails(
  bins: readonly BatchDetailBin[],
  stored: readonly BatchDetailStored[],
  inputs: readonly BatchDetailInput[],
): Result<readonly ValidBatchDetail[], FieldErrors>;
export function shouldCheckDailySeq(mode: 'new' | 'update', storedSeq: number | null, inputSeq: number): boolean;
```
- 設定値と計量値は「両方入れるか両方空」。整数 5 桁、小数はビンの桁以内(表示したまま変えていない値は、保存済みの桁まで許す)。表面水率は整数 2 桁・小数 1 桁で、骨材以外のビンに入力があればエラー。設定値と計量値が空で表面水率だけの入力もエラー。保存対象が 0 行なら `rows` のエラー(8.8)
- 値は文字列のまま保存し、数値の計算をしない(8.11、8.13)

### server

#### plan / ticket / batch actions

| Field | Detail |
|-------|--------|
| Intent | 登録・削除の保存の中身を、1 つの `BEGIN IMMEDIATE` の中で検証 → 再確認 → 採番 → 保存の順に行う |
| Requirements | 1.2–1.10, 2.1–2.7, 4.5–4.12, 5.1–5.8, 7.3–7.10, 8.2–8.12, 9.1–9.5 |

```typescript
export function createPlanActions(deps: ActionDeps): {
  register: (fd: FormData) => Promise<Result<PlanRegisterOutcome>>;   // { shipDate, shipNo, branchNo }
  remove: (fd: FormData) => Promise<Result<null>>;                    // planKey
};
export function createTicketActions(deps: ActionDeps): {
  register: (fd: FormData) => Promise<Result<TicketRegisterOutcome>>; // { planKey, ticketSeq, dailyTicketSeq }
  remove: (fd: FormData) => Promise<Result<null>>;                    // ticketKey
};
export function createBatchActions(deps: ActionDeps): {
  register: (fd: FormData) => Promise<Result<BatchRegisterOutcome>>;  // { ticketKey, batchNo }。rows は JSON 文字列(MixRows と同じ)
  remove: (fd: FormData) => Promise<Result<null>>;                    // batchKey
};
```
- **plan.register(new)**: 契約・配合のコードを `checkCodeSelection` で検査(10.2)→ 同日・同契約・同配合の予定を探し、あれば `ActionFailure({kind:'conflict', message: planDuplicate(formatPlanNo)})`(1.3)→ その日の番号一覧から `nextPlanNumber`(上限超過は `conflict` + 固定文言、1.7)→ INSERT。戻り値で採番した番号を返す(1.9)
- **plan.register(update)**: `shipDate/shipNo/branchNo` で UPDATE(数量・開始時刻・備考のみ)。0 件なら `NotFoundError`(2.3)
- **plan.remove**: 伝票の件数が 1 件以上なら `ActionFailure({kind:'reference', message: planDeleteBlocked(n)})`(2.5、確認の後の登録も同じ検査で拒否、2.6)。なければ `plan_instructed_amounts` → `shipment_plans` の順に削除(2.7)。0 件なら `NotFoundError`
- **ticket.register(new)**: 予定の存在を確認(なければ `ActionFailure({kind:'not_found', message: ticketPlanMissing})`、4.10)→ `ticket_seq = nextSequence(予定の伝票の ticket_seq)`、`daily_ticket_seq = nextSequence(その日の daily_ticket_seq)` → 契約・配合を予定から写して INSERT(4.8, 4.9)
- **ticket.register(update)**: 車番・製造量・発時刻だけ UPDATE。0 件は `NotFoundError`(5.1, 5.2)
- **ticket.remove**: バッチ(`batch_records` の `batch_no` の種類)の件数が 1 件以上なら `reference` + `ticketDeleteBlocked(n)`(5.4, 5.5)。0 件の削除は `NotFoundError`
- **batch.register**: ヘッダを検証 → 伝票の存在確認(7.8)→ 新規ならバッチ数の重複(7.4)→ `shouldCheckDailySeq` が真なら、同じ出荷日の別バッチの当日累計バッチ数との重複を検査(7.5, 7.6)→ 表示するビン(使用中 + 当該バッチの登録済み)を読み、`validateBatchDetails`(8.x)→ `replaceBatch`(8.9, 8.10)
- **batch.remove**: `batch_records` から伝票 + バッチ数が一致する行をすべて削除。0 件なら `NotFoundError`(9.2, 9.3)。伝票側の参照確認はしない
- 共通: 再取得のパスは `/shukka/plans`、`/shukka/tickets`、`/shukka/batches`(成功時のみ)。戻り値の番号は `Editor` が通知文言に使う

#### repos

```typescript
// plans-repo.ts
export function listPlanDates(db: Db): readonly string[];                       // 予定のある出荷日(新しい順)
export function listPlansOfDate(db: Db, date: string): readonly PlanRow[];      // 出荷No・枝番の順。現場名・呼び方は LEFT JOIN
export function listDayPlanNumbers(db: Db, date: string): readonly DayPlanNumber[];
export function findPlanByTriple(db: Db, date: string, contractCode: string, mixNo: string): PlanKey | undefined;
export function insertPlan(db: Db, key: PlanKey, row: PlanFields): void;
export function updatePlan(db: Db, key: PlanKey, fields: PlanEditableFields): number;
export function countTicketsOfPlan(db: Db, key: PlanKey): number;
export function deletePlan(db: Db, key: PlanKey): number;                        // 指示配合値 → 予定
// tickets-repo.ts
export function listTicketsOfDate(db: Db, date: string): readonly TicketRow[];  // 発時刻 → 出荷No → 枝番 → 伝票No
export function latestTicketDate(db: Db): string | undefined;
export function nextTicketNumbers(db: Db, date: string): { byPlan: ReadonlyMap<string, number>; dailySeq: number };
export function nextTicketSeqOfPlan(db: Db, key: PlanKey): number;
export function nextDailyTicketSeq(db: Db, date: string): number;
export function insertTicketFromPlan(db: Db, planKey: PlanKey, seqs: {...}, fields: TicketEditableFields): TicketKey;
export function updateTicket(db: Db, key: TicketKey, fields: TicketEditableFields): number;
export function countBatchesOfTicket(db: Db, key: TicketKey): number;
export function deleteTicket(db: Db, key: TicketKey): number;
// batches-repo.ts
export function listBatchesOfDate(db: Db, date: string): readonly BatchRow[];   // 計量時刻(NULL は先頭)→ 当日累計バッチ数 → 出荷No → 枝番 → 伝票No → バッチ数。ヘッダは最小ビン番号の行
export function loadBatchDetailsOfDate(db: Db, date: string): ReadonlyMap<string, readonly BatchDetailStored[]>;
export function listDetailBins(db: Db, stored: readonly BatchDetailStored[]): readonly BatchDetailBin[];  // 使用中 + 登録済み(DK-10)
export function nextBatchNumbers(db: Db, date: string): { byTicket: ReadonlyMap<string, number>; dailySeq: number };
export function findDailySeqOwner(db: Db, date: string, seq: number, exclude: BatchKey | null): BatchKey | undefined;
export function batchExists(db: Db, key: BatchKey): boolean;
export function replaceBatch(db: Db, key: BatchKey, header: BatchHeaderValues, rows: readonly ValidBatchDetail[]): void;
export function deleteBatch(db: Db, key: BatchKey): number;
```
- すべて `Db` を第 1 引数に取る(トランザクションの中でも外でも使える)。SQL は prepared statement + パラメータで、文字列連結しない
- 時刻・日付の並べ替えは文字列比較(`HH:mm`、`yyyy-MM-dd` は文字列で大小が正しい)。小数列は並べ替えに使わない

### ui

#### PlanEditor / TicketEditor / BatchEditor / BatchDetailsTable / ShukkaDateField

- 3 つの Editor は、foundation の `Editor` に `renderFields` を渡す(master-data の `ContractEditor` / `MixEditor` と同じ組み立て)。`onRegister` / `onDelete` は props で受けた Server Action を呼ぶだけ
- PlanEditor: 契約・配合は `CodeComboField`。更新の状態では出荷日・契約・配合が読み取り専用(2.1)。`messages.registered` は `(outcome) => '登録しました。出荷No ' + formatPlanNo(outcome)`(1.9)。確認文言に番号を入れない(1.8)
- TicketEditor: 新規では、その日の予定の選択(`出荷No-枝番 現場名 呼び方`)。予定を選ぶと、契約・配合と、`nextTicketNumbers` の番号の目安を読み取り専用で表示(4.3, 4.4)。予定が 1 件もなければ案内を表示し、登録を押せない状態にする(4.2)
- BatchEditor: 新規では、その日の伝票の選択、バッチ数・当日累計バッチ数の初期値(`nextBatchNumbers`)。更新では伝票・バッチ数が読み取り専用(7.7)。伝票が 0 件なら案内(7.1)。`rows`(ビンごとの入力)は JSON 文字列で送る
- BatchDetailsTable: ビンごとに設定値・計量値・表面水率。骨材以外は表面水率が読み取り専用(灰色、8.7)。表示桁は `displayDigits(ビンの桁, 保存値)`。検査はサーバーが正で、クライアントは同じ `validateBatchDetails` で先に示す
- ShukkaDateField: 予定の画面は「予定のある日」の `select`、実績・動荷重は `input type="date"`(2000-01-01〜2099-12-31)。変更で `router.push('?date=…')`
- 登録・削除に成功したら、`Editor` が一覧を最新にする(Server Action の再取得)。閉じるは `router.push('/')`

## Data Models

### Logical Data Model
```mermaid
erDiagram
  shipment_plans ||--o{ shipment_tickets : "出荷日+出荷No+枝番"
  shipment_plans ||--o{ plan_instructed_amounts : "同上(削除時のみ触る)"
  shipment_tickets ||--o{ batch_records : "同上+ticket_seq"
  contracts ||--o{ shipment_plans : contract_code
  mixes ||--o{ shipment_plans : mix_no
  bins ||--o{ batch_records : bin_no
```
- **予定の一意性**: `(ship_date, contract_code, mix_no)` は 1 件(既存の UNIQUE)。同日・同契約の別配合は、同じ出荷No で枝番が異なる
- **番号の性質**: `ship_no`(1〜999)・`branch_no`(1〜99)・`ticket_seq`(制限なし)・`batch_no`(1〜99)・`daily_ticket_seq`・`daily_batch_seq`(1〜999)。欠番は許し、振り直さない。最大番号の削除後は再利用される
- **バッチ**: `batch_records` の、`(ship_date, ship_no, branch_no, ticket_seq, batch_no)` が一致する行の集まりを 1 つのバッチとみなす。ヘッダの値(`daily_batch_seq`、`weigh_time`、`batch_volume`)は全行で同じ。バッチは常に 1 行以上を持つ(8.8)
- **保存形式**: 小数は文字列(例 `"3.30"`)で保存し、利用者の入力の桁を保つ。日付 `yyyy-MM-dd`、時刻 `HH:mm`

### Physical Data Model
スキーマの変更はない(`202612090002_init_shipment.sql` をそのまま使う)。必要な読み取りは、主キー・UNIQUE の左端の列(`ship_date` から始まる)で絞れるため、新しいインデックスは足さない。1 日あたりの件数が小さいことを前提にする。

## Error Handling

### Error Strategy
失敗は foundation の `AppError` の種類だけで返す。画面は `Editor` が表示する。

| 事象 | 種類 | 文言(`shukkaMessages`) |
|------|------|------------------------|
| 入力の誤り | validation(項目別) | foundation の検証メッセージ |
| 予定の重複(1.3, 1.4) | conflict | 「出荷日 x に、同じ契約・配合の出荷予定(出荷No y)がすでにあります。」 |
| 出荷No・枝番の上限(1.7) | conflict | 「出荷No が 999 まで使っているため、…追加できません。」(枝番は 99) |
| 予定・伝票が存在しない(2.3, 4.10, 5.2, 7.8, 9.3) | not_found | 更新・削除は既定の文言、保存時の親の不在は「予定がありません」「伝票がありません」 |
| 予定に伝票がある(2.5, 2.6) | reference | 「この予定には出荷実績(n 件)があるため、削除できません。」 |
| 伝票にバッチがある(5.4, 5.5) | reference | 「この出荷実績には動荷重(n バッチ)が登録されているため、削除できません。先に…バッチを削除してください。」 |
| バッチ数・当日累計バッチ数の重複(7.4, 7.5, 7.9) | validation(項目別) | 「バッチ数 n は、…ですでに使っています。…次の番号は m」「当日累計バッチ数 n は、この出荷日に…で使っています。」 |
| 全ビン空欄・片方だけ入力(8.2, 8.3, 8.8) | validation | 「設定値と計量値を 1 ビン以上入力してください。」ほか |
| 同時書き込みで busy | busy | foundation の文言(再試行を促す) |

### Monitoring
予期しない例外は foundation がログに残す。この spec 固有の追加はない。

## Testing Strategy

### Unit Tests(`src/domain/shukka/*.test.ts`)
- `numbering.test.ts`: 同日同契約の枝番、新しい契約の出荷No、最大の出荷No・枝番を消した後の再利用、999 / 99 の上限、空の日。サンプルデータ(同日・同契約で枝番が分かれる例)の期待値を使う(1.5〜1.7、2.8〜2.9)
- `keys.test.ts`: `001-01` の表示、キー文字列の往復、不正な文字列(1.11)
- `batch-details.test.ts`: 両方入力・両方空・片方だけ、桁の上限、表示したまま変えていない値の許容、表面水率の単独入力・骨材以外の入力、全ビン空欄(8.2〜8.8、8.13)
- `plan.test.ts` / `ticket.test.ts` / `batch.test.ts`: 桁・必須・時刻・日付の境界、`shouldCheckDailySeq`(1.1、4.6、7.3、7.6)
- `dates.test.ts`: `todayText`、不正な `?date=` の既定値への置き換え(3.1、6.1)

### Integration Tests(`src/server/shukka/*.test.ts`、一時 DB)
- plan: 重複登録の拒否、2 つの接続からの同時登録で番号が重複しない、同時の同一予定は 1 件だけ成功、伝票のある予定の削除拒否と件数、削除で指示配合値も消える、最大の番号の再利用(1.3〜1.10、2.5〜2.9)
- ticket: 保存時の採番が画面の目安と違っても保存される、2 つの接続からの同時登録で `ticket_seq` と `daily_ticket_seq` が重複しない、契約・配合が予定から写る、予定が消えていれば拒否、バッチのある伝票の削除拒否と件数(4.5〜4.12、5.x)
- batch: バッチ数の重複、当日累計バッチ数の重複と「変更なしなら調べない」、置き換え保存でビンの行が増減しヘッダが全行同じ、途中で失敗したら保存前のまま、伝票が消えていれば拒否、バッチの削除(7.x、8.9〜8.12、9.x)
- 各 repo: 並び順(JS-09、DK-14)、LEFT JOIN で現場名・呼び方が空になる、`daily_*_seq` が NULL のデータでも番号が決まる(3.3〜3.5、6.2、9.6)

### UI / ページテスト
- 3 つの Editor: 更新でキー項目が読み取り専用、新規で予定・伝票の選択と番号の目安が出る、確認の文言に番号が入らない、登録後の通知に番号が入る、骨材以外で表面水率が入力できない
- 各 `page.test.tsx`: `dynamic = 'force-dynamic'`、`?date=` の既定値と不正値、予定が 0 件のときの案内、閉じるで `/` へ移動
- `Editor` の変更: `messages.registered` の関数形(追加)と、文字列の既存の動作(master-data のテストが通ること)
- メニュー: 「出荷」に 3 つのリンク、「帳票」は「(準備中)」のまま

### E2E(Playwright。マスタは各 spec が UI で作り、終了時に UI で削除する)
- `shukka-flow-main`: マスタ作成 → 予定登録(番号が通知される)→ 伝票登録 → バッチ登録(明細のビンごとの入力)→ 一覧・並び順 → 後始末の削除
- `shukka-flow-guards`: 伝票のある予定、バッチのある伝票の削除が拒否される(件数付き)。確認ダイアログの既定。更新できる項目が限られる。最大番号を消すと次で再利用される
- `shukka-flow-concurrent`: 2 つのブラウザコンテキストから同じ日に予定・伝票を同時登録し、番号が重複しない

## Security Considerations
- 入力は境界(Server Action)で必ず検証する。バッチの `rows` は JSON をパースし、形式が不正なら項目エラーにする(例外にしない)
- SQL はすべてパラメータ化する。日付・キー文字列は検証してから使う
- 認証・権限・監査ログは現行にもなく、範囲外
