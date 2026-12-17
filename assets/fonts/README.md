# 同梱フォント(BIZ UDGothic)

納入書・単位量計量印字記録の PDF に埋め込む日本語等幅フォントです。サーバーが `process.cwd()` 基準で `assets/fonts/` の TTF を読み込みます。

## 同梱するファイル

| ファイル                | サイズ(バイト) | SHA-256                                                          |
| ----------------------- | -------------- | ---------------------------------------------------------------- |
| BIZUDGothic-Regular.ttf | 4667380        | 7d2b48d84ef4e65c9f85bcf65fb1fb41c92b134be641fab6a7141d597c9a92b0 |
| BIZUDGothic-Bold.ttf    | 4638128        | c686d1b05b36d98473d98f67e74e96048a5ad6695de143111b8328b78900006e |

この表の値は `src/server/report/font-assets.test.ts` が実ファイルと照合します。フォントを差し替えるときは、表も更新してください。

## 取得元

- リポジトリ: https://github.com/googlefonts/morisawa-biz-ud-gothic
- 取得したパス: `fonts/ttf/BIZUDGothic-Regular.ttf`、`fonts/ttf/BIZUDGothic-Bold.ttf`(単体 TTF)
- 取得したときの main のコミット SHA: `a58cc6885c32c3a5eee197a28e67a35c05f2648d`(2026-11-10)
- 2 つの TTF が最後に変更されたコミット SHA: `965d8bbf9bc04dbac008adce48ba801ec09c8ecb`
- 取得日: 2026-12-17
- 取得方法: `gh api`(GitHub の contents API)。証明書の検証は通常どおり行っています。

## ライセンス

SIL Open Font License 1.1 です。`OFL.txt` と `AUTHORS.txt` は、公式リポジトリ直下のファイルをそのまま同梱しています(再配布には著作権表示とライセンス全文の同梱が必要です)。

`OFL.txt` の冒頭の URL は、姉妹フォントである BIZ UDMincho のリポジトリ(`morisawa-biz-ud-mincho`)を指しています。公式の原文のとおりなので、書き換えずに同梱しています。

## 同梱する理由

- 現行システムの帳票は MS Gothic で印字していますが、MS Gothic は再配布できないため、同梱できません。
- 帳票は日本語を等幅で並べます。BIZ UDGothic は全角が半角の 2 倍幅で、半角カナも欠けません。
- Bold は、「不合格」を太字で印字するために使います。

## 第 2 候補

Noto Sans Mono CJK JP(OFL)です。BIZ UDGothic と同じ結果(全角:半角 = 2:1、半角カナあり)でしたが、16.4MB と大きく、PDF も大きくなるため、第 2 候補にしています。
