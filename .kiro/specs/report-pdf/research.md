# Research & Design Decisions: report-pdf

## Summary
- **Feature**: report-pdf(単位量計量印字記録 A4 縦 / 納入書 A5 横 のサーバー側 PDF 生成)
- **Discovery Scope**: Complex Integration(現行レイアウトの再現 + 外部ライブラリ + 既存 3 spec への接続)。フル調査。
- **調査日**: 2026-12-17

### Key Findings
- 現行のレイアウトは定数と式がコードにそのまま書かれており、移植できる(`TanniryoLayout.Keisan` / `MakeGyoIchi` / `MakeShiki`、`NonyushoLayout.Keisan`)。文字幅は GDI+ の実測だが、等幅フォントなので「全角=サイズ、半角=半分」の見積りで列幅・縮小を決められる。
- pdfkit 0.21.0(MIT、2026-11-20 更新)は、`serverExternalPackages` の設定なしで Next.js 16.5 の Route Handler(Turbopack ビルド)で動いた。標準フォントの AFM は JS に内蔵され、`.afm` を `fs` で読まない。登録フォントだけを使うには、コンストラクタの `font` オプションにパスを渡す。
- 日本語等幅フォントは **BIZ UDGothic**(OFL、単体 TTF、4.67MB)が、実測で全角:半角 = 2:1・半角カナも欠けない・PDF が小さい(約 10KB)。Noto Sans Mono CJK JP(16.4MB、PDF 約 62KB)も同じ結果で、第 2 候補。
- PDF の自動検証には pdfjs-dist(legacy ビルド)が Vitest の node 環境で動き、ページ数・文字・座標を取り出せる。

## Research Log

### 現行のレイアウト仕様(レガシー C# の読み取り)
- **Context**: 現行の再現が最優先のため、`03-reports-and-calc.md` §4・§5 の要約では足りない式を一次資料で確認した。
- **Sources**: `legacy-shukka/src/LegacyShukka/Report/` の `TanniryoLayout.cs`、`TanniryoPrint.cs`、`TanniryoPrint.Hyo.cs`、`NonyushoLayout.cs`、`NonyushoPrint.cs`、`NonyushoData.cs`、`ChohyoHojo.cs`
- **Findings**:
  - 単位は 1/100 インチ(u)。A4 は 827×1169、A5 横は 827×583。pdfkit のポイントへは 1u = 0.72pt
  - 縮小は「行の高さ = 13.5 × tateBairitsu(下限 0.8、1 ページ目の空きだけで決める)」「文字 = max(5, 8 × min(縦倍率, 横倍率))」。行の高さは全ページ共通
  - ブロック(同種の行のまとまり)単位で次ページへ送る。ページ先頭(`y > top`)には必ず 1 行以上置く。ブロックが 1 ページより大きければ途中で送る
  - 計算式は、最終表ページの下に入れば同じページ、入らなければ次ページの先頭(列見出しの位置から)に置く。そのページは表を描かない
  - 「(つづき)」は伝票の 2 ページ目以降(全角かっこ)。通し番号は全伝票を通した 1 始まり
  - 罫線の太さ(u): 外枠・列見出しの下 1.2、ブロック区切り 0.6、ブロック内の点線 0.4。判定の最初の行・逆算の最初の行の上は太線。骨材の結合セルの中は縦線なし
  - 不合格: 太字 + 余白 1.5・線幅 1.0 の矩形枠
  - 納入書は、座標が定数から決まる(標準 A5: 表の外枠 `(35, 122, 757, 280)`、右上枠 `(532, 70, 260, 44)`、認印 `(572/682, 412)`)
  - DrawMoji(文字を枠に収める共通処理)は、枠より広ければ `max(minSize, size × 枠幅 / 文字幅)` に 1 回だけ比例縮小する。下限を超えたらはみ出す
  - 納入書の配合表 13 列の見出しは、計量印字記録の列名(`GetRetsuMei`。例: 粗骨材①)。ビンのない列も見出しは出し、値は空欄
