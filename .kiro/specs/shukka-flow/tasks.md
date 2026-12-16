# Implementation Plan

- [x] 1. 土台: 共通 Editor の追加と、キー・採番・文言の共通定義
- [x] 1.1 共通の編集画面で、登録の結果から通知文言を作れるようにする
  - 登録の通知文言に、固定の文字列だけでなく、登録結果の値から文言を作る関数も指定できるようにする。固定の文字列を指定する従来の使い方は変えない(追加のみ)
  - 結果の値は、成功した登録で返った値をそのまま渡す。削除の通知は変えない
  - 完了条件: 関数を指定した場合に、登録成功の通知に結果の値を使った文言が出ることをテストで確認できる。文字列のままの指定・指定なしの既存の動作と、master-data の 3 画面のテストがすべて通る
  - _Boundary: foundation ui (Editor, useEditorState)_
  - _Requirements: 1.9, 4.5, 4.11_

- [x] 1.2 キーの型・表示形式と、日付の既定値の規則を作る
  - 出荷日・出荷No・枝番・伝票No(累計台数)・バッチ数で、予定・伝票・バッチを識別するキーの型を用意する
  - 出荷No-枝番を「001-01」(3 桁-2 桁のゼロ埋め)で表示する規則と、一覧の選択・FormData で使うキー文字列への変換と復元(往復できる)を用意する
  - 実行環境の今日の日付(日時は引数で受ける)と、`?date=` の値が不正なら既定の日付に置き換える規則を用意する
  - 完了条件: 1・99・999 の表示、キー文字列の往復、不正なキー文字列の拒否、2000〜2099 年の範囲内外の日付の扱い、日時を固定した「今日」をテストで確認できる
  - _Boundary: domain/shukka (keys, dates)_
  - _Requirements: 1.11, 3.1, 4.13, 6.1_

- [x] 1.3 次の番号を決める規則を作る
  - 予定: その日の予定の番号の一覧と契約から、同日・同契約があればその契約の最小の出荷No と、その出荷No の最大の枝番 + 1、なければその日の最大の出荷No + 1 と枝番 1 を返す。出荷No 999 または枝番 99 を超える場合は、上限超過を返す
  - 伝票・バッチ: 番号の一覧(空・空欄を含む)から最大 + 1(空なら 1)を返す。欠番は埋めず、最大番号を消した後は同じ番号が返る
  - 完了条件: 空の日、同日同契約の枝番、新しい契約、最大の出荷No・枝番を消した後の再利用、途中の番号を消した後の欠番、999 と 99 の上限をテストで確認できる。サンプルデータ(同日・同契約で枝番が分かれる例)と一致する
  - _Boundary: domain/shukka (numbering)_
  - _Requirements: 1.5, 1.6, 1.7, 1.10, 2.8, 2.9, 4.5, 4.12, 5.7, 5.8, 7.2, 9.4, 9.5_

- [x] 1.4 予定・伝票・バッチの固定文言を domain に用意する
  - 予定の重複(出荷No-枝番入り)、出荷No・枝番の上限超過、予定に伝票がある削除拒否(件数入り)、伝票にバッチがある削除拒否(バッチ数入り)、予定・伝票が存在しない、予定がない日の案内、伝票がない日の案内を、現行と同じ趣旨で用意する
  - バッチ数の重複(次の番号入り)、当日累計バッチ数の重複(使っているバッチ入り)、全ビンが空欄、設定値と計量値の片方だけ、表面水率だけ・骨材以外の表面水率の文言を用意する
  - 完了条件: 番号・件数・次の番号が文言に差し込まれることをテストで確認できる。後続のタスクは文言のファイルを編集しない(並行タスクでの競合を避けるため。足りない文言が見つかったら、そのタスクはブロックとして報告し、1.4 の範囲として追記する)
  - _Boundary: domain/shukka (messages)_
  - _Requirements: 1.3, 1.7, 2.3, 2.5, 4.2, 4.10, 5.4, 7.1, 7.4, 7.5, 8.3, 8.6, 8.8_

- [x] 1.5 出荷系のテスト用の共通の下ごしらえを用意する
  - 一時のデータベース(マイグレーション適用済み)、契約・配合・ビンのマスタ行、予定・伝票・バッチの行を、SQL で直接入れる補助関数、2 つの接続を同じ一時データベースに開く補助関数(待ち時間を短くした設定を選べる)を、テストから共有できる形で用意する。置き場所は、網羅率の対象外になる `tests/` の下にする
  - 補助関数は他の spec の本体コード(repo)を呼ばない(後続の並行タスクが、互いのデータの読み書きに依存しないようにするため)
  - 完了条件: 補助関数で作ったデータが外部キー付きで入ること、片方の接続が書き込み中のとき、もう片方の書き込みが待ち時間の後に「使用中」のエラーになることを、このタスクのテストで確認できる(同期のドライバのため、同時の実行ではなく、書き込み中の接続を 1 つ保持して確認する)
  - _Boundary: tests (shukka fixtures)_
  - _Requirements: 1.10, 4.12_

- [x] 2. domain: 入力規則(純粋ロジック)
- [x] 2.1 (P) 予定の入力規則を作る
  - 出荷日(必須・日付)、契約と配合のコード(必須)、予定数量(必須・整数 3 桁・小数 2 桁・0 より大きい)、開始時刻(必須・時刻)、備考(任意・200 文字以内)を検証する。新規か更新かの区別と、更新で使う出荷No・枝番を受ける
  - 一覧と画面が使う予定の行の型(現場名・呼び方は空になりうる)と、登録結果の型(採番した出荷日・出荷No・枝番)をここで定義する(ui は server を import できないため)
  - 完了条件: 各項目の境界値(整数 3 桁・小数 2 桁の上限と超過、0、24:00、2000 年未満・2099 年超、備考 200 と 201 文字)で、期待どおりの成功と項目別エラーになることをテストで確認できる
  - _Boundary: domain/shukka (plan)_
  - _Depends: 1.2, 1.4_
  - _Requirements: 1.1, 1.2, 3.4, 3.5_

