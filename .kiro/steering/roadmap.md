# Roadmap

## Overview
legacy-shukka(C# WinForms + SQLite の生コン出荷管理)を、Next.js(TypeScript)の Web システムに刷新する。
現行仕様は `docs/legacy-analysis/` に整理済みで、これが一次資料。**現行の業務ルールと計算結果の再現を最優先**とし、仕様の曖昧点は spec 作成時に判断して記録する。

## Approach Decision
- **Chosen**: 業務ドメイン別の縦割り(5 spec)。計算ロジックは UI・DB に依存しない純粋関数として先に固め、レガシーのサンプルデータでの特性化テストで検証する
- **Why**: 単位量計算は純粋関数で独立して検証できる。帳票は計算結果に依存するため依存順が自然。横断部分(10進演算・採番・入力検証)を基盤に集められる
- **Rejected alternatives**:
  - 画面別(約10 spec): 共通基盤の重複と境界の曖昧化が起きやすい
  - 3 spec に集約: 1 spec が20タスクを超えやすく、並行作業しにくい

## Scope
- **In**: マスタ(契約・配合・計量ビン)、出荷予定・実績・動荷重、単位量計算と合否判定、帳票2種の PDF 出力
- **Out**: 旧 `shukka.db` からのデータ移行(サンプルデータのみのため不要)、出荷指示配合値の入力画面(現行どおり作らない)。認証・権限・監査は現行に無く、要否は別途判断(本 roadmap のスコープ外)

## Constraints
- Next.js(App Router、TypeScript strict)。Next.js は**最新のパッチ版**を使う(2025年末に重大な脆弱性があったため。社内サーバーでも例外にしない)
- 業務数値は10進演算(decimal.js 等)のみ。丸めは四捨五入(0から遠ざかる方向)で、丸める行は現行の指定どおり
- SQLite を継続。**DB ファイルはアプリサーバーのローカルディスクに置き**、端末はブラウザ経由のみで接続する(WAL はネットワーク共有上で動作しない)。複数サーバーでの DB 共有は不可。`busy_timeout` を設定する
- ネイティブモジュール(better-sqlite3)は、サーバー側で `npm ci` する(開発機の node_modules を持ち込まない)
- PDF は pdfkit を第一候補とする(pdf-lib 本家は更新停止)。帳票フォントは Noto Sans Mono CJK JP の単体 OTF/TTF(.ttc は避ける)。全角=1/半角=0.5 の幅は実測で確認する
- 現行のサンプルデータ(DbInitSample)を、計算の特性化テストの基準データに使う

## Boundary Strategy
- **Why this split**: 純粋ロジック(計算)、永続データ(マスタ・出荷)、出力(帳票)で変更理由が異なるため
- **Shared seams to watch**:
  - 材料区分とビン→帳票の列割り当て(master-data と tanniryo-calc の境界)
  - 採番とキー型(shukka-flow が所有し、tanniryo-calc・report-pdf が参照)
  - 丸めと桁(foundation の10進ユーティリティを全 spec が共有)
  - 納入書の「累計」「記号」の算出(report-pdf が持つ。元データは shukka-flow と master-data)

## Specs (dependency order)
- [x] foundation -- プロジェクト雛形、DBスキーマと接続、10進演算・丸め、入力検証、共通UI部品、サンプルデータ投入。Dependencies: none
- [ ] master-data -- 契約・配合(配合表単位量への反映を含む)・計量ビンのマスタ管理。Dependencies: foundation
- [ ] shukka-flow -- 出荷予定・出荷実績(伝票)・動荷重の登録と、出荷No/枝番/伝票No/バッチの採番。Dependencies: foundation, master-data
- [ ] tanniryo-calc -- 単位量の順算・逆算、〔A〕〔B〕、差と合否判定、出力条件。Dependencies: foundation, master-data, shukka-flow
- [ ] report-pdf -- 単位量計量印字記録(A4縦)と納入書(A5横)のサーバー側 PDF 生成。Dependencies: tanniryo-calc, shukka-flow, master-data
