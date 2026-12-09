# Requirements Document

## Introduction
生コン出荷管理システム(legacy-shukka の Web 刷新)の各機能が共通して使う土台(以下 **Foundation**)の要件を定める。
対象利用者は、後続の機能(master-data、shukka-flow、tanniryo-calc、report-pdf)を開発するチームと、システムを運用する担当者である。
現行仕様は `docs/legacy-analysis/` を一次資料とし、数値の扱い・入力検証・画面操作の挙動を現行どおりに再現できることを目的とする。

## Boundary Context
- **In scope**: システムの起動と動作確認、業務データの保存とスキーマ管理、サンプルデータの投入、業務数値の正確な扱いと丸め、入力検証の共通ルール、設定値の読み書き、共通の画面操作(一覧・入力・登録・削除・コード欄の連動)、同時利用時の整合性、予期しないエラーの扱い
- **Out of scope**: 契約・配合・計量ビンの業務画面(master-data)、出荷予定・実績・動荷重の画面と採番(shukka-flow)、単位量の計算と合否判定(tanniryo-calc)、帳票の PDF 出力(report-pdf)、旧 `shukka.db` からのデータ移行、会社名・工場名の編集画面、認証・権限・監査ログ
- **Adjacent expectations**:
  - 後続の機能は、Foundation の数値・検証・画面操作・設定の機能を再実装せず利用する
  - 出荷No・枝番・伝票No などの採番とキーの規則は shukka-flow が持ち、Foundation は採番の衝突を防げる保存の仕組みまでを提供する
  - 材料区分(セメント・混和材・水・細骨材・粗骨材・混和剤)とビン数の上限は master-data が持つ

## Requirements

### Requirement 1: 起動と動作確認
**Objective:** As a 開発者, I want 手順どおりにシステムを起動し、自動テストと静的チェックを実行できること, so that 後続の機能を安心して積み上げられる

#### Acceptance Criteria
1. When 開発者が定められた起動手順を実行する, the Foundation shall 利用者がブラウザからアクセスできる状態でシステムを起動する
2. When 開発者が定められたテスト手順を実行する, the Foundation shall 自動テストを実行し、成功・失敗を結果として示す
3. When 開発者が定められた静的チェック手順を実行する, the Foundation shall コードの型・書式の検査結果を示す
4. If 起動に必要な設定(データの保存先など)が不足または不正である, then the Foundation shall 起動を中止し、不足している設定の名前を示すエラーを表示する
5. When システムを起動する, the Foundation shall 保存先のデータが未作成であれば、利用可能な状態に自動で整える

### Requirement 2: 業務データの保存とスキーマ管理
**Objective:** As a 開発者, I want 現行の全業務データを保存でき、構造の変更を履歴として管理できること, so that 後続の機能が同じデータ構造を共有できる

#### Acceptance Criteria
1. The Foundation shall 契約、配合、配合表単位量、計量ビン、出荷予定、出荷指示配合値、出荷実績、動荷重、設定の各データを保存できる(構造は `docs/legacy-analysis/01-data-model.md` に従う)
2. When データ構造の変更が定義されている, the Foundation shall 未適用の変更だけを順に適用し、適用済みの変更は再適用しない
3. When 空の保存先に対してデータ構造を適用する, the Foundation shall 全テーブルを作成し、再実行しても結果が変わらない
4. If 同じ主キーのデータを重ねて保存しようとする, then the Foundation shall 保存を拒否し、重複を示すエラーを返す
5. If 同じ出荷日・同じ契約・同じ配合の出荷予定を重ねて保存しようとする, then the Foundation shall 保存を拒否し、重複を示すエラーを返す
6. If 存在しない親データ(契約・配合・ビン・予定・伝票)を参照するデータを保存しようとする, then the Foundation shall 保存を拒否する
7. The Foundation shall 日付を `yyyy-MM-dd`、時刻を `HH:mm` の形式で保存し、並べ替えや範囲指定で日付・時刻の順序どおりに扱う
8. The Foundation shall 業務上の小数値を、保存・取り出しの前後で桁と値を変えずに保存する(例: `3.30` は `3.30` のまま)
9. When 複数のデータを一括で更新する, the Foundation shall 全体を成功か全体を取り消しのどちらかにする

### Requirement 3: サンプルデータの投入
**Objective:** As a 開発者または運用担当者, I want 架空のサンプルデータを投入できること, so that 画面・計算・帳票を現行と比較して確認できる