- [x] 2.2 (P) 伝票の入力規則を作る
  - 車番(必須・10 文字以内)、製造量(必須・整数 2 桁・小数 2 桁・0 より大きい)、発時刻(必須・時刻)を検証する。新規では予定のキー、更新では伝票のキーを受ける
  - 一覧と画面が使う伝票の行の型と、登録結果の型(予定のキー・伝票No・当日伝票累計台数)、伝票の画面に渡す文脈の型(その日の予定の選択肢と、予定ごとの次の伝票No・出荷日の次の当日伝票累計台数の目安。画面に渡せる単純なオブジェクトと配列で表す)をここで定義する
  - 完了条件: 車番 10 と 11 文字、製造量の桁・0・負数、発時刻の境界で、期待どおりの成功と項目別エラーになることをテストで確認できる
  - _Boundary: domain/shukka (ticket)_
  - _Depends: 1.2, 1.4_
  - _Requirements: 4.6, 4.7, 6.3_

- [x] 2.3 (P) バッチのヘッダの入力規則と、当日累計バッチ数の検査の要否を作る
  - 当日累計バッチ数(必須・1 以上の整数・3 桁以内)、バッチ数(必須・1 以上の整数・2 桁以内)、計量時刻(必須・時刻)、練量(必須・整数 2 桁・小数 2 桁・0 より大きい)を検証する
  - 新規なら当日累計バッチ数の重複を調べ、更新で当日累計バッチ数を変えていないときは調べない、という判定を純粋関数にする
  - 一覧と画面が使うバッチの行の型と、登録結果の型(伝票のキー・バッチ数)、バッチの画面に渡す文脈の型(その日の伝票の選択肢と、伝票ごとの次のバッチ数・出荷日の次の当日累計バッチ数の目安。画面に渡せる単純なオブジェクトと配列で表す)をここで定義する
  - 完了条件: 当日累計バッチ数 0・1・999・1000、バッチ数 0・1・99・100 の境界と、新規・更新(変更なし・変更あり)の判定の組み合わせをテストで確認できる
  - _Boundary: domain/shukka (batch)_
  - _Depends: 1.2, 1.4_
  - _Requirements: 7.3, 7.6, 7.10, 9.7_

- [x] 2.4 (P) バッチの明細(ビンごとの入力)の検査を作る
  - 設定値と計量値は、両方入れるか両方空欄。片方だけなら入力されていない側のエラー。整数 5 桁、小数はビンの桁以内で、表示したまま変更していない値は表示している桁まで許す
  - 表面水率は空欄可・整数 2 桁・小数 1 桁。設定値と計量値が空で表面水率だけの入力はエラー。骨材(細骨材・粗骨材)以外のビンに入力があればエラー
  - 保存対象が 0 行(全ビン空欄)ならエラー。入力のあるビンだけを保存の対象として返す。設定値は入力のまま文字列で保持し、計算しない
  - 明細の入力・保存済み・表示するビン(ビン番号・小数桁・材料区分・表示名)の型、表面水率を入力できる材料区分(細骨材・粗骨材)の判定、保存済みの値を表示する桁(ビンの桁と保存値の桁の大きいほう。丸めない)の規則をここで定義する
  - 完了条件: 両方入力・両方空・片方だけ、桁の上限、表示した桁の許容、骨材と骨材以外の表面水率、全ビン空欄、保存済みの値の表示桁を、ビンごとの項目別エラーのキー付きでテストで確認できる
  - _Boundary: domain/shukka (batch-details)_
  - _Depends: 1.4_
  - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.11, 8.13_

- [x] 3. server/db: 出荷系のデータの読み書き
- [x] 3.1 (P) 予定のデータの読み書きを作る
  - 予定のある出荷日(新しい順)、出荷日の予定(出荷No・枝番の順、現場名・呼び方は結合して付ける。マスタに見つからなくても行を落とさない)、その日の番号の一覧、同日・同契約・同配合の予定の検索を用意する
  - 予定の追加・更新(数量・開始時刻・備考のみ)・削除(指示配合値を先に削除)と、予定ごとの伝票の件数を用意する
  - 完了条件: 並び順、マスタ欠落時の空欄、更新で他の項目が変わらないこと、削除で指示配合値も消えること、伝票がある予定の削除が外部キーで拒否されることを、一時 DB のテストで確認できる
  - _Boundary: server/db (plans-repo)_
  - _Depends: 1.2, 1.3, 1.5, 2.1_
  - _Requirements: 1.3, 1.4, 2.5, 2.6, 2.7, 3.1, 3.3, 3.5, 10.3_

- [x] 3.2 (P) 伝票のデータの読み書きを作る
  - 出荷日の伝票(発時刻 → 出荷No → 枝番 → 伝票No の順)、伝票のある最新の出荷日、予定ごとの次の伝票No と、出荷日の次の当日伝票累計台数の目安(当日伝票累計台数が空のデータも扱う)を用意する
  - 予定の存在の確認(あれば契約・配合を返し、なければ「予定がない」を示す)、伝票の存在の確認(バッチの保存で使う)、予定から契約・配合を写して伝票を追加する、車番・製造量・発時刻のみの更新、伝票ごとのバッチ数の件数、削除を用意する
  - 完了条件: 並び順、空の日、最大の番号を消した後の次の番号、予定・伝票が存在しない場合に、それぞれ「ない」を示すこと、契約・配合が予定の値で写ること、更新で伝票No・当日伝票累計台数が変わらないこと、バッチのある伝票の削除が外部キーで拒否されることを、一時 DB のテストで確認できる
  - _Boundary: server/db (tickets-repo)_
  - _Depends: 1.2, 1.3, 1.5, 2.2_
  - _Requirements: 4.1, 4.3, 4.8, 4.9, 5.4, 5.5, 6.2, 6.3, 10.3_

