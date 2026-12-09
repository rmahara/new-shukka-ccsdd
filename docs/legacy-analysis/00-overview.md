# 00. システム概要(生コン出荷管理 / LegacyShukka)

対象: `legacy-shukka/src/LegacyShukka`(パスはすべてこの配下の相対パス)。事実はコードから読み取れたものだけ。推測は「推測」と明記する。

## 1. システム概要

| 項目 | 内容 | 根拠 |
|---|---|---|
| 種別 | C# WinForms デスクトップアプリ(.NET `net10.0-windows`、WinExe) | LegacyShukka.csproj:4-7 |
| DB | SQLite(`Microsoft.Data.Sqlite` 10.0.15)。ファイル名 `shukka.db`、既定の場所は exe と同じフォルダ | LegacyShukka.csproj:13、Common/DbAccess.cs:16,21 |
| 配布 | 自己完結・単一ファイル・win-x64 | Properties/PublishProfiles/win-x64.pubxml |
| 起動 | `DbInit.Init()` で DB がなければ作成しサンプルデータ投入、その後 `FrmMenu` を起動。DB 準備に失敗するとメッセージを出して終了 | Program.cs:26-35 |
| 例外 | 画面で拾えない例外は「エラーが発生しました」を出して続行 | Program.cs:16-21 |
| 認証・ユーザー | ログイン・ユーザー管理に相当するコードは、読んだ範囲に見当たらない | (全 .cs を確認) |
| 業務 | 生コンクリートの出荷予定、出荷実績(伝票)、バッチごとの計量記録(動荷重)を管理する。契約・配合・計量ビンのマスタを持つ。帳票は「単位量計量印字記録」と「レディーミクストコンクリート納入書」 | FrmMenu.Designer.cs:56-168、Report/TanniryoPrint.cs:17、Report/NonyushoLayout.cs:113 |

## 2. 画面一覧と遷移

画面はすべて `ShowDialog`(モーダル)で開く。`FrmMenu` 以外は閉じるとメニューに戻る。(FrmMenu.cs:69-80)

```mermaid
flowchart TD
  Program["Program.Main\n(DbInit.Init)"] --> Menu["FrmMenu 生コン出荷管理"]
  Menu -->|マスタ| Keiyaku["FrmKeiyaku 契約マスタ(現場情報)"]
  Menu -->|マスタ| Haigo["FrmHaigo 配合情報"]
  Menu -->|マスタ| Bin["FrmBin 計量ビンマスタ"]
  Menu -->|出荷| Yotei["FrmYotei 出荷予定"]
  Menu -->|出荷| Jisseki["FrmJisseki 出荷実績"]
  Menu -->|出荷| Dokaju["FrmDokaju 動荷重(表面水含む)"]
  Menu -->|帳票| TJoken["FrmTanniryoJoken 単位量計量印字記録 出力条件"]
  Jisseki -->|納入書ボタン| NPrev["FrmNonyushoPreview 納入書プレビュー(印刷/PDF)"]
  TJoken -->|プレビューボタン| TPrev["FrmTanniryoPreview 単位量計量印字記録プレビュー(印刷)"]
  Menu -->|終了| Exit["Close"]
```

| 画面(クラス) | 画面タイトル/ボタン名 | 役割 | 根拠 |
|---|---|---|---|
| FrmMenu | 生コン出荷管理 | 起点。グループ「マスタ」「出荷」「帳票」と「終了」。固定サイズ 680x306 | FrmMenu.cs:22-64、FrmMenu.Designer.cs:56-183 |
| FrmKeiyaku | 契約マスタ(現場情報) | 契約コード単位の施工者・現場情報の CRUD | Master/FrmKeiyaku.cs |
| FrmHaigo | 配合情報 | 配合ヘッダと、ビンごとの単位量・比率の登録。「配合表単位量に反映」ボタンあり | Master/FrmHaigo.cs、HaigoHanei.cs |
| FrmBin | 計量ビンマスタ | ビン番号 1〜13 の材料区分・材料名・小数桁・使用/未使用・記号 | Master/FrmBin.cs |
| FrmYotei | 出荷予定 | 出荷日・契約・配合・予定数量・開始時刻の登録。出荷No-枝番を自動採番 | Shukka/FrmYotei.cs |
| FrmJisseki | 出荷実績 | 予定の子としての伝票(車番・製造量・発時刻)の登録。「納入書」ボタン | Shukka/FrmJisseki.cs:150-161 |
| FrmDokaju | 動荷重(表面水含む) | 伝票のバッチごと・ビンごとの設定値/計量値/表面水率の登録 | Shukka/FrmDokaju.cs |
| FrmTanniryoJoken | 出力条件 | 出荷日範囲・出荷No 範囲・合否判定基準・差の桁・基準印字の指定 | Report/FrmTanniryoJoken.cs |
| FrmTanniryoPreview | プレビュー | 拡大率 6 段階、前後ページ、印刷 | Report/FrmTanniryoPreview.cs |
| FrmNonyushoPreview | プレビュー | 拡大率、印刷、PDF 出力(保存後に既定アプリで開く) | Report/FrmNonyushoPreview.cs |

