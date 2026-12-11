# Research & Design Decisions: shukka-flow

## Summary
- **Feature**: `shukka-flow`
- **Discovery Scope**: Extension(foundation と master-data の既存の型・パターンの上に、出荷の 3 画面と採番を足す。外部ライブラリの追加はない)
- **Key Findings**:
  - 出荷系 4 表(`shipment_plans` / `plan_instructed_amounts` / `shipment_tickets` / `batch_records`)は foundation のマイグレーション `202612090002_init_shipment.sql` に定義済みで、外部キーは有効。**スキーマの変更は不要**
  - 採番の安全性は、すべての Server Action が `BEGIN IMMEDIATE`(`runInTransaction`)の中で動くことに依る。同時登録は直列化され、後続は最新の最大値を読み直す。主キーと `UNIQUE (ship_date, contract_code, mix_no)` は最後の砦
  - `daily_ticket_seq` / `daily_batch_seq` には DB の一意制約が無い。重複防止はアプリの検査(登録の中)と直列化に任せる(現行も同じ)
  - 採番・キー・表示形式のコードは `src/` にまだ存在しない(seed だけが出荷No を使う)
  - 共通 `Editor` の「登録しました。」は固定文言で、採番した番号を知らせられない(要件 1.9、4.5、4.11)

## Research Log

### 現行の採番(`01-data-model.md` §3、`02` の E・F・G、`04` の D-3・D-8)
- **Context**: 要件 1、2、4、5、7、9 の番号の規則を、純粋関数として切り出せるか
- **Findings**:
  - 出荷No: 同日・同契約の予定があれば、その契約の最小の出荷No。なければその日の最大+1。枝番はその出荷No の最大+1(なければ 1)
  - 上限: 出荷No 999、枝番 99(超過は拒否)。伝票No(累計台数)と当日伝票累計台数に上限はない(`04` の A-13)
  - 最大番号を消すと次で再利用される。利用者が 2026-12-11 に「現行どおり」と決定
- **Implications**: 採番は「既存の番号の一覧を受け取り、次の番号を返す」純粋関数(`nextPlanNumber`、`nextSequence`)にできる。DB から読むのは、その日・その予定の番号の一覧だけ

### 動荷重の非正規形(`04` の D-9)
- **Context**: バッチ単位の値(当日累計バッチ数・計量時刻・練量)が全ビン行に複製される。ビンごとに食い違いうる
- **Findings**: 現行の読み取りは MAX などで食い違いを吸収している。サンプルデータの設計コメントは、全行に同じ値を入れる前提
- **Implications**: スキーマはそのまま使い、**書き込みでは必ず同じ値を全行に入れ、バッチの行は置き換えで保存する**(食い違いを作らない)。読み取りは、バッチの中で最小のビン番号の行からバッチ単位の値を取る。正規化したバッチ表を足す案は、foundation のスキーマと master-data の使用件数(`batch_records` を数える)に波及するため採らない

### 共通 Editor の通知文言
- **Context**: 要件 1.9・4.5・4.11 は、登録後に採番した番号を利用者に知らせる
- **Findings**: `useEditorState` の `messages.registered` は固定文字列で、登録結果の値(`Result<unknown>` の `value`)を使えない
- **Implications**: `messages.registered` に、結果の値から文言を作る関数も渡せるようにする(追加のみ。文字列のままの呼び出しは影響を受けない)。foundation の `Editor.tsx` / `useEditorState.ts` の小さな追加変更になる

### 出荷日の扱い
- **Findings**: 予定の画面は「予定のある出荷日」の選択、実績・動荷重の画面は任意の日付の入力。既定の日付の「今日」は、サーバーの現地時刻(日本時間)の日付
- **Implications**: 日付は URL の `?date=yyyy-MM-dd` で持ち、サーバーコンポーネントがその日のデータを読む。運用の前提として、サーバーのタイムゾーンを日本時間にする(Risks)

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| A: 画面ごとに master-data と同じ縦割り(採用) | domain(純粋)/ server(アクション + リポジトリ)/ ui / app の 4 層を、予定・伝票・バッチの 3 画面で繰り返す | 既存のパターンと同じ。層の規則・テストの置き方がそのまま使える | ファイル数が増える | 採番だけ `domain/shukka` の共通モジュールにする |
| B: 3 画面を 1 つの「出荷」アクションにまとめる | 1 つの大きなアクション群 | ファイルが少ない | 親子の削除ガードと採番が 1 か所に混ざり、境界が曖昧になる | 却下 |
| C: バッチを正規化(ヘッダ表を追加) | `batches` 表を新設 | 食い違いが構造的に起きない | スキーマ変更。master-data の使用件数と foundation のマイグレーションに波及 | 却下(Design Decisions 参照) |

## Design Decisions

### Decision: 採番は純粋関数 + 保存の中の再計算
- **Context**: 要件 1.5〜1.10、4.3〜4.12、7.2〜7.9
- **Alternatives Considered**:
  1. 画面で見せた番号をそのまま保存する — 同時登録で重複する
  2. 保存の時点で、最新の番号を読み直して決める(採用)
- **Selected Approach**: 画面の番号は「目安」で、登録の保存の中で最大値を読み直して採番する。結果の番号は登録の戻り値で知らせる。バッチの番号は利用者が変えられるので、重複は保存の中で検査し、エラーにする
- **Trade-offs**: 画面に出した伝票No と実際の伝票No が変わりうる(現行も同じ。要件 4.5 が明記)

### Decision: 日付・選択状態は URL に持つ
- **Context**: 3 画面とも、出荷日を切り替えて一覧を読み直す
- **Selected Approach**: `?date=yyyy-MM-dd` をサーバーコンポーネントが読み、その日のデータを渡す。不正な値は既定の日付に落とす
- **Rationale**: 再読み込み・別端末で同じ画面を開くことができ、`revalidatePath` の再取得と相性が良い

### Decision: 画面名とルート
- 予定 `/shukka/plans`、実績(伝票)`/shukka/tickets`、動荷重 `/shukka/batches`。ドメイン用語は英語(structure.md)、画面表示は現行の日本語

## Risks & Mitigations
- **Date の「今日」がサーバーの時刻帯に依存する** — 運用でサーバーのタイムゾーンを日本時間にする。`todayText(now: Date)` を純粋関数にして、テストでは日時を渡す
- **`daily_*_seq` に DB の一意制約がない** — 登録の保存の中(`BEGIN IMMEDIATE`)で検査する。同時登録の E2E で確認する
- **共通 Editor の変更が master-data に影響する** — 追加のみの変更にし、既存のテストと master-data の E2E を回して確認する
- **バッチの読み取りが、過去の食い違うデータで揺れる** — 読み取りはビン番号が最小の行に固定して決定的にする。書き込みは必ず全行同じ値にする

## References
- `docs/legacy-analysis/01-data-model.md` §3 — キー・採番
- `docs/legacy-analysis/02-business-rules.md` E・F・G — 予定・実績・動荷重
- `docs/legacy-analysis/04-migration-notes.md` D-3〜D-9、A-1、A-4、A-6、A-13
- `migrations/202612090002_init_shipment.sql` — 出荷系の表
- `.kiro/specs/master-data/design.md` — 画面の層構成(`*Screen.tsx`、`createXActions`)の手本
