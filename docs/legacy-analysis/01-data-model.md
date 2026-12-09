# 01. データモデル

出典: Common/DbInit.cs(CreateSql)、DbInitIko.cs、DbInitIkoKey.cs、DbAccess.cs。

## 1. 型と保存形式の規約(事実)
- 小数の列は **TEXT**(例 `"3.30"`)で保存し、C# の decimal で読み書きする。整数の列(番号・桁・フラグ)は INTEGER。(Common/DbInit.cs:38-39、DbAccess.cs:9-12)
- `DbAccess.P` は decimal を InvariantCulture の文字列にし、double/float は例外にする。(DbAccess.cs:58-69)
- SQL 内で小数列を数値比較・並べ替えするときは `CAST(列 AS NUMERIC)` を使う。(DbAccess.cs:11-12、Shukka/FrmDokaju.Db.cs:48,83)
- 日付は TEXT `yyyy-MM-dd`、時刻は TEXT `HH:mm`。(NyuryokuCheck.cs:13-16)
- `ForeignKeys=false`、`Pooling=false` で接続する。DDL に FOREIGN KEY はない。(DbAccess.cs:32-33)
- 参照整合性は画面側の削除前チェックだけで守る(02 の各削除ルール参照)。
- 1 回の SQL ごとに接続を開閉する。まとめて更新する処理だけ `RunInTransaction` を使う。(DbAccess.cs:42-47,126-130,167-181)

## 2. テーブル定義

### M_KEIYAKU(契約マスタ) DbInit.cs:45-52
| 列 | 型 | 備考 |
|---|---|---|
| KEIYAKU_CD | TEXT NOT NULL PK | 画面上は半角英数字とハイフン、10 桁以内(FrmKeiyaku.cs:12) |
| SEKOSHA_MEI | TEXT | 施工者名(必須・50) |
| GENBA_MEI | TEXT | 現場名(必須・50) |
| GENBA_JUSHO | TEXT | 100 |
| TEL | TEXT | 20、半角数字とハイフン |
| BIKO | TEXT | 200 |

### M_HAIGO(配合) DbInit.cs:54-64
| 列 | 型 | 備考 |
|---|---|---|
| HAIGO_NO | TEXT PK | 10 桁、コード形式 |
| YOBIKATA | TEXT | 呼び方(必須・30)。例の形は `普通 21-15-20 N`。空白区切りの語を納入書で使う(03 参照) |
| YOBI_KYODO | INTEGER | 呼び強度(整数 3 桁) |
| SLUMP | INTEGER | スランプ cm |
| SAIDAI_SUNPO | INTEGER | 粗骨材の最大寸法 mm |
| CEMENT_SHURUI | TEXT | セメントの種類(30)。**帳票・納入書のコードでは参照されていない**(grep で確認) |
| YOSEKI_WARIMASHI | TEXT(decimal) | 容積割増。必須、0 より大きい、整数 1 桁・小数 3 桁。新規の初期値 1.015 |
| BIKO | TEXT | 200。納入書の備考 2 行目に出る |
| SAIKOTSUZAI_RITSU | TEXT(decimal) | 細骨材率 %。空欄可、0〜100・小数 1 桁。後から列追加(DbInit.cs:162) |

### M_BIN(計量ビン) DbInit.cs:67-74
| 列 | 型 | 備考 |
|---|---|---|
| BIN_NO | INTEGER PK | 画面で 1〜13 に制限(帳票の列が 13 ビン固定のため。FrmBin.cs:15-16,261-274) |
| ZAIRYO_KBN | INTEGER NOT NULL | 材料区分 1〜6(§4) |
| ZAIRYO_MEI | TEXT | 実際の材料名(必須・20)。帳票の「粗骨材①」の列名は持たない |
| KEIRYO_KETA | INTEGER NOT NULL DEFAULT 0 | 計量値の小数桁(0〜4)。丸め・表示桁の基準 |
| SHIYO_FLG | INTEGER NOT NULL DEFAULT 1 | 1 使用 / 0 未使用 |
| BIN_KIGO | TEXT | ビン記号(半角英数字 5 桁以内、大文字小文字無視で重複不可)。例 G1、AE1(FrmBin.Db.cs:14,74-78) |

