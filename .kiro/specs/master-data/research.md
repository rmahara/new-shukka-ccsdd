# Research & Design Decisions

## Summary
- **Feature**: master-data
- **Discovery Scope**: Extension(完成済みの foundation の上に画面・ロジック・保存処理を足す。新規の外部依存はなし)
- **Key Findings**:
  - foundation の `defineAction` / `Editor` / 検証部品 / Decimal / 設定リポジトリはそのまま使える。ただし `Editor` は**クライアント側の事前検証を持たない**ため、画面側の検証は各画面のラッパーが同じドメイン関数で行う(要件 5.12 を引き継ぐ)
  - `defineAction` の handler は値 `T` を返すだけ(`ok(T)` に包まれる)で、失敗は例外。件数付きの拒否や項目別エラーを返すには、`AppError` をそのまま運ぶ例外が要るため、foundation に `ActionFailure` を追加する(後方互換の追加)
  - `defineAction` の schema は静的な zod スキーマで、保存済みの値やビン情報に依存する検証(単位量の桁数、`unchangedFrom`)は handler 内のドメイン関数で行う必要がある
  - `bins.bin_symbol` の一意制約は foundation が未付与で、master-data が新しいマイグレーションで追加する約束になっている(foundation design.md の File Structure 注記)
  - シードの配合(A04163 の細骨材 843 を 40/35/25 で分ける)が、現行の「最後のビンで端数をそろえる」挙動の特性化テストにそのまま使える。比率なしビンに入力単位量がある混在ケースはシードにないため、専用ケースを追加する

## Research Log

### foundation の公開インターフェースの確認
- **Context**: master-data が再実装せず使うべき部品の実際の署名を確認する
- **Sources Consulted**: 実コード(`src/server/actions/define-action.ts`、`src/ui/Editor.tsx`、`src/domain/validation/fields.ts`、`src/domain/numeric/*`、`src/server/db/*`、`migrations/*.sql`)と foundation の tasks.md の Implementation Notes
- **Findings**:
  - `defineAction({ name, schema, handler(input, tx), messages?, revalidate? })` は FormData を受け、検証失敗は `{kind:'validation', fieldErrors}`。handler は同期専用で、`runInTransaction`(BEGIN IMMEDIATE)の中で動く。`messages` で上書きできるのは conflict / reference / not_found の 3 種のみ
  - `Editor<K,V>` は `onRegister(values, mode)` と `onDelete(key)` が `Promise<Result>` を返す。確認ダイアログ(登録は既定「はい」、削除は既定「いいえ」)、項目別エラーと通知の表示、更新時のキー項目ロックは Editor が持つ
  - `decimalText` に `unchangedFrom` があり、変更していない保存値は表示桁まで有効にできる(要件 7.3 と同じ規則)
  - DB 側の FK は親の削除を制限するが、現行と同じ「件数付きの個別メッセージ」を出すには、事前の件数確認が必要
- **Implications**: 削除ガードと登録前の検査は handler 内(BEGIN IMMEDIATE の中)で行い、確認と書き込みの間に他の利用者が割り込めない形にする(要件 1.4、2.3)

### 現行仕様(`docs/legacy-analysis/02-business-rules.md` B・C・D、`04-migration-notes.md` A-5・A-17)
- **Findings**:
  - 契約・ビン・配合の削除ガードの検索対象はすべて foundation のスキーマに対応するテーブルがある(契約=予定・伝票、配合=配合表単位量・予定・伝票、ビン=配合表単位量・指示配合値・動荷重)
  - ビンの削除ガードの現行の対象は M_HAIGO_TANNI と T_DOKAJU の 2 つ(BN-07)。T_YOTEI_SHIJI(出荷指示配合値)は含まない。ただし foundation のスキーマでは `plan_instructed_amounts.bin_no` が FK のため、指示配合値で使われているビンの削除は DB が拒否する。個別メッセージを出すか、現行どおり 2 つだけを事前確認して残りは DB の拒否(汎用の reference メッセージ)に任せるかを決める必要がある → **Design Decisions** で決定
  - 配合反映は DB を使わない純粋処理(HN-01〜08)。入力は 1 ビン分につき (ビン番号, 材料区分, ビン小数桁, 比率, 入力単位量)
- **Implications**: 配合反映は `src/domain/master/` の純粋関数にし、サーバー(登録時の再計算)と画面(反映ボタン)の両方から同じ関数を呼ぶ

## Architecture Pattern Evaluation
| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| 画面ごとの縦割り(採用) | 契約・ビン・配合を、それぞれ domain 規則 → repo → action → 画面の縦の列で作る | 3 マスタを独立に実装・レビューできる。共通部は foundation に既にある | ビン情報を配合が参照するため、配合は bins-repo の読み取りに依存する | 配合の依存はビンの読み取りのみ(書き込みは持たない) |
| マスタ共通の汎用 CRUD 基盤 | 3 マスタを 1 つの定義から生成する | コード量が減る | 3 マスタの検査(ビン上限、配合反映)が個別で、汎用化の利益が小さい。YAGNI | 不採用 |