- [x] 3.3 (P) バッチの読み取りを作る
  - 出荷日のバッチの一覧(計量時刻(空を先頭)→ 当日累計バッチ数 → 出荷No → 枝番 → 伝票No → バッチ数。ヘッダの値はバッチの中でビン番号が最小の行から取る)と、出荷日のバッチごとの明細の取得を用意する
  - 表示するビン(使用中のビンと、そのバッチに登録済みのビン)、伝票ごとの次のバッチ数と出荷日の次の当日累計バッチ数の目安、別のバッチが使っている当日累計バッチ数の検索、バッチの存在確認を用意する。画面へ渡す側が単純なオブジェクトに直せるよう、結果は一覧・配列で返す
  - 完了条件: 並び順、バッチごとに 1 行になること、未使用ビンでも登録済みなら表示対象に出ること、次の番号の目安、当日累計バッチ数の検索(自分自身を除く)を、一時 DB のテストで確認できる
  - ファイル別の網羅率のしきい値は、同じファイルを書き込み側(3.4)と共有するため、3.4 の完了後に判定する
  - _Boundary: server/db (batches-repo reads)_
  - _Depends: 1.2, 1.3, 1.5, 2.3, 2.4_
  - _Requirements: 7.2, 8.1, 9.6, 10.3_

- [x] 3.4 バッチの置き換え保存と削除を作る
  - バッチの置き換え保存(そのバッチの行を削除し、入力のあるビンの行を、全行に同じヘッダの値で挿入。全体を成功か全体を取り消しのどちらかにする)と、バッチの削除(全ビンの行)を用意する
  - 完了条件: 置き換えでビンの行が増減してもヘッダの値が全行同じであること、入力が空になったビンの行が消えること、途中で失敗すると保存前のままであること、削除で全ビンの行が消えることを、一時 DB のテストで確認できる
  - _Boundary: server/db (batches-repo writes)_
  - _Depends: 1.5, 2.3, 2.4, 3.3_
  - _Requirements: 7.10, 8.9, 8.10, 8.12, 9.2, 10.3_

- [x] 4. server/shukka: 登録・削除のアクション
- [x] 4.1 予定の登録・更新を作る
  - 登録: 契約・配合のコードがマスタに登録されているかを検査し、保存の中で同日・同契約・同配合の重複(出荷No-枝番入り)を拒否してから採番して保存する。結果として採番した出荷日・出荷No・枝番を返す。上限超過は拒否する
  - 更新: 数量・開始時刻・備考だけを更新し、対象がなければ「ほかの利用者が削除した可能性」のエラーにする。再取得は成功時のみ
  - 完了条件: 重複の拒否、2 つの接続から続けて登録したとき、後の側が先の側の保存結果を読んで採番し直して番号が重複しないこと(同一予定なら後の側は重複エラーで 1 件だけ成功)、片方が書き込み中なら使用中のエラーで保存されないこと、最大番号の削除後の再利用、未登録のコードの拒否、更新の項目制限を、一時 DB のテストで確認できる
  - ファイル別の網羅率のしきい値は、同じファイルを削除側(4.2)と共有するため、4.2 の完了後に判定する
  - _Boundary: server/shukka (plan-actions register)_
  - _Depends: 1.2, 1.3, 1.4, 1.5, 2.1, 3.1_
  - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.9, 1.10, 2.1, 2.2, 2.3, 2.8, 2.9, 10.2_

- [x] 4.2 予定の削除を作る
  - 伝票があれば件数付きで拒否する(確認の後に伝票が登録された場合も、保存の中で再確認して拒否)。なければ指示配合値とともに削除する。対象がなければ「ほかの利用者が削除した可能性」のエラーにする
  - 完了条件: 伝票のある予定の削除拒否と件数、確認後に伝票が登録された場合の拒否、削除で指示配合値も消えること、残りの予定の番号が振り直されないことを、一時 DB のテストで確認できる
  - _Boundary: server/shukka (plan-actions remove)_
  - _Depends: 4.1_
  - _Requirements: 2.3, 2.5, 2.6, 2.7, 2.9_

- [x] 4.3 伝票の登録・更新・削除を作る
  - 新規登録: 保存の中で予定の存在を確認し(なければ予定がないエラー)、伝票No(予定の最大 + 1)と当日伝票累計台数(出荷日の最大 + 1)を読み直して決め、契約・配合を予定から写して保存する。結果として採番した番号を返す
  - 更新: 車番・製造量・発時刻だけを更新する。対象がなければ「ほかの利用者が削除した可能性」のエラーにする
  - 削除: バッチがあれば件数付きで拒否(確認の後にバッチが登録された場合も、保存の中で再確認して拒否)。残りの番号は振り直さない
  - 完了条件: 画面の目安と違う番号でも保存の時点の番号で登録されること、2 つの接続から続けて登録したとき、伝票No と当日伝票累計台数が重複しないこと、予定が消えた後の拒否、バッチのある伝票の削除拒否と件数、最大番号の削除後の再利用を、一時 DB のテストで確認できる
  - _Boundary: server/shukka (ticket-actions)_
  - _Depends: 1.2, 1.3, 1.4, 1.5, 2.2, 3.2_
  - _Requirements: 4.5, 4.8, 4.9, 4.10, 4.11, 4.12, 5.1, 5.2, 5.4, 5.5, 5.6, 5.7, 5.8_

- [x] 4.4 バッチの登録・更新を作る
  - ヘッダと、ビンごとの明細(JSON 文字列で受ける。形式不正は項目エラー)を検証し、保存の中で伝票の存在、新規ならバッチ数の重複(次の番号入り)、更新なら対象のバッチの存在(なければ「ほかの利用者が削除した可能性」のエラー)、当日累計バッチ数の重複(必要なときだけ)を確認して、置き換え保存する。全体を成功か全体を取り消しのどちらかにする
  - 完了条件: バッチ数・当日累計バッチ数の重複(変更なしなら調べない)、2 つの接続から続けて同じ番号を登録したとき、後の側が重複エラーになり同じ番号が 2 つのバッチに保存されないこと、伝票が消えた後の拒否、更新対象のバッチが削除済みの場合の拒否、明細の入力検査(全ビン空欄を含む)、置き換えで入力が空になったビンの行が消えること、途中で失敗したら保存前のままであることを、一時 DB のテストで確認できる
  - ファイル別の網羅率のしきい値は、同じファイルを削除側(4.5)と共有するため、4.5 の完了後に判定する
  - _Boundary: server/shukka (batch-actions register)_
  - _Depends: 1.2, 1.3, 1.4, 1.5, 2.3, 2.4, 3.2, 3.3, 3.4_
  - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.8, 7.9, 7.10, 8.9, 8.10, 8.12_