### M_HAIGO_TANNI(配合表単位量) DbInit.cs:77-84
| 列 | 型 | 備考 |
|---|---|---|
| HAIGO_NO, BIN_NO | PK(複合) | |
| HAIGO_RYO | TEXT(decimal) | 配合情報で入力した単位量 |
| TANNI_RYO | TEXT(decimal) | HAIGO_RYO を比率で分けた「配合表単位量」。**帳票・納入書・設定値計算はこちらを使う** |
| KONGO_HIRITSU | TEXT(decimal) | 配合ごと・ビンごとの比率 %(空欄可、0 超〜100、小数 1 桁) |

### T_YOTEI(出荷予定。親) DbInit.cs:87-97
| 列 | 型 | 備考 |
|---|---|---|
| SHUKKA_BI | TEXT | PK |
| SHUKKA_NO | INTEGER | PK。1〜999 |
| EDABAN | INTEGER | PK。1〜99 |
| KEIYAKU_CD | TEXT | M_KEIYAKU 参照(FK なし) |
| HAIGO_NO | TEXT | M_HAIGO 参照(FK なし) |
| YOTEI_SURYO | TEXT(decimal) | m³。0 超、整数 3 桁・小数 2 桁 |
| KAISHI_JIKOKU | TEXT | HH:mm |
| BIKO | TEXT | 200 |

### T_YOTEI_SHIJI(出荷指示配合値) DbInit.cs:100-107
- PK は SHUKKA_BI + SHUKKA_NO + EDABAN + BIN_NO。列は SHIJI_RYO(TEXT decimal)。
- 行がないビンは配合計画値(M_HAIGO_TANNI.TANNI_RYO)を使う。(DbInit.cs:98-99、Report/TanniryoCalc.cs:604-605)
- **アプリ内にこのテーブルへ INSERT/UPDATE する画面・処理はない**(サンプル投入 DbInitSample.cs:235 と、予定削除時の DELETE FrmYotei.cs:576 のみ)。

### T_JISSEKI(出荷実績=伝票。予定の子) DbInit.cs:111-123
| 列 | 型 | 備考 |
|---|---|---|
| SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU | PK(複合) | RUIKEI_DAISU は予定内の何台目(画面の「伝票No」) |
| KEIYAKU_CD, HAIGO_NO | TEXT | 登録時に予定から写す(INSERT…SELECT。FrmJisseki.Db.cs:123-128) |
| SHA_BAN | TEXT | 車番(必須・10) |
| SEIZO_RYO | TEXT(decimal) | 製造量 m³。0 超、整数 2 桁・小数 2 桁 |
| HATSU_JIKOKU | TEXT | 発時刻 HH:mm |
| TOJITSU_RUIKEI_DAISU | INTEGER | 当日伝票累計台数。その出荷日の最大+1。画面から入力不可 |

### T_DOKAJU(動荷重。伝票の子。1 バッチ x 1 ビン = 1 行) DbInit.cs:128-142
| 列 | 備考 |
|---|---|
| SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU, BATCH_NO, BIN_NO | PK(複合)。BATCH_NO は伝票内の番号 |
| RUIKEI_BATCH_NO | INTEGER。当日累計バッチ数(出荷日内の通し番号。バッチ単位の値を全ビン行に複製) |
| KEIRYO_JIKOKU | TEXT。計量時刻 HH:mm(バッチ単位の値を全ビン行に複製) |
| NERI_RYO | TEXT decimal。練量(バッチ単位の値を全ビン行に複製) |
| SETTEI_CHI | 設定値(ビンごと。**画面で手入力**) |
| KEIRYO_CHI | 計量値(ビンごと) |
| HYOMENSUI_RITSU | 表面水率 %(骨材のみ入力可。整数 2 桁・小数 1 桁) |

「バッチ単位の値を全ビン行に同じ値で入れる」ことは DbInit.cs:127 に明記され、FrmDokaju.Db.cs:176-184 で実装されている。