## Design Decisions

### Decision: 検証をクライアントとサーバーで共有する方法
- **Context**: 要件 5.12(画面とサーバーで同じ規則)。`defineAction` の schema は静的で、`Editor` は事前検証を持たない
- **Alternatives Considered**:
  1. 画面側は検証せずサーバーの結果だけを表示する(要件 5.12 を満たさない)
  2. ドメインに検証関数(`validateXxx(input, context)`)を置き、画面ラッパーとサーバーの handler の両方から呼ぶ
- **Selected Approach**: 2。静的に書ける項目(文字列・コード・整数)は zod スキーマ、保存済みの値やビン情報が要る項目(単位量の桁、重複検査以外のドメイン規則)は `validateMixRows(bins, stored, rows)` のような純粋関数にする
- **Trade-offs**: 関数が 2 種類(schema と validate)になるが、どちらも domain にあり同じ規則を共有する

### Decision: ビンの小数桁を減らす警告の 2 段階登録
- **Context**: 要件 4.1〜4.3。確認の結果によって保存の有無が変わる
- **Selected Approach**: 登録アクションは「確認が必要」という成功の結果(`{status:'needs_confirmation', message}`、保存はしない)を返せる。画面ラッパーが `ConfirmDialog`(既定「いいえ」)で確認し、同意したときだけ確認済みの印を付けて再送信する。同意しない場合は、小数桁の項目に「保存していません」の趣旨のエラーを返して保存しない
- **Rationale**: 確認の要否は使用状況(DB)で決まり、画面だけでは判断できない。サーバーを最終の判断者にする
- **Follow-up**: 確認済みの印は、サーバー側でも使用状況を再確認する(印があっても検査は省略しない。印は警告の確認だけを省く)

### Decision: ビンの削除ガードの対象
- **Context**: 要件 5.2 は「配合表単位量または動荷重」。foundation のスキーマには指示配合値の FK もある
- **Selected Approach**: 現行どおり配合表単位量と動荷重を事前確認して件数付きで拒否する。指示配合値だけで使われているビンの削除は、DB の FK が拒否し、`defineAction` が汎用の reference メッセージを返す(現行は FK 未宣言で、指示配合値の入力画面もないため、この経路は実運用では起きない)
- **Trade-offs**: 要件 5.2 の文言(2 つ)とそろえ、範囲外の指示配合値の個別メッセージは作らない

### Decision: 配合の登録時に「反映済み」を確認する方法
- **Context**: 要件 9.4〜9.6。現行は画面の状態(反映したか、反映後に一覧を変えたか)で判断する
- **Selected Approach**: サーバーは状態を持たず、**送られた入力値からもう一度反映を計算し、送られた配合表単位量と一致するか**で判断する(一致しなければ 9.4 のエラー)。入力・結果がすべて空欄の場合は、計算結果も空欄になるため一致して登録できる(9.5)。保存済みの配合を変更せずに再登録する場合(入力値と配合表単位量が保存値と同じ)は、反映の再計算の一致を求めない(9.6。現行データに再計算と一致しない値があっても、他の項目を直して登録できるようにするため)
- **Trade-offs**: 画面の状態に依存せず、サーバーだけで判断できる。画面側も同じ関数で「反映が必要か」を事前に判断できる

### Decision: 比率のあるビンの判定
- **Context**: 現行は比率が null のビンと 0 以下のビンを区別する(0 より大きい比率のみ対象)
- **Selected Approach**: 比率の入力は 0 より大きいことを検証で保証するため、`ratio !== null` を「比率あり」とする。関数単体で 0 以下が渡された場合は、現行どおり比率なしとして扱う(合計にも含めない)

### Decision: 配合表単位量の文字列表現(小数桁)
- **Selected Approach**: 比率で分けたビンは、ビンの小数桁で四捨五入した値を、その桁数の固定小数文字列にする。最後のビンは「総量 − 割当済みの合計」を、必要な桁数(ビンの桁と値の実際の桁の大きい方)の固定小数文字列にする(要件 8.8)。完全手入力(比率なし)の区分は入力単位量の文字列をそのまま使う

## Risks & Mitigations
- 配合の画面(ビンごとの表と反映ボタン)が最も複雑 — 反映ロジックを純粋関数に分け、特性化テストで固定してから画面を組む
- `Editor` の補修候補(実行中の行クリック、フォーカス先)が最初の実画面で顕在化する — master-data の E2E で確認し、必要なら foundation の Editor を修正する(上流の修正として扱い、foundation のテストを再実行する)
- ConfirmDialog の実ブラウザ挙動(Esc 連打、フォーカス復帰、Tab 制御)は未確認 — master-data の E2E で確認する(foundation からの引き継ぎ)

## References
- `docs/legacy-analysis/02-business-rules.md`(B・C・D)、`04-migration-notes.md`(A-5、A-17)
- `.kiro/specs/foundation/design.md`(Editor・defineAction・検証部品の契約)