- [x] 4.5 バッチの削除を作る
  - 伝票とバッチ数が一致する全ビンの行を削除し、対象がなければ「ほかの利用者が削除した可能性」のエラーにする。伝票側の参照確認はしない。残りのバッチの番号は振り直さない
  - 完了条件: 全ビンの行が消えること、削除済みを再度削除すると not_found になること、最大番号の削除後に次のバッチで同じ番号が使われることを、一時 DB のテストで確認できる
  - _Boundary: server/shukka (batch-actions remove)_
  - _Depends: 4.4_
  - _Requirements: 9.2, 9.3, 9.4, 9.5_

- [x] 4.6 出荷系のデータがある状態での、マスタの削除の拒否を統合テストで確認する
  - 予定・伝票・バッチを登録した状態で、契約・配合・ビンの削除が、それぞれの使用件数付きで拒否されることを確認する(master-data の削除ガードが、この spec の保存した契約コード・配合番号・ビン番号を数えられること)。master-data の「シード投入済みの DB での削除拒否」のテストと同じ組み立てにする
  - 保存済みの契約・配合・設定値・計量値が、マスタを後から変更しても書き換わらないことと、製造量が予定数量と異なる伝票・練量が製造量と異なるバッチが、そのまま登録できることを確認する
  - 完了条件: 3 つのマスタそれぞれで、出荷系のデータを使った削除の拒否と件数、マスタ変更後の保存値の不変、予定数量と異なる製造量の伝票の登録成功を、一時 DB の統合テストで確認できる
  - _Boundary: tests (shukka-flow × master-data)_
  - _Depends: 4.2, 4.3, 4.5_
  - _Requirements: 10.3, 10.4, 10.5_

- [x] 5. ui: 画面の部品
- [x] 5.1 (P) 出荷日の選択部品を作る
  - 予定の画面では「予定のある出荷日」の選択、実績・動荷重の画面では日付入力(2000-01-01〜2099-12-31)にできる。選ぶと `?date=` を更新して再読み込みする
  - 完了条件: 日付を変えると `?date=` が更新されること、予定のある日がない場合は空の選択になることを、画面テストで確認できる
  - _Boundary: ui/shukka (ShukkaDateField)_
  - _Depends: 1.2_
  - _Requirements: 3.1, 6.1_

- [x] 5.2 (P) 予定の入力画面を作る
  - 共通の編集画面で、出荷日・契約と配合(コード欄とコンボの連動)・予定数量・開始時刻・備考を入力する。更新の状態では出荷日・契約・配合を読み取り専用にする
  - 一覧の列(出荷日、出荷No-枝番、現場名、呼び方、予定数量、開始時刻、備考)を表示し、現場名・呼び方が空でも行を表示する。行を選ぶと入力欄に反映する
  - 登録の確認の文言に出荷No・枝番を入れず、登録後の通知に採番した出荷No-枝番を出す
  - 完了条件: 一覧の列が表示されること、更新でキー項目が読み取り専用になること、削除の確認の既定が「いいえ」であること、確認の文言に番号が含まれないこと、登録後の通知に「001-01」の形で番号が出ること、アクションが未登録のエラーを返したときに、そのエラーが入力欄の近くに表示されることを、画面テストで確認できる(実際の検査は 4.1)
  - _Boundary: ui/shukka (PlanEditor)_
  - _Depends: 1.1, 1.2, 2.1_
  - _Requirements: 1.1, 1.8, 1.9, 2.1, 2.4, 10.1, 10.2_

- [x] 5.3 (P) 伝票の入力画面を作る
  - 新規では、その日の予定(出荷No-枝番、現場名、呼び方)から選ぶ。選ぶと契約・配合と、次の伝票No・当日伝票累計台数の目安を読み取り専用で表示する。予定がなければ案内を出して登録できない状態にする
  - 車番・製造量・発時刻を入力する。更新では車番・製造量・発時刻だけを変えられる。登録後の通知に採番した番号を出す
  - 一覧の列(出荷No-枝番、伝票No、現場名、呼び方、車番、製造量、発時刻、当日伝票累計台数)を表示し、行を選ぶと入力欄に反映する
  - 完了条件: 予定の選択で契約・配合と番号の目安が出ること、予定がないときの案内、更新で項目が限られること、登録後の通知に出荷No-枝番と伝票No が出ることを、画面テストで確認できる
  - _Boundary: ui/shukka (TicketEditor)_
  - _Depends: 1.1, 1.2, 2.2_
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.11, 4.13, 5.3, 6.4_

- [x] 5.4 (P) バッチの明細の入力表を作る
  - ビンごとに設定値・計量値・表面水率を入力する表を作る。表示するビンは、渡されたビンの一覧(使用中 + 登録済み)に従う。表示桁は 2.4 の規則を使い、保存済みの値を丸めて表示しない
  - 骨材以外のビンの表面水率は読み取り専用(灰色)にする。設定値は入力のまま扱い、画面で計算しない
  - 完了条件: 骨材以外で表面水率が入力できないこと、ビンの桁を減らした後でも保存済みの値が桁を失わず表示されること、入力の変更が親に伝わること、入力に誤りがあれば検査の結果の項目別エラーをビンごとに表示できることを、画面テストで確認できる
  - _Boundary: ui/shukka (BatchDetailsTable)_
  - _Depends: 2.4_
  - _Requirements: 8.1, 8.4, 8.7, 8.11, 8.13_