### M_SETTEI(設定) DbInit.cs:144-148
SETTEI_KEY(PK)、SETTEI_CHI、BIKO。キーは次の通り(Common/Settei.cs:11-20)。

| キー | 意味 | 既定(コード) |
|---|---|---|
| KAISHA_MEI | 帳票の会社名 | なければ空文字 |
| KOJO_MEI | 納入書の工場名 | 起動時に未登録なら初期値を足す(DbInit.cs:174,215) |
| HANTEI_KIJUN_1〜6 | 材料区分ごとの合否判定基準(±%) | 未設定・数値でない場合は 0 |
| GOSA_INJI_KETA | 差(%)の小数桁(0〜2) | 未設定・不正の場合は 0 |

KAISHA_MEI と KOJO_MEI を編集する画面は存在しない。参照・初期投入のみ(grep で確認)。HANTEI_KIJUN と GOSA_INJI_KETA は FrmTanniryoJoken から保存される(FrmTanniryoJoken.cs:179-186)。

## 3. 主キー・採番

```mermaid
erDiagram
  M_KEIYAKU ||--o{ T_YOTEI : "KEIYAKU_CD (FKなし)"
  M_HAIGO ||--o{ T_YOTEI : "HAIGO_NO (FKなし)"
  M_HAIGO ||--o{ M_HAIGO_TANNI : "HAIGO_NO"
  M_BIN ||--o{ M_HAIGO_TANNI : "BIN_NO"
  T_YOTEI ||--o{ T_YOTEI_SHIJI : "日+No+枝番"
  M_BIN ||--o{ T_YOTEI_SHIJI : "BIN_NO"
  T_YOTEI ||--o{ T_JISSEKI : "日+No+枝番"
  T_JISSEKI ||--o{ T_DOKAJU : "日+No+枝番+累計台数"
  M_BIN ||--o{ T_DOKAJU : "BIN_NO"
```

| キー | 構成 | 採番ルール | 根拠 |
|---|---|---|---|
| YoteiKey | 出荷日 + 出荷No(1〜999)+ 枝番(1〜99) | 新規の予定を登録するトランザクション内で採番。同日・同契約の予定があれば、その出荷No(最小)で枝番=その出荷Noの最大+1。なければその日の出荷No 最大+1、枝番 1。上限超過は例外 | ShukkaKey.cs:14-20、Shukka/FrmYotei.cs:454-479 |
| 表示形式 | 「出荷No-枝番」`001-01`(3 桁-2 桁ゼロ埋め) | SQL でも `printf('%03d-%02d')` で生成 | ShukkaKey.cs:29-32,67-70 |
| DenpyoKey | YoteiKey + 累計台数 | 累計台数 = その予定の伝票の最大+1(登録トランザクション内)。画面・帳票の「伝票No」は累計台数の数字(例 2) | ShukkaKey.cs:82-97、FrmJisseki.Db.cs:63,121 |
| キー文字列 | 「出荷No-枝番-累計台数」`001-01-02` | コンボの値・行検索に使う(伝票Noとしては出さない) | ShukkaKey.cs:90-91 |
| 当日伝票累計台数 | T_JISSEKI の列 | 登録時にその出荷日の最大+1 | FrmJisseki.Db.cs:72,122 |
| 当日累計バッチ数 / バッチ数 | T_DOKAJU の列 | 新規時の初期値は、それぞれ出荷日の最大+1 / 伝票内の最大+1。**利用者が変更可能**。重複チェックあり | FrmDokaju.Db.cs:104-117、FrmDokaju.cs:397-413 |

欠番の扱い: 伝票を削除しても残りの番号は振り直さない(欠番)。一番大きい番号を消したときだけ、次の登録で同じ番号が再利用される。(FrmJisseki.Db.cs:154-157)

## 4. コード区分