- **Implications**: レイアウト計算を「数値だけの純粋関数」にして、結果を描画命令(テキスト・線・矩形)の配列で返せば、PDF を作らずに現行の式との一致をテストできる。

### pdfkit と Next.js 16 の Route Handler
- **Sources**: npm レジストリ(pdfkit 0.21.0、@types/pdfkit 0.17.7、fontkit 3.1.1)、Next.js `server-external-packages.jsonc`、スクラッチパッドでの実測(next 16.5.2、Node 24.22.3)
- **Findings**:
  - 設定なしで `next build` / `next start` に成功し、`/api/pdf` は動的ルートになり、PDF が返った。PDF の日本語は pdfjs で取り出せた
  - `@types/pdfkit` が必須(pdfkit 本体は型を同梱しない)
  - `font: fontPath` をコンストラクタに渡すと、標準フォント(Helvetica)の読み込みが起きない
  - `bufferPages: true` で総ページ数を後から描ける(今回は不要)
  - 日本語ファイル名は `filename="…"`(ASCII)と `filename*=UTF-8''…` を併記する
  - `exports` の `node` 条件が無いと `pdfkit.browser.mjs` に解決される。実行は成功したが、本番ビルドで意図どおりに解決されているかは E2E で確認する(リスク R-1)
- **Implications**: `next.config.ts` は変更しない(E2E が落ちたら `serverExternalPackages` に pdfkit・fontkit を足す)。フォントはアプリ直下の `assets/fonts/` に置き、`process.cwd()` 基準で読む。standalone 出力は使っていない。

### 日本語等幅フォント
- **Sources**: googlefonts/morisawa-biz-ud-gothic、notofonts/noto-cjk(`Sans/Mono`)、google/fonts(M PLUS 1 Code、IBM Plex Sans JP)、be5invis/Sarasa-Gothic
- **Findings**(10pt での `widthOfString` 実測):

| フォント | 形式・サイズ | 全角 | 半角英数 | 半角カナ | 備考 |
|---|---|---|---|---|---|
| BIZ UDGothic Regular | TTF 4.67MB | 10 | 5 | 5 | 2:1。pdfjs で全文字取得。PDF 約 10KB |
| Noto Sans Mono CJK JP Regular | OTF 16.4MB | 10 | 5 | 5 | 2:1。PDF 約 62KB |
| M PLUS 1 Code | 可変 TTF 3.9MB | 10 | 5 | 5 | 半角カナ・全角コロンが欠ける |
| IBM Plex Sans JP | TTF 2.4MB | 10 | 約 6.5 | 5 | 比例フォントで不可 |
| Sarasa Mono J | TTC / 7z のみ | — | — | — | 単体 TTF なし。未実測 |

  - BIZ UDGothic のライセンスは OFL 1.1。同梱するのは `OFL.txt` と著作権表示。`OFL.txt` 冒頭の URL が mincho のリポジトリを指している(本文の食い違い。そのまま同梱する)
  - BIZ UDGothic には Bold の静的 TTF があり、「不合格」の太字に使える(R-2: 実装時に取得を確認する)
- **Decision**: **BIZ UDGothic**(Regular と Bold)。steering の第一候補(Noto Sans Mono CJK JP)は第 2 候補にする。理由は、実測で同じ 2:1 を満たし、サイズが約 1/3.5(PDF も 1/6)で、帳票向けの UD 書体であるため。
- **Implications**: steering `tech.md` の記述を、実装の最後に更新する。

### ブラウザ内蔵 PDF 表示
- **Findings**: `next start` の既定では `X-Frame-Options` も `Content-Security-Policy` も付かないので、同一オリジンの `<iframe>` で埋め込める。`Content-Disposition: inline` が必須。ダウンロードは `attachment`。
- **Implications**: PDF のルートに `X-Frame-Options: DENY` 等を付けない。将来 `proxy.ts` で一括付与するときは再確認する(Revalidation Trigger)。