- [x] 5.5 バッチの入力画面を作る
  - 新規では、その日の伝票から選び、バッチ数と当日累計バッチ数の初期値(次の番号の目安)を表示して、どちらも変更できるようにする。更新では伝票とバッチ数を読み取り専用にし、当日累計バッチ数は変更できる
  - 計量時刻・練量の入力と、明細の入力表を組み合わせて、明細を JSON 文字列として送る。その日の伝票が 1 件もなければ案内を出す。削除の確認の既定は「いいえ」
  - 一覧は、バッチごとに 1 行で、当日累計バッチ数、計量時刻、出荷No-枝番、伝票No、バッチ数、練量を表示し、行を選ぶと入力欄と明細に反映する
  - 完了条件: 一覧の列がバッチごとに 1 行で表示されること、初期値の表示と変更、更新での読み取り専用の項目、伝票がない日の案内、明細の入力が送信内容に含まれることを、画面テストで確認できる
  - _Boundary: ui/shukka (BatchEditor)_
  - _Depends: 1.1, 2.3, 5.4_
  - _Requirements: 7.1, 7.2, 7.7, 9.1_

- [x] 6. app: ページと導線
- [x] 6.1 (P) 出荷予定のページを作る
  - `?date=` を検証して(不正なら既定の日付に落とす)、予定のある日の選択と、その日の予定の一覧を読み、予定の入力画面に渡す。今日の予定があれば今日、なければ最新の日を初期の日にし、予定がなければ空で表示する
  - 契約・配合の選択肢を、マスタから読んで入力画面に渡す。登録・削除のアクションを薄く公開し、「閉じる」でトップに戻る
  - 完了条件: ページを開いて既定の日・一覧・空の表示になること、契約・配合の選択肢が渡ること、不正な `?date=` が既定に落ちること、閉じるでトップへ移動することを、ページのテストで確認できる
  - _Boundary: app/shukka/plans_
  - _Depends: 1.2, 3.1, 4.1, 4.2, 5.1, 5.2_
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 10.1_

- [x] 6.2 (P) 出荷実績のページを作る
  - 初期の日を、伝票のある最新の日(なければ今日)にし、その日の伝票の一覧と、その日の予定の選択肢と番号の目安を読み、伝票の入力画面に渡す(Map は画面に渡せないので、2.2 の文脈の型の単純なオブジェクトに直す)
  - 完了条件: 初期の日と一覧の並び順(発時刻 → 出荷No → 枝番 → 伝票No)、予定がない日の案内、閉じるでトップへ移動することを、ページのテストで確認できる
  - _Boundary: app/shukka/tickets_
  - _Depends: 1.2, 3.1, 3.2, 4.3, 5.1, 5.3_
  - _Requirements: 4.1, 4.2, 6.1, 6.2, 6.3_

- [x] 6.3 (P) 動荷重のページを作る
  - 初期の日を、伝票のある最新の日(なければ今日)にし、その日のバッチの一覧、伝票の選択肢、バッチごとの明細と表示するビン、次のバッチ数・当日累計バッチ数の目安を読み、バッチの入力画面に渡す(Map は画面に渡せないので、2.3 の文脈の型の単純なオブジェクトに直す)
  - 完了条件: 一覧の並び順(計量時刻 → 当日累計バッチ数 → 出荷No → 枝番 → 伝票No → バッチ数)、バッチごとに 1 行の列、伝票がない日の案内、閉じるでトップへ移動することを、ページのテストで確認できる
  - _Boundary: app/shukka/batches_
  - _Depends: 1.2, 3.2, 3.3, 4.4, 4.5, 5.1, 5.5_
  - _Requirements: 7.1, 9.6, 9.7_

- [x] 6.4 トップのメニューの「出荷」に 3 つのリンクを足す
  - 出荷予定・出荷実績・動荷重へのリンクを「出荷」のグループに出す。「帳票」は「(準備中)」のままにする
  - 完了条件: メニューに 3 つのリンクが出て、それぞれのページへ移動できること、帳票が準備中のままであることを、画面テストで確認できる
  - _Boundary: app (top page menu)_
  - _Depends: 6.1, 6.2, 6.3_
  - _Requirements: 3.1, 6.1, 9.6_

- [x] 7. 検証: E2E と全体確認
- [x] 7.1 予定 → 伝票 → バッチの通しを E2E で確認する
  - マスタ(契約・配合・ビン)を画面から用意し、予定の登録で出荷No-枝番が通知されること、伝票の登録で番号が通知されること、バッチの登録(ビンごとの明細)ができること、一覧の並びを確認する
  - 最大番号の予定を削除して、次の登録で同じ番号が使われることを確認する。終了時に、バッチ → 伝票 → 予定 → マスタの順に画面から削除して共有 DB を空に戻す(失敗しても後始末が走るようにする)
  - 完了条件: E2E が通り、起動確認(`startup.spec.ts`)の「全業務テーブルが空」も通る。ファイル名は `startup` より前に並ぶ
  - _Boundary: e2e_
  - _Depends: 6.4_
  - _Requirements: 1.9, 2.8, 4.11, 8.1, 8.9, 9.6_

- [x] 7.2 削除の拒否と確認ダイアログを E2E で確認する
  - 伝票のある予定、バッチのある伝票の削除が件数付きで拒否されること、削除の確認の既定が「いいえ」であること、更新で変えられる項目が限られること、当日累計バッチ数の重複が拒否されることを確認する
  - 終了時に共有 DB を空に戻す
  - 完了条件: E2E が通り、画面から削除できない状態が残らない
  - _Boundary: e2e_
  - _Depends: 6.4_
  - _Requirements: 2.1, 2.4, 2.5, 5.3, 5.4, 7.5_

- [x] 7.3 同時登録を E2E で確認する
  - 2 つのブラウザから同じ日に、予定を同時に登録して出荷No-枝番が重複しないこと、同じ予定の同一内容を同時に登録すると 1 件だけが成功すること、伝票を同時に登録して伝票No と当日伝票累計台数が重複しないことを確認する
  - 終了時に共有 DB を空に戻す
  - 完了条件: E2E が通り、番号の重複と欠落が起きない
  - _Boundary: e2e_
  - _Depends: 6.4_
  - _Requirements: 1.4, 1.10, 4.12, 7.9_

- [x] 7.4 チェック・網羅率・ビルド・E2E をすべて通す
  - 型・lint・書式・全テスト、ファイル別の網羅率のしきい値、本番ビルド、E2E をすべて実行し、結果を実装メモに記録する
  - 完了条件: `npm run check`、`npm run coverage`、`npm run build`、`npm run e2e` がすべて終了コード 0 で終わる
  - 検証だけのタスクなので、`_Requirements:_` は付けない(全要件の確認は /kiro-validate-impl で行う)
  - _Depends: 7.1, 7.2, 7.3_