### 共通の画面動作
- マスタ・予定・実績・動荷重は「一覧 + 入力欄 + 新規/登録/削除/閉じる」の同じ型。登録・削除は確認ダイアログを出し、削除は既定ボタンを「いいえ」にする。(Common/GamenUtil.cs:42-47)
- 入力エラーは MessageBox を出し、その欄にフォーカスして全選択する。(GamenUtil.cs:18-30)
- フォントは MS UI Gothic 14pt に統一し、作業領域に収める。(Common/GamenFont.cs:12-15,38-64)
- 契約コード・配合番号は「テキスト欄 + コンボ」を連動させる。(Common/CodeComboRendo.cs)

## 3. 画面名・略語の意味(コードから読み取れた範囲)

| 略語 | 意味 | 根拠 |
|---|---|---|
| Yotei | 予定(出荷予定) | FrmYotei.cs:8 |
| Jisseki | 実績。実体は「伝票」(1台分の出荷) | FrmJisseki.cs:8 |
| Dokaju | 動荷重(表面水含む)。画面上の項目は、バッチごと・ビンごとの設定値/計量値/表面水率。「動荷重」という語の由来はコードに説明がない(推測: 計量機の動的計量記録の意) | FrmDokaju.cs:6-13、FrmDokaju.Designer.cs:398-420 |
| Bin | 計量ビン(材料の貯蔵ビン)。ビン番号は「貯蔵ビンの並びで、配合表の順とは別」 | Common/DbInitSample.cs:72 |
| Haigo | 配合。「配合情報」は配合ヘッダ(M_HAIGO)と単位量(M_HAIGO_TANNI) | FrmHaigo.cs:7-12 |
| Keiyaku | 契約(現場情報) | FrmKeiyaku.cs:6-7 |
| Tanniryo | 単位量(kg/m³ の配合量)。帳票名は「単位量計量印字記録」 | Report/TanniryoPrint.cs:17 |
| Nonyusho | 納入書 | Report/NonyushoLayout.cs:113 |
| Hanei | 反映(入力した単位量を比率で分けて配合表単位量にする処理) | Master/HaigoHanei.cs:5-9 |
| Settei | 設定(M_SETTEI) | Common/Settei.cs:5-8 |
| Marume | 丸め(四捨五入) | Common/Marume.cs |
| Rendo | 連動(コード欄とコンボの連動) | Common/CodeComboRendo.cs:6-14 |
| Ruikei Daisu | 累計台数。その予定の何台目か。画面・帳票では「伝票No」 | Common/ShukkaKey.cs:75-94 |
| Tojitsu Ruikei Daisu | 当日伝票累計台数(その出荷日の伝票の通し番号) | Common/DbInit.cs:110 |
| Ruikei Batch No | 当日累計バッチ数(その出荷日の製造順の通し番号) | Shukka/FrmDokaju.cs:9-12 |
| Hyomensui | 表面水(骨材の表面水率 %) | Common/ZairyoKbn.cs:47 |
| Yoseki Warimashi | 容積割増(例 1.015)。配合ごと | Master/FrmHaigo.cs:22-24 |
| Jun-san / Gyaku-san | 順算 / 逆算。順算は指示配合値から設定値、逆算は計量値から配合値を求める | Report/TanniryoCalc.Junsan.cs:5-8 |

## 4. コード構成

総行数は Designer を含めて約 15,000 行(bin/obj/publish 除外)。

| フォルダ/ファイル | 内容 |
|---|---|
| Program.cs / FrmMenu.cs | 起動とメニュー |
| Common/ | DbAccess(SQLite 接続・パラメータ・トランザクション)、DbInit*(DDL・サンプル・旧版 DB 移行)、ShukkaKey(キー型 YoteiKey / DenpyoKey)、NyuryokuCheck、Marume、Settei、ZairyoKbn、GamenUtil、GamenFont、CodeComboRendo、ComboList、DbHojo |
| Master/ | FrmKeiyaku、FrmHaigo(+ .Db)、FrmBin(+ .Db)、HaigoHanei(反映の計算。DB を使わない) |
| Shukka/ | FrmYotei、FrmJisseki(+ .Db)、FrmDokaju(+ .Db) |
| Report/ | TanniryoCalc(+ .Junsan、.Inji)、TanniryoModel、TanniryoLayout、TanniryoPrint(+ .Hyo)、TanniryoJokenCheck、FrmTanniryoJoken、FrmTanniryoPreview、NonyushoData、NonyushoLayout、NonyushoPrint、FrmNonyushoPreview、ChohyoHojo |

### 構造上の特徴(事実)
- 画面クラスが DB 呼び出しと入力チェックを直接持つ。SQL は `DbAccess` の静的メソッド経由で、サービス層・リポジトリ層はない。(Common/DbAccess.cs:8)
- 計算ロジックは `TanniryoCalc.Keisan`、`HaigoHanei.Hanei`、`NonyushoData.Kumitate` に分離されている。いずれも DB を使わない純粋関数。(Report/TanniryoCalc.cs:325、Master/HaigoHanei.cs:55、Report/NonyushoData.cs:196)
- 設計書(「設計書 5」「設計書 7-2」)への言及がコメントにあるが、設計書そのものは対象フォルダにない。(Common/DbInitIkoKey.cs:7、Report/NonyushoData.cs:45)

## Confidence & Gaps
- Designer.cs は Text/MaxLength/HeaderText だけ grep で確認した。コントロール配置・タブ順は未確認。
- 「設計書」の内容は不明。SME に確認したい。
