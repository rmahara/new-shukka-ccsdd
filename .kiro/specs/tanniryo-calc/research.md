# Research & Design Decisions: tanniryo-calc

## Summary
- **Feature**: tanniryo-calc
- **Discovery Scope**: Extension(既存の foundation・master-data・shukka-flow の上に、純粋ロジックと読み取り中心の画面を足す)。軽い発見(light discovery)で足りるため、外部調査はしていない
- **Key Findings**:
  - 計算に必要な入力は、すでに DB に揃っている(伝票、動荷重、配合の単位量、ビン、設定値)。新しいテーブルは要らない
  - 10 進演算(`Decimal`、`roundTo`、`formatDecimal`)と、設定値の読み書き(`readHanteiKijun`、`readGosaDigits`、`writeSetting`、`parseHanteiKijun`、`parseGosaInjiKeta`)が foundation にあり、新しい検証・丸めの部品は要らない
  - 結果の確認表示は読み取りだけなので、書き込みのトランザクション(`BEGIN IMMEDIATE`)を取る Server Action ではなく、検索条件(URL)を受ける Server Component のページで計算するほうが、要件 11.8(書き換えない)と同時利用の両方に合う

## Research Log

### 既存コードの再利用点
- **Context**: 要件 1・2・6 を、新しい部品を足さずに満たせるかを確認した
- **Sources Consulted**: `src/domain/numeric/decimal.ts`、`format.ts`、`src/domain/settings/{keys,rules}.ts`、`src/server/db/settings-repo.ts`、`src/server/actions/define-action.ts`、`src/server/db/*-repo.ts`、`src/app/shukka/tickets/*`
- **Findings**:
  - `roundTo(value, digits)` は 0 から遠ざかる四捨五入で、負のゼロを返さない(要件 9.4 の「-0 は 0」を満たす)
  - `parseHanteiKijun` / `parseGosaInjiKeta` が要件 1.10・1.11 の検証をすでに持つ(区分名つきの文言だけ本 spec で組み立てる)
  - `readHanteiKijun` は未登録・不正を 0 にする(要件 1.4)
  - `defineAction` は書き込みトランザクションで handler を実行する。保存(要件 2)に使う
  - ページは `page.tsx`(Server Component が DB を読む)+ `actions.ts` + `<画面>Screen.tsx` の 3 点セット
- **Implications**: 検証・丸め・保存は既存部品を呼ぶだけにする。本 spec が持つ新しい純粋ロジックは「列の割り当て」「順算」「逆算」「判定」「印字行」「出荷No の範囲」に絞られる

### 結果の確認表示を作る場所(Server Action か、ページか)
- **Context**: 要件 11 は読み取りだけで、条件は保存していない値も使う
- **Findings**: Server Action は `BEGIN IMMEDIATE` を取り、書き込み側の待ち(busy)を起こしうる。結果の表示は読み取りだけでよい。条件を検索条件(URL)に載せると、結果の再表示・ブックマーク・report-pdf からの再利用もできる
- **Implications**: 「結果を表示」は GET(検索条件つきの画面の再読み込み)にし、ページ(Server Component)が検証 → 抽出 → 計算を行う。保存だけが Server Action

### 現行の仕様で不明な点(印字結果は実機で確認されていない)
- **Context**: `03-reports-and-calc.md` の Confidence & Gaps に「印字結果は実機で確認していない」とある。現行のソース(C#)は本リポジトリにない
- **Findings**:
  - 計算式の説明 22 行の文面は 03 に載っていない(行数と段組みだけ)
  - 配合にあって指示値も配合計画値も空の列、容積割増はあるが製造量が空の順算、など 03 が触れていない境界がある
- **Implications**: 計算式の文面は 03 §3 の式から本 spec で書く(文面は現行と同一にしない)。03 が触れていない境界は「空欄にする」を既定とし、design.md の「仕様に無い境界の扱い」に列挙して、特性化テストで固定する

## Architecture Pattern Evaluation
| Option | Description | Strengths | Risks / Limitations | Notes |
|---|---|---|---|---|
| A. 純粋関数 + 一括読み込み(採用) | 入力モデル → 結果モデル → 印字行モデルを DB 非依存の関数で作り、DB 読み込みは別関数にする | 特性化テストが DB 不要。report-pdf が印字行モデルだけ受け取れる | 入力モデルの型を先に決める必要がある | steering の方針どおり |
| B. 伝票ごとに SQL で計算 | SQL の集計で〔A〕〔B〕まで求める | 速い | 丸め位置を SQL で再現しにくく、現行との一致を検証しにくい | 不採用 |

## Design Decisions

### Decision: 結果の確認表示は GET の Server Component で計算する
- **Context**: 要件 11.8(書き換えない)、2.3(保存しない値で計算)
- **Alternatives**: (1) Server Action で計算して返す (2) ページで計算する
- **Selected**: (2)。条件は検索条件に載せ、ページで検証して計算する
- **Rationale**: 読み取りだけで書き込みロックを取らない。URL で結果を再現できる。report-pdf が同じ関数を呼べる
- **Trade-offs**: 条件の誤りはページの再読み込みで表示する(入力中のその場検証は保存の操作時だけ)
- **Follow-up**: 検索条件の長さ(判定基準 6 + 差の桁 + 範囲 4 + 印字)は短く、URL の上限に当たらない

### Decision: 印字行モデルを帳票の描画から分ける
- **Context**: 要件 10。report-pdf が入力にする
- **Selected**: `PrintTable`(列見出し + ブロック(順算・判定・逆算)+ 行 + 結合セル)を、文字列の表として返す。桁・書式は本 spec で確定する
- **Rationale**: 画面表示と PDF が同じ文字列を使えば、画面で確認した結果と PDF が食い違わない
- **Trade-offs**: 描画側は書式を変えられない(必要なら本 spec を再検証する)

### Decision: 入力の読み込みは出荷日の範囲を一括で行う
- **Context**: 伝票ごとに SQL を発行すると件数に比例して遅くなる
- **Selected**: 出荷日の範囲で、伝票(契約・配合つき)、動荷重、出荷指示配合値、配合単位量、ビン、を各 1 回読み、伝票ごとの入力モデルに組み立てる
- **Rationale**: 範囲が広くても問い合わせ数が一定。出荷No の前方一致は取得後に純粋関数で絞る(テストしやすい)

## Risks & Mitigations
- 現行との一致を実機の印字結果で確認できない — 03 の式から別実装で期待値を作り(要件 12.1)、不一致は伝票・行・列で示す(12.4)
- 03 が触れていない境界の解釈違い — design.md の「仕様に無い境界の扱い」に明記し、ユーザーの承認で確定する
- 範囲が広い条件(全期間)で表示が重い — 結果は伝票ごとの折りたたみ表示にし、描画量を抑える。件数の上限は設けない(要件に無いため)。体感が悪ければ別途判断する

## References
- `docs/legacy-analysis/03-reports-and-calc.md` §1〜3(一次資料)
- `docs/legacy-analysis/02-business-rules.md`(ST-01〜ST-06)、`04-migration-notes.md`(A-4、A-10、A-11)
