# Brief: report-pdf

## Problem
現行の帳票は GDI+ の座標描画と Windows の「Microsoft Print to PDF」に依存しており、Web ではそのまま使えない。端末によらず同じレイアウトで出力する必要がある。

## Current State
現行は `TanniryoPrint` / `NonyushoPrint` とレイアウト定数(`TanniryoLayout` / `NonyushoLayout`)。仕様は `03-reports-and-calc.md` の §4・§5。

## Desired Outcome
- 単位量計量印字記録(A4縦、複数伝票、複数ページ)と納入書(A5横、1伝票1ページ)を、サーバー側で PDF 生成してブラウザで表示・ダウンロードできる
- レイアウト(余白・列幅・行高・フォントサイズ・罫線・改ページ規則)が現行と同等で、日本語が正しく出る

## Approach
pdfkit で座標指定描画する。レイアウト定数は1か所に集約して描画と分離する。フォントは Noto Sans Mono CJK JP の単体 OTF/TTF を埋め込み、全角=1/半角=0.5 の等幅見積りを、実測(`widthOfString`)で確認する。

## Scope
- **In**: 単位量計量印字記録のレイアウト・改ページ(行の縮小と次ページ送り、計算式の配置)、「不合格」の太字+枠、納入書の項目組み立て(累計、記号、水セメント比、水結合材比)とレイアウト、PDF のファイル名規則、プレビュー画面(拡大率、ダウンロード)
- **Out**: 単位量の計算(tanniryo-calc)、伝票の登録(shukka-flow)

## Boundary Candidates
- レイアウト定数と描画の分離
- 単位量計量印字記録の描画
- 納入書のデータ組み立て(純粋関数)と描画
- PDF 配信(Route Handler)とプレビュー画面

## Out of Boundary
- 印刷ダイアログ・プリンター設定(ブラウザ側に任せる。HardMargin 補正は不要)

## Upstream / Downstream
- **Upstream**: tanniryo-calc、shukka-flow、master-data
- **Downstream**: なし

## Existing Spec Touchpoints
- **Extends**: なし
- **Adjacent**: tanniryo-calc(印字行モデル)

## Constraints
- フォントは再配布可能なもの(OFL)。著作権表示とライセンス文を同梱する。現行の MS Gothic は使えない
- フォントの差で折り返しや縮小の挙動が変わる。現行の出力との目視比較を受け入れ基準に含める
- 要判断: 納入書の「スラッジ固形分率」「着時刻」は常に空欄、備考1行目は固定文言(A-9)。現行どおりにするか決める
- 要判断: 納入書の記号は呼び方(空白区切りの語)から取る。規則外の形の扱いを決める(A-8)
- 会社名の編集画面が現行に無い(A-2)。帳票に出る会社名の設定方法を requirements で決める
- 保存先の検証(拡張子 .pdf、無効文字の拒否)は、サーバー生成では「ファイル名の安全なエスケープ」に置き換える