#### Acceptance Criteria
1. When 利用者がサンプルデータの投入を明示的に実行し、保存先が空である, the Foundation shall 現行のサンプルと同じ種類・件数のデータ(設定 9、ビン 13、契約 6、配合 5(配合表単位量 39 行)、出荷予定 15、出荷指示配合値 2、出荷実績 36、動荷重 66 バッチ)を保存する
2. If 保存先にすでに業務データがある, then the Foundation shall サンプルデータを投入せず、投入しなかった理由を表示する
3. The Foundation shall サンプルデータに架空のデータのみを含め、実在の顧客・取引先・個人を示す情報を含めない
4. The Foundation shall サンプルデータに、現行のサンプルが意図して含む検証用のケース(合否判定の不合格、判定の境界値、同日・同契約で枝番が分かれる予定、骨材 3 ビンの配合、混和材ありの配合)を含める
5. When サンプルデータの投入が途中で失敗する, the Foundation shall 投入前の状態に戻す
6. The Foundation shall サンプルデータの投入を、通常の起動では自動で行わない

### Requirement 4: 業務数値の正確性と丸め
**Objective:** As a 後続機能の開発者, I want 現行と同じ結果になる数値の演算・丸め・表示ができること, so that 計算結果と帳票が現行と一致する

#### Acceptance Criteria
1. The Foundation shall 業務数値(量・単位量・比率・差)を、2進浮動小数の誤差が入らない方法で加減乗除する
2. When 数値を指定した小数桁に丸める, the Foundation shall 四捨五入(0 から遠ざかる方向、-0.5 は -1)で丸める
3. When 丸める対象が値なし(空)である, the Foundation shall 値なしのまま返す
4. When 丸めた結果が負のゼロになる, the Foundation shall ゼロとして扱い、表示にも負の符号を出さない
5. When 数値を表示する, the Foundation shall 表示桁を「ビンの小数桁」と「保存された値の実際の小数桁」の大きい方にそろえ、保存値を丸めて表示しない
6. If 小数を持つ数値が、2進浮動小数の形で渡される, then the Foundation shall その値を業務数値として受け付けず、エラーとして扱う
7. The Foundation shall 小数点を常にピリオドで扱い、利用者の地域設定に左右されない

### Requirement 5: 入力検証の共通ルール
**Objective:** As a 利用者, I want 入力の誤りが項目ごとに分かりやすく示されること, so that 誤った値が保存されない

#### Acceptance Criteria
1. If 必須項目が空欄または空白のみである, then the Foundation shall 「〜を入力してください。」の形でその項目の未入力エラーを示す
2. If 文字列項目が、前後の空白を除いた長さで最大桁数を超える, then the Foundation shall 「〜は N 文字以内で入力してください。」の形でエラーを示す
3. If 数値項目が、指定の整数桁数・小数桁数に合わない、または負の値・全角数字・指数表記を含む, then the Foundation shall その項目のエラーを示す
4. If 小数桁数が 0 の数値項目に小数点が含まれる, then the Foundation shall その項目のエラーを示す
5. If 日付項目が `yyyy-MM-dd` の形でない、または年が 2000〜2099 の範囲外である, then the Foundation shall 例(2026-12-01)を添えてエラーを示す
6. If 時刻項目が `HH:mm`(00:00〜23:59)の形でない, then the Foundation shall 例(08:30)を添えてエラーを示す
7. If コード項目(契約コード・配合番号)が半角英数字とハイフン以外を含む, then the Foundation shall その項目のエラーを示す
8. If 必須の選択項目が未選択である, then the Foundation shall 「〜を選んでください。」の形でエラーを示す
9. While 表示した保存値を変更していない, the Foundation shall その値を、表示した桁数までの小数として有効と扱う
10. When 利用者が新たに値を入力する, the Foundation shall ビンの小数桁を上限とする小数桁数で検証する
11. When 入力が検証に失敗する, the Foundation shall 誤りのある項目を特定して利用者に示し、データを保存しない
12. The Foundation shall 入力の検証を、画面での入力時とサーバーでの保存時の両方で同じルールで行う

### Requirement 6: 設定値の読み書き
**Objective:** As a 後続機能の開発者, I want 合否判定基準などの設定を共通に読み書きできること, so that 各機能が同じ設定値を参照できる