### PDF の自動検証
- **Findings**: pdfjs-dist 6.5.438 の `legacy/build/pdf.mjs` が Node 24 + Vitest 5.1.2(node 環境)で動く。`numPages`、`getTextContent()`(`str`、`transform[4,5]`、`width`)、`getMetadata()`(日本語の Title)が使える。座標は左下原点。`str` は描画した文字列の単位で返る。
- **Implications**: pdfjs-dist は devDependency。描画の中身の検証は「描画命令」の単体テストが主で、PDF の検証はページ数・ファイル名・文字の有無・座標の対応のスモークに絞る。

### 既存コードとの接続(コードベース調査)
- tanniryo-calc: `buildResults(db, condition)` が `BuildResult`(`tickets[].table: PrintTable | null`)を返す。`FORMULA_LINES`(22 行)、`warningLines`、`parseCondition`、`conditionToSearchParams`、`rawToSearchParams` がある。`readDefaults` は `page.tsx` 内のローカル関数なので共有化が要る
- shukka-flow: 出荷実績は `/shukka/tickets`。選択状態は共通の `Editor`(`useEditorState`)の内側にあり外に出ていない。`ActionBar` に拡張点がない。キー型は `TicketKey` と `ticketKeyToString` / `parseTicketKey`
- master-data: `findContract`、`loadMixDetail`、`listBins`、`readCompanyName` がある。不足は「伝票 1 件の `TicketRow`」「同じ予定の伝票の一覧」「工場名の読み取り」
- 列割り当ては `assignColumns(input: TicketInput)`(`domain/tanniryo/columns.ts`)。納入書の 13 列にも同じ割り当てを使う。15 列の列名(`GetRetsuMei` 相当)は新システムに無い
- ESLint の層ルール: `src/server/report/` 専用の制限はなく、domain ← (server, ui) ← app の規則に従う
- 既存の Route Handler は `src/app/api/health/route.ts` だけで、`export const dynamic = 'force-dynamic'` + `GET()` の形

## Architecture Pattern Evaluation

| 案 | 概要 | 長所 | 短所 | 判断 |
|---|---|---|---|---|
| A: 描画命令を挟む(採用) | 純粋関数がレイアウトを「描画命令の配列」にし、pdfkit の薄い描画器が解釈する | レイアウトを PDF 抜きで特性化テストできる。pdfkit への依存が 1 ファイルに閉じる。現行の式との一致を数値で確認できる | 命令の型を 1 つ足す | **採用** |
| B: pdfkit に直接描く | レイアウトと描画を同じ関数で行う | ファイルが少ない | 式の検証に PDF の解析が要る。座標のテストが重い。steering の「定数と描画の分離」に反する | 却下 |
| C: HTML/CSS を PDF 化 | ヘッドレスブラウザで印刷 | 実装は軽い | 現行の座標・縮小・ブロック改ページの再現が困難。サーバーに実行環境が要る | 却下 |

## Design Decisions

### Decision: レイアウトは「描画命令」を返す純粋関数にする
- **Context**: 要件 6.8 は、行の高さの計算とページ数を描画と一致させることを求める。要件 9.2 は現行の式との一致を求める。
- **Alternatives**: 案 B(直接描画)、案 C(HTML)
- **Selected**: 案 A。`PageDrawing { widthU, heightU, commands }` を返す
- **Rationale**: ページ数と命令の座標がデータとして取り出せ、テストが数値の比較で済む
- **Trade-offs**: 文字の縦中央・縮小などの規則を命令側に寄せる必要がある(下限 5pt の縮小は命令の生成時に決め、描画器は「渡されたサイズで描く」だけにする)
- **Follow-up**: 描画器でテキストの縦中央に使う高さ(ascent)の求め方を確認する