## Implementation Notes

- 1.2: `SHIP_NO_MAX`/`BRANCH_NO_MAX`/`BATCH_NO_MAX` は `keys.ts` が持つ。1.3(numbering)は再定義せず `./keys` から import すること。キー文字列のパーサーは先頭ゼロ・符号付きを拒否する(往復が厳密)。
- 1.4: `shukkaMessages` のキー: planDuplicate(shipDate,{shipNo,branchNo}) / shipNoLimitReached(shipDate) / branchNoLimitReached(shipDate,shipNo) / planDeleteBlocked(ticketCount) / planNotFound / noPlansOnDay / ticketDeleteBlocked(batchCount) / ticketNotFound / ticketPlanMissing / noTicketsOnDay / batchNoDuplicate(batchNo,nextBatchNo) / dailyBatchSeqDuplicate(seq,usedByBatchKey) / batchTicketMissing / batchNotFound / allBinsBlank / weighRequired / settingRequired / surfaceWaterOnly / surfaceWaterNotAggregate。伝票・バッチの「登録しました」通知文は文言ファイルに無く、各 Editor(5.3/5.5)が `messages.registered` の関数で組み立てる。
- 1.5: `tests/shukka-fixtures.ts` の補助関数: openTempDb / openTempDbPair(busy timeout 0〜50ms)/ seedContract / seedMix / seedBin / seedMixBinAmount / seedPlan / seedPlanInstructedAmount / seedTicket / seedBatchRow / seedShipmentChain。`shipment_plans` は UNIQUE(ship_date, contract_code, mix_no) なので、同じ日に複数の予定を作るテストは契約か配合を変えること。`seedTicket`/`seedBatchRow` は親を作らない(外部キーの検証のため)。
- 2.1: `plan.ts` は `planSchema`(mode new|update、update は shipNo/branchNo 必須)・`PlanInput`・`PlanRow`(PlanKey + contractCode, mixNo, plannedQuantity 文字列, startTime, remarks|null, siteName|null, callName|null)・`PlanRegisterOutcome`(= PlanKey)・`toPlanRow(input, {shipNo,branchNo}, {siteName,callName})`。shipNo/branchNo の誤りの文言は foundation の required 文言を流用(画面に出ない隠し項目)。
- 2.2: `ticket.ts` のフィールド名は設計・DB 列に合わせ `vehicleNo`/`producedQuantity`/`departureTime`。`ticketSchema` は planKey(new)または ticketKey(update)の文字列を受け、検査後は `PlanKey`/`TicketKey` オブジェクトに解析済み(他方は null)。型: `TicketRow`(TicketKey + contractCode, mixNo, vehicleNo, producedQuantity, departureTime, dailyTicketSeq, siteName|null, callName|null)、`TicketRegisterOutcome`({planKey, ticketSeq, dailyTicketSeq})、`TicketPlanOption`({planKey 文字列, planNo, contractCode, mixNo, siteName, callName, nextTicketSeq})、`TicketFormContext`({date, plans, nextDailyTicketSeq})。repo の `nextTicketNumbers` の Map は 6.2 でこの形に直す。`planNo` は keys.ts の `formatPlanNo` で作ること。
- 2.3: `batch.ts` は `batchHeaderSchema`(new は ticketKey、update は batchKey の文字列を受け解析済みオブジェクトにする。dailyBatchSeq/batchNo は数値で出力)・`shouldCheckDailySeq`・`BatchRow`(BatchKey + dailyBatchSeq, weighTime|null, batchVolume|null など)・`BatchRegisterOutcome`・`BatchTicketOption`・`BatchFormContext`・`toBatchRow`。**4.4 への申し送り: 更新ではバッチ数を `batchKey` からだけ取り、`input.batchNo` は使わない(画面では読み取り専用。テストで固定すること)。** 3.4 が `BatchHeaderValues` 型を定義する。3.3 は未登録ヘッダでも `dailyBatchSeq` が null にならないことを確認すること。
- 2.4: `batch-details.ts` は `validateBatchDetails(bins, rows, stored?)` が `Result<readonly ValidBatchDetail[]>`(AppError validation。`error.fieldErrors` のキーは `<binNo>.setValue` / `<binNo>.measuredValue` / `<binNo>.surfaceWaterRate` / `<binNo>.binNo` / `rows`。`ROWS_ERROR_KEY` を export)を返す。`allowsSurfaceWater(kind)`(4・5)、`detailDisplayDigits(bin, storedValue)`(`displayDigits` の薄いラッパー)。画面(5.4)は未知のキーも行単位か一覧の要約で表示すること。vitest の worker 終了時に「Timeout terminating forks worker」が稀に出るが終了コードは 0。
- 3.1: `plans-repo.ts`(`PlanFields`/`PlanEditableFields` を repo で定義)。siteName は `contracts.site_name`、callName は `mixes.nominal_name`(LEFT JOIN、無ければ null)。`shipment_plans` の契約・配合・数量・開始時刻は DB 上 nullable で、repo は NULL を空文字に直して返す。`deletePlan` は repo 内でトランザクションを張らない: **4.2 は必ず `runInTransaction` の中で呼び、伝票ありの FK 拒否時に指示配合値の削除が残らない(ロールバックされる)ことをテストで確認すること。**
- 3.2: `tickets-repo.ts` の関数名: `findPlanSource(db, planKey): {contractCode, mixNo} | "none"`(4.3 が保存の中で最初に呼ぶ)、`findTicket(db, ticketKey): TicketKey | "none"`(4.4 が使う)、`NONE`、`insertTicketFromPlan`(予定が無いと素の Error を投げるので、必ず `findPlanSource` の後に同じトランザクションで呼ぶ)、`nextTicketNumbers`(`byPlan` は Map。その日の全予定を含み、伝票が無い予定は 1)、`nextTicketSeqOfPlan`、`nextDailyTicketSeq`、`countBatchesOfTicket`(DISTINCT batch_no)、`deleteTicket`(トランザクションなし)。`TicketRow.dailyTicketSeq` は DB の NULL を 0 で返す(6.x で 0 を空欄表示にするか判断)。
- 3.3: `batches-repo.ts`(読み取りのみ。3.4 が書き込みを同じファイルに追記)。関数: `listBatchesOfDate`、`loadBatchDetailsOfDate`(Map: batchKeyToString → BatchDetailStored[])、`listDetailBins`(使用中 + そのバッチの登録済み。ラベルは `ビン{n} {材料名 ?? 記号}`)、`nextBatchNumbers`(`{byTicket: Map(ticketKeyToString→次のバッチ数), dailySeq}`)、`findDailySeqOwner`(自分を除く。NULL は一致しない)、`batchExists`。`BatchRow.dailyBatchSeq` は DB の NULL を 0 で返す(6.x で空欄表示にするか判断)。6.3 が Map を単純なオブジェクトに直す。ファイル別網羅率は 3.4 の後に判定。
- 3.4: `batches-repo.ts` に `replaceBatch(db, key, header: BatchHeaderValues, rows: readonly ValidBatchDetail[]): void`(内部で `db.transaction` を使い、アクションの BEGIN IMMEDIATE の中ではセーブポイントになる。失敗は再 throw)と `deleteBatch(db, key): number`(0 なら 4.5 が not_found にする)を追加。`BatchHeaderValues` = `{dailyBatchSeq:number; weighTime:string|null; batchVolume:DecimalText|null}`。全ビン空欄の拒否は呼び出し側(4.4)の検査で行う(repo は 0 行でも置き換える)。
- 4.1: `src/server/shukka/plan-actions.ts` は `createPlanActions(deps)` → `{ register }` と既定の `planActions`(revalidate は `/shukka/plans`)。4.2 は同じファイルに `remove` を追加する。登録の FormData は `mode`(new|update)+ planSchema の項目(update は shipNo/branchNo)。契約・配合は `checkCodeSelection` で保存の中で解決し、マスタの綴りに直してから重複確認・採番・保存する(大文字小文字違いは吸収)。未登録のエラーのキーは入力項目名 `contractCode` / `mixNo`。
- 4.2: `planActions.remove` の入力は FormData の `planKey`(`planKeyToString` の文字列 `yyyy-MM-dd|出荷No|枝番`。5.2/6.1 はこれを送る)。伝票ありの拒否は kind `reference`(件数入り)。
- 4.3: `src/server/shukka/ticket-actions.ts` は `createTicketActions(deps)` → `{register, remove}` と既定の `ticketActions`(revalidate `/shukka/tickets`)。register の FormData は `mode` + ticketSchema の項目(new は `planKey` 文字列、update は `ticketKey` 文字列)。remove は FormData の `ticketKey`(`ticketKeyToString` の文字列)。予定が無いときは kind `not_found` + `ticketPlanMissing`、バッチありの削除拒否は kind `reference`(件数入り)。
- 4.4: `src/server/shukka/batch-actions.ts` は `createBatchActions(deps)` → `{register}` と既定の `batchActions`(revalidate `/shukka/batches`)。4.5 が同じファイルに `remove` を追加する。FormData: `mode`、batchHeaderSchema の項目(new は `ticketKey`、update は `batchKey` の文字列。更新のバッチ数は batchKey のみから取る)、明細は JSON 文字列 `rows`(形式不正は `rows` の項目エラー)。`validateBatchDetails` の実際の引数順は `(bins, stored, inputs)`。検査の順は 伝票→バッチ→明細→当日累計バッチ数。ヘッダと rows のエラーは同時に返る。
- 4.5: `batchActions.remove` の入力は FormData の `batchKey`(`batchKeyToString` の文字列 `yyyy-MM-dd|出荷No|枝番|伝票No|バッチ数`)。対象が無ければ not_found。伝票側の参照確認・番号の振り直しはしない。(4.5 は差分が小さいため、親が差分を直接確認するインラインレビューで承認)
- 4.6: `src/server/shukka/master-guard.test.ts`(契約・配合・ビンの削除拒否+件数、マスタ変更後の保存値の不変、予定数量と異なる製造量の登録成功)。テストのみで差分が小さいため、親が確認するインラインレビューで承認。
- 5.1: `ShukkaDateField` は `{mode:"select"; value; options?} | {mode:"input"; value}`。`usePathname()` + `router.push(`${pathname}?date=…`)`(有効な日付のときだけ)。テストでは `next/navigation` の useRouter/usePathname をモックする。select で value が options に無いときはブラウザが先頭を表示するので、ページ(6.x)が `resolveDate` で既定日を決めて渡すこと。(小さな部品なので親が確認するインラインレビューで承認)
- 5.2: `PlanEditor` の props は `rows: PlanRow[]`、`shipDate`(新規フォームの初期値)、`contractOptions`/`mixOptions`、`register`、`remove`、`onClose`。登録後に更新状態へ移るとき採番結果を ref(`lastOutcome`)に持つ(レビュー済み・誤った予定を更新/削除する経路は無い)。出荷日は `type="date"` ではなくテキスト入力。登録確認の文言は Editor の既定。通知は `登録しました。出荷No-枝番: 001-01`。**5.3/5.5 も同じ作りに揃えること。**未テスト(後で足してよい): 登録直後の削除、別の行を選んで戻る、登録後の 新規。
- 5.3: `TicketEditor` の props は PlanEditor と同じ作り(`context: TicketFormContext`、`rows`、`register`、`remove`、`onClose`)。日付は `ShukkaDateField`(input)を内蔵。予定が 1 件も無く伝票も無い日は Editor を出さず、案内(`noPlansOnDay`)と 閉じる だけを出す。レビュー指摘(新規登録直後に 契約・配合 が空欄になる)は修正済みで、登録後に values が空なら選択中の予定から補う。
- 5.4: `BatchDetailsTable` は制御コンポーネント(props: `bins`、`values: readonly BatchDetailInput[]`、`errors`、`onChange(values)`。`stored` prop は無い)。**5.5 は初期値を `initialDetailValues(bins, stored)`(保存済み値を表示桁まで 0 埋め・丸めない)で作り、同じ `stored` を `validateBatchDetails(bins, stored, inputs)` にも渡すこと。**onChange は表示中の全ビンぶんの配列を返す(空のビンは空行)。表面水率の入力欄は骨材以外では読み取り専用(灰色)。エラーのキー `<binNo>.*` は行ごと、`rows`・未知のキー・表示していないビンのエラーは表の上の要約に出る。
- 5.5: `BatchEditor` の props は `context: BatchFormContext`、`rows: readonly BatchRow[]`、`detailsByBatch: Record<batchKeyToString, BatchDetailStored[]>`、`binsByBatch: Record<batchKeyToString | NEW_BATCH_BINS_KEY("new"), BatchDetailBin[]>`(`NEW_BATCH_BINS_KEY` は BatchEditor.tsx から export)、`register`、`remove`、`onClose`。**6.3 のページは、新規用の表示ビン(使用中のみ)を "new" キーに、既存バッチごとの表示ビン(使用中+登録済み)をそのバッチのキーに入れて渡すこと。**Map は渡せないので Record に直す。登録・更新の FormData は mode、dailyBatchSeq、batchNo、weighTime、batchVolume、`rows`(全ビンぶんの `{binNo,setValue,measuredValue,surfaceWaterRate}` の JSON。空のビンも含む)、ticketKey(new)/batchKey(update)。未テスト(任意): 明細が全ビン空欄のときの `rows` 要約表示。
- 6.1: `src/app/shukka/plans/{page,actions,PlansScreen}` を作成。`searchParams` は Promise(await する。配列なら先頭)。既定日は 今日の予定があれば今日 → 無ければ予定のある最新日 → 無ければ今日。**サーバーのタイムゾーンで「今日」が決まるため、運用では `TZ=Asia/Tokyo` を設定すること(7.4 の確認事項 / 運用メモ)。**契約・配合の選択肢は既存の `listContractOptions`/`listMixOptions`(ラベルは現場名・呼び方)。予定の日付選択(select)は予定のある日だけが選択肢で、今日に予定が無いときは value が選択肢に無いため、ブラウザは先頭を表示する(表示と実際の日付がずれる既知の癖)。(親が確認するインラインレビューで承認)
- 6.2: `src/app/shukka/tickets/{page,actions,TicketsScreen}`。日付欄は TicketEditor が持つのでページ側には置かない。既定日は伝票のある最新日、無ければ今日。(親が確認するインラインレビューで承認)
- 6.3: `src/app/shukka/batches/{page,actions,BatchesScreen}`。新規用の表示ビンは `listDetailBins(db, [])`(使用中のみ)を "new" キーに、既存バッチは `listDetailBins(db, そのバッチの保存済み明細)` をそのバッチのキーに入れる。日付欄は BatchEditor が持つ。既定日は伝票のある最新日、無ければ今日。(親が確認するインラインレビューで承認)
- 6.4: トップのメニュー「出荷」に出荷予定・出荷実績・動荷重の 3 リンクを追加(帳票は準備中のまま)。小さい変更のため親が直接実装し、RED→GREEN と check・coverage の終了コード 0 を確認した(独立レビューなし)。
- 7.1: `e2e/shukka-flow-main.spec.ts`(固定日 2026-01-15、契約 FLOWC1/2、配合 FLOWMIX1/2、ビン 1・2。afterAll で バッチ→伝票→予定→マスタ の順に画面から削除)。**E2E で実害のある不具合を発見・修正: Server Component のページが `use client` ファイル(BatchEditor.tsx)から定数 `NEW_BATCH_BINS_KEY` を import すると値にならず、新規バッチの明細表が空になっていた。定数を `src/ui/shukka/batch-bins-key.ts` に移した。vitest は Server/Client の境界を通らないので検出できない(7.2 以降も、ページが client ファイルから値を import していないかに注意)。**同一契約・同一日の 2 件目の予定は新しい出荷No ではなく次の枝番(001-02)になる。`npm run e2e` 27 件 exit 0、`npm run check` exit 0。(親が確認するインラインレビューで承認)
- 7.2/7.3: `e2e/shukka-flow-guards.spec.ts`(8 件)、`shukka-flow-concurrent.spec.ts`(4 件、2 つのブラウザで同時に「はい」を押す)、共通ヘルパー `e2e/shukka-helpers.ts`。`npm run e2e` 39 件 exit 0、`--repeat-each=3` で 36 件が安定して通った。同時登録の安定性は SQLite の BEGIN IMMEDIATE と busy timeout による直列化に依存する。7.1 の spec には同じヘルパーの複製が残っている(後で整理してよい)。同時のバッチ登録(7.9)は対象外。(親が確認するインラインレビューで承認)
- 7.4: 2026-12-16 に `npm run check`・`npm run coverage`・`npm run build`・`npm run e2e`(39 件)がすべて終了コード 0。運用メモ: サーバーは `TZ=Asia/Tokyo` で動かすこと(「今日」の判定がサーバーの時刻に依存するため)。
- 後続対応(検証の課題 1・2): `todayText` を日本時間(Asia/Tokyo)固定にした(サーバーの TZ に依存しない。上の 6.1 の「TZ=Asia/Tokyo を設定」の運用メモは不要になった)。`ShukkaDateField(select)` は、表示中の日が options に無いとき新しい日順の位置に足して選ぶ(上の 6.1 の「ずれる癖」は解消)。
- 後続対応(検証の課題 3・4): ビン削除のガードが `plan_instructed_amounts` も数えるようにした(master-data。`findBinUsage` に `instructedRows` を追加、`binDeleteBlocked` の第 3 引数)。小数桁を減らすときの確認は従来どおり指示量を数えない。バッチの同時登録(7.9)を `shukka-flow-concurrent.spec.ts` に追加(同一伝票・別伝票で同じ番号を同時に登録 → 1 件だけ成功し、もう一方は batchNoDuplicate / dailyBatchSeqDuplicate)。`npm run e2e` 41 件 exit 0。