#### Acceptance Criteria
1. When 設定値を読み出し、その設定が未登録または数値でない, the Foundation shall 既定値(合否判定基準 0、差の小数桁 0、会社名は空)を返す
2. When 設定値を保存する, the Foundation shall 同じ設定がすでにあれば更新し、なければ新規に登録する
3. If 合否判定基準の材料区分が 1〜6 の範囲外である, then the Foundation shall 読み書きを拒否する
4. If 差の小数桁が 0〜2 の整数でない, then the Foundation shall 保存を拒否する
5. If 合否判定基準が 0 以上の数値(小数可、符号・桁区切り・指数表記は不可)でない, then the Foundation shall 保存を拒否する
6. The Foundation shall 会社名・工場名の編集画面を提供しない(設定値として読み出せることのみを保証する)

### Requirement 7: 共通の画面操作
**Objective:** As a 利用者, I want 一覧を見ながら入力欄で登録・更新・削除する共通の操作ができること, so that どの業務画面でも同じ操作で使える

#### Acceptance Criteria
1. The Foundation shall 業務画面で使える、一覧と入力欄と「新規」「登録」「削除」「閉じる」の操作を組み合わせた共通の画面構成を提供する
2. When 利用者が一覧の行を選ぶ, the Foundation shall その行の内容を入力欄に表示し、更新の状態にする
3. When 利用者が「新規」を押す, the Foundation shall 入力欄を初期状態にし、新規の状態にする
4. While 更新の状態である, the Foundation shall キー項目を変更できない(読み取り専用)状態にする
5. When 利用者が登録または削除を実行する, the Foundation shall 実行前に確認を求め、削除の確認では「いいえ」を既定の選択にする
6. If 新規の状態で、すでに存在するキーを登録しようとする, then the Foundation shall 「すでに登録されています」の趣旨のエラーを示し、既存のデータを上書きしない
7. If 更新対象のデータが他の利用者によってすでに削除されている, then the Foundation shall 「ほかの利用者が削除した可能性がある」ことを示すエラーを表示する
8. When 利用者がコード欄に入力して確定する, the Foundation shall 前後の空白と英字の大文字小文字を無視してマスタと照合し、完全一致を優先して、見つかればコード欄をマスタの表記に直して一覧の選択と連動させる
9. When 利用者がコンボ(一覧からの選択)を選ぶ, the Foundation shall コード欄にそのコードを表示する
10. If コード欄が空のまま登録しようとする, then the Foundation shall 「〜を入力するか、一覧から選んでください。」の趣旨のエラーを示す
11. If コード欄の入力がマスタに存在しない, then the Foundation shall 「未登録の〜です」の趣旨のエラーを示し、入力した値を欄に残す
12. When 登録・更新・削除が完了する, the Foundation shall 一覧を最新の内容に更新して結果を利用者に示す

### Requirement 8: 同時利用時の整合性
**Objective:** As a 運用担当者, I want 複数の利用者が同時に操作してもデータが壊れないこと, so that 現場で安心して使える

#### Acceptance Criteria
1. While 複数の利用者が同時に操作している, the Foundation shall 保存したデータを、途中の状態や不整合な状態で他の利用者に見せない
2. If 複数の利用者が同じ番号の採番を同時に行おうとする, then the Foundation shall 重複した番号を保存せず、衝突した側に再試行または失敗を示す
3. If 他の利用者の更新と競合して保存に失敗する, then the Foundation shall 失敗したことと再度操作が必要なことを利用者に示す
4. The Foundation shall 利用者の端末からデータの保存先を直接操作させず、システムを通してのみデータを読み書きできるようにする
5. The Foundation shall データの保存先をサーバー上の1か所に置き、複数のサーバーが同じ保存先を共有する構成をサポートしない

### Requirement 9: 予期しないエラーの扱い
**Objective:** As a 利用者または運用担当者, I want 予期しない失敗が分かりやすく示され、原因を後から調べられること, so that 業務を止めずに対応できる

#### Acceptance Criteria
1. If 処理中に予期しないエラーが発生する, then the Foundation shall 利用者に原因を特定できない内部情報を出さず、処理に失敗したことを示すメッセージを表示する
2. When 予期しないエラーが発生する, the Foundation shall 発生時刻・操作・原因の詳細を運用担当者が確認できる記録として残す
3. If 保存先に接続できない, then the Foundation shall 接続できないことを利用者に示し、データを部分的に保存しない
4. The Foundation shall エラーの記録に、パスワードなどの秘密情報を含めない
5. While エラーが発生している, the Foundation shall 他の利用者の操作を継続できる状態に保つ