### Decision: PDF は「プレビュー画面(Server Component)」+「PDF 本体(Route Handler)」の 2 段にする
- **Context**: 要件 1.7・1.10 は、PDF に載せない伝票と警告を画面で利用者に示すことを求める。PDF 本体のレスポンスにはメッセージを載せられない。
- **Selected**: プレビュー画面が条件を検証し、結果の要約(載せなかった伝票・警告・ダウンロードのリンク)と、PDF を表示する `<iframe>` を出す。PDF 本体は `/api/report/...` が条件から再計算して返す
- **Rationale**: 画面側で誤り・0 件・計算できない伝票を日本語で示せる。PDF 本体は `inline` と `attachment` を出し分けるだけで済む
- **Trade-offs**: 計算を 2 回する(画面と PDF)。件数は伝票数十件の規模なので許容する
- **Follow-up**: 実測で遅ければ、PDF 本体だけに計算を寄せる

### Decision: 納入書の「選択中の伝票」は `Editor` の拡張で受け取る
- **Context**: 要件 2.2・2.3 は、一覧で選んだ伝票を使い、未選択ならその画面にメッセージを出すことを求める。選択状態は `Editor` 内部にある。
- **Selected**: `EditorProps` に任意の `extraActions?: (context: { selectedKey: K | null }) => ReactNode` を足し、`ActionBar` に差し込む。納入書ボタンは `ui/report/` の部品として、未選択のときは自分でメッセージを出す
- **Trade-offs**: shukka-flow の共通部品を 1 か所変える(下位互換の任意 prop)。shukka-flow の要件(納入書ボタンは report-pdf が作る)に沿う
- **Follow-up**: shukka-flow の Editor のテストが変わらず通ることを確認する

### Decision: フォントは BIZ UDGothic の Regular と Bold をリポジトリに同梱する
- **Selected**: `assets/fonts/` に TTF 2 本と `OFL.txt`、出所と SHA-256 を書いた `README.md` を置く
- **Rationale**: 「不合格」の太字と枠が要件 5.8。疑似太字ではなく実フォントを使う。サーバーでの取得に外部通信を要さない
- **Trade-offs**: リポジトリが約 9MB 増える

## Risks & Mitigations
- **R-1**: 本番ビルドで pdfkit が `browser` 条件に解決され、PDF が作れない → E2E(`next build` + `next start`)で PDF を取得して確認する。失敗したら `serverExternalPackages` に追加する
- **R-2**: BIZ UDGothic Bold の取得元・ライセンス表記の確認が漏れる → フォント取得タスクで、公式リポジトリの `fonts/ttf/` から取得し、SHA-256 と出所を `README.md` に残す
- **R-3**: フォントの字形・文字幅が MS Gothic と違い、列幅に収まる文字数が変わる → 見積り幅(全角=サイズ、半角=半分)は現行と同じ式なので、縮小の判定は変わらない。字形の違いは目視比較で記録する(要件 9.3、9.4)
- **R-4**: 列名(`GetRetsuMei`)の規則を新システムに持っていない → 現行の `TanniryoCalc.GetRetsuMei` を読んで規則を確認し、テストで固定する
- **R-5**: 点線(.NET の DashPattern `{2, 2}` = 線幅の 2 倍の線と空き)を pdfkit に換算する → `dash(2 × 線幅(pt), { space: 2 × 線幅(pt) })` を使い、目視で確認する(推測を含む)
- **R-6**: 結合セルの「不合格」(結合行に出る場合の中央寄せ)の挙動 → 現行は結合行で不合格を出さない(骨材の合否は区分計の列 1 つに出る)ので、中央寄せの式は結合セルにも使う

## References
- `docs/legacy-analysis/03-reports-and-calc.md` §4・§5、`04-migration-notes.md` P-1〜P-8
- pdfkit: https://www.npmjs.com/package/pdfkit / BIZ UDGothic: https://github.com/googlefonts/morisawa-biz-ud-gothic / pdfjs-dist: https://www.npmjs.com/package/pdfjs-dist