### 材料区分(M_BIN.ZAIRYO_KBN) Common/ZairyoKbn.cs:9-27,39
| 値 | 名称 | ビン記号の頭 | 帳票の列(0 始まり) | 区分あたりビン数上限 |
|---|---|---|---|---|
| 1 | セメント | C | 0 | 1 |
| 2 | 混和材 | F | 1, 2 | 2 |
| 3 | 水 | W | 3 | 1 |
| 4 | 細骨材 | S | 4, 5, 6(計は 7) | 3 |
| 5 | 粗骨材 | G | 8, 9, 10(計は 11) | 3 |
| 6 | 混和剤 | AE | 12, 13, 14 | 3 |

列の定義は Report/TanniryoCalc.cs:49-57。骨材判定は ZairyoKbn.cs:48-51(表面水率は骨材のみ)。「混和材」(2、粉体)と「混和剤」(6、液体)は名称が 1 字違いなので注意。

### その他の区分
- 使用フラグ SHIYO_FLG: 1 使用 / 0 未使用(画面表示「使用」「未使用」。FrmBin.Db.cs:62)
- 配合表の列名: 「材料区分名 + ①②③」(1 列だけの区分は丸数字なし)、計は「細骨材計」「粗骨材計」。区分内でビン番号の小さい順に①から詰める。(TanniryoCalc.cs:60-81,122-149)

## 5. 旧版 DB の移行ロジック(起動時、同一トランザクション)
Web 版へのデータ移行元は旧版形式の可能性があるため要点を記す。
- `AddRetsuIfNashi`: 後から足した列(T_DOKAJU.KEIRYO_JIKOKU / RUIKEI_BATCH_NO、M_HAIGO.SAIKOTSUZAI_RITSU、M_BIN.BIN_KIGO、M_HAIGO_TANNI.HAIGO_RYO、T_JISSEKI.TOJITSU_RUIKEI_DAISU)を足す。(DbInit.cs:157-183)
- キー作り直し: 旧版の T_YOTEI(YOTEI_NO キー)、T_JISSEKI / T_DOKAJU(出荷No 文字キー、EDABAN なし)を `_KYU` に改名して残し、今の定義で作り直す。(DbInitIkoKey.cs:26,53-74,80-89)
  - 同日・同契約・同配合の旧予定は 1 つに統合する(数量は加算、開始時刻は早い方、備考は「、」連結)。(DbInitIkoKey.cs:150-161)
  - 出荷No は日ごとに契約の初出順、枝番は契約内の初出順に振り直す。(DbInitIkoKey.cs:167-182)
  - 予定のない伝票には備考「移行で作成」の予定を作る。(DbInitIkoKey.cs:20,132-138)
- REAL → TEXT: 小数列が REAL の旧テーブルを、decimal 経由の文字列で作り直す。(DbInitIko.cs:19-26,81-106)
- 比率 0 は空欄に直す。(DbInitIko.cs:53-58)
- 当日伝票累計台数が NULL の伝票は、出荷日ごとに発時刻順で番号を振る。(DbInit.cs:192-212)

## 6. サンプルデータ(DbInitSample)の概要
DB ファイルがなかった初回起動時のみ投入(DbInit.cs:15,21-24)。内容は架空と明記されている(DbInitSample.cs:5)。顧客名等は転記しない。

| 対象 | 件数・種類 |
|---|---|
| 設定 | 9 件(会社名、工場名、判定基準 6 区分、差の桁) |
| ビン | 13 件(粗骨材 3、細骨材 3、水 1、セメント 1、混和材 2、混和剤 3) |
| 契約 | 6 件 |
| 配合 | 5 件(単位量 39 行) |
| 出荷予定 | 15 件(2026-12-01〜12-04、12-07 の 5 日 x 3 件。同日・同契約で枝番が分かれる例を含む) |
| 出荷指示配合値 | 2 行(1 予定の 2 ビンだけ) |
| 出荷実績(伝票) | 36 件 |
| 動荷重 | 66 バッチ(5 日分。合否判定の「不合格」ケースと境界値ケースをコメントで意図的に含む) |

## Confidence & Gaps
- FK を宣言していない理由は不明(推測: SQLite の既定と旧版からの移行の都合)。
- 本番 DB の実データは未確認。件数・NULL の実態は SME か実 DB で要確認。
