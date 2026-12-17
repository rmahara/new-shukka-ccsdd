# Design Document: report-pdf

## Overview

**Purpose**: 単位量計量印字記録(A4 縦)と納入書(A5 横)を、現行と同等のレイアウトでサーバー側 PDF にし、ブラウザで表示・ダウンロードできるようにする。
**Users**: 出荷担当者が、出力条件画面で結果を確認したあとに単位量計量印字記録を、出荷実績の画面で選んだ伝票の納入書を出力する。
**Impact**: 新しいテーブルは作らない。レイアウト計算(`src/domain/report/`)、PDF 描画(`src/server/report/`)、PDF 本体のルートとプレビュー画面、出力操作の追加(出力条件画面、出荷実績の画面)、同梱フォントを追加する。

### Goals
- 単位量計量印字記録の行の高さ・縮小・ブロック改ページ・計算式の置き場所・罫線が、現行の式のとおりに決まる(要件 4〜6)
- 納入書の項目(累計・記号・比・配合表 13 列)と配置が、現行どおりになる(要件 7、8)
- レイアウトを「描画命令」として PDF 抜きでテストでき、ページ数と描画が一致する(要件 6.8、9.2、9.5)
- PDF を表示・ダウンロードでき、PDF に載せなかった伝票と警告を画面で伝える(要件 1、2、3)

### Non-Goals
- 単位量の計算・合否判定・印字行の組み立て(tanniryo-calc)、伝票・動荷重の登録(shukka-flow)、マスタ(master-data)
- 画面側の拡大率・ページ送り・印刷の操作(ブラウザ内蔵の PDF 表示に任せる)
- 印字可能領域の補正、用紙・プリンターの設定
- 会社名・工場名の編集画面

## Boundary Commitments

### This Spec Owns
- 帳票のレイアウト計算(単位量計量印字記録のページ割り・縮小・罫線、納入書の配置)と、描画命令の型
- 納入書の項目の組み立て(累計、記号、水セメント比、水結合材比、配合表 13 列、宛先・日付の整形)
- PDF の描画(pdfkit)、同梱フォント、PDF のファイル名と `Content-Disposition`
- PDF 本体のルート(`/api/report/tanniryo`、`/api/report/nonyusho`)とプレビュー画面(`/report/tanniryo/pdf`、`/report/nonyusho`)
- 出力条件画面の「PDF を出力」リンク、出荷実績の画面の「納入書」ボタンと未選択メッセージ
- 納入書の元データを読む読み取り専用のリポジトリ関数

### Out of Boundary
- 単位量の計算、印字行(`PrintTable`)、計算式の文言(`FORMULA_LINES`)、警告の文言、出力条件の検証(tanniryo-calc。本 spec は読むだけ)
- 伝票・バッチ・予定・契約・配合・ビン・設定の書き込み(本 spec は一切書かない)
- 帳票ファイルの保存・履歴(サーバーに PDF を残さない)
- ブラウザの印刷・拡大縮小

### Allowed Dependencies
- `@/domain/tanniryo/*`(`PrintTable` 型、`FORMULA_LINES`、`warningLines`、`parseCondition`、`conditionToSearchParams`、`assignColumns`、列の種別)、`@/domain/numeric/*`、`@/domain/shukka/*`(キー、日付)、`@/domain/settings/keys`
- `@/server/tanniryo/build-results`(`buildResults`)、`@/server/db/*`(読み取り)、`@/server/logging/logger`
- pdfkit(`@types/pdfkit`)、同梱フォント、pdfjs-dist(テストのみ)
- 依存の向きは `domain ← (server, ui) ← app`。`domain/report` は pdfkit・DB・Next を import しない。`ui` は `server`・`app` を import しない

### Revalidation Triggers
- `PrintTable`・`PrintRow`・`PrintCell` の型の変更、`FORMULA_LINES` の行数の変更(ページ割りが変わる)
- `assignColumns` の列割り当て・15 列の並びの変更(納入書の 13 列が変わる)
- 伝票キー・予定キーの文字列形式(`ticketKeyToString`)の変更(納入書の URL が変わる)
- 共通 `Editor` の `ActionBar` の構造の変更(納入書ボタンの差し込み位置)
- `proxy.ts` 等でセキュリティヘッダを一括付与する変更(PDF の `<iframe>` 表示が止まる)
- 同梱フォントの差し替え(文字幅の見積りと字形が変わる)

## Architecture

### Existing Architecture Analysis
- 純粋ロジックは `src/domain/<ドメイン>/`、DB は `src/server/db/*-repo.ts`、ページは `page.tsx`(Server Component)+ 薄いクライアント、という配置が確立している。steering は帳票を `src/server/report/` に置き「レイアウト定数と描画を分離する」と定めている
- 結果の確認は GET の Server Component ページで行い、出力条件は `searchParams` に載せる(tanniryo-calc)。PDF の出力もこの流れに乗せる
- 業務数値は `DecimalText` と `Decimal`(`domain/numeric/decimal.ts` 経由)で扱い、丸めは `roundTo` のみを使う

### Architecture Pattern & Boundary Map

```mermaid
graph TB
    subgraph app
        TPage[report/tanniryo/pdf page]
        NPage[report/nonyusho page]
        TRoute[api/report/tanniryo route]
        NRoute[api/report/nonyusho route]
        TicketsPage[shukka/tickets page]
    end
    subgraph ui
        PdfPreview[ui/report PdfPreview]
        NonyushoButton[ui/report NonyushoButton]
        ResultView[ui/tanniryo ResultView]
        Editor[ui Editor extraActions]
    end
    subgraph server
        TanniryoReport[server/report tanniryo-report]
        NonyushoReport[server/report nonyusho-report]
        Renderer[server/report pdf-renderer]
        FontFiles[server/report font-files]
        NonyushoRepo[server/db nonyusho-repo]
        BuildResults[server/tanniryo build-results]
    end
    subgraph domain
        DrawTypes[report draw]
        TLayout[report tanniryo-layout]
        NData[report nonyusho-data]
        NLayout[report nonyusho-layout]
        FileNames[report file-names]
        TanniryoDomain[tanniryo PrintTable]
    end
    TPage --> TanniryoReport
    TRoute --> TanniryoReport
    NPage --> NonyushoReport
    NRoute --> NonyushoReport
    TanniryoReport --> BuildResults
    TanniryoReport --> TLayout
    TanniryoReport --> Renderer
    NonyushoReport --> NonyushoRepo
    NonyushoReport --> NData
    NonyushoReport --> NLayout
    NonyushoReport --> Renderer
    Renderer --> FontFiles
    Renderer --> DrawTypes
    TLayout --> DrawTypes
    NLayout --> DrawTypes
    TLayout --> TanniryoDomain
    TPage --> PdfPreview
    NPage --> PdfPreview
    ResultView --> TPage
    TicketsPage --> Editor
    Editor --> NonyushoButton
```

**Architecture Integration**:
- Selected pattern: **描画命令を挟む 2 層**。純粋関数がレイアウトを `PageDrawing[]`(テキスト・線・矩形の命令)にし、`server/report/pdf-renderer.ts` だけが pdfkit に触れる
- Domain/feature boundaries: 値の組み立て(納入書データ)・レイアウト計算・描画・配信(ルート/ページ)を別ファイルにし、`domain/report` は PDF を知らない
- Existing patterns preserved: Server Component のページ + 条件は `searchParams`、`defineAction` は使わない(読み取りのみ)、`ui` は `server`/`app` を import しない、ログは `logger`
- Steering compliance: レイアウト定数は 1 か所(`layout-constants.ts`)に集約。10 進演算は `domain/numeric` 経由

### Technology Stack

| Layer | Choice / Version | Role in Feature | Notes |
|-------|------------------|-----------------|-------|
| Frontend | Next.js 16.5 App Router、React 19、CSS Modules | プレビュー画面(`<iframe>`、ダウンロードリンク、警告表示)、納入書ボタン | `'use client'` は納入書ボタンのみ |
| Backend | Route Handler(`runtime = 'nodejs'`、`force-dynamic`)、pdfkit ^0.21(+ `@types/pdfkit`) | PDF の生成と配信 | Route Handler だけなら `serverExternalPackages` は不要だが、プレビュー画面(Server Component)が読み込むとビルドが失敗するため、`next.config.ts` の `serverExternalPackages` に `pdfkit` を追加した(実装 5.3、R-1 の対処) |
| Data | better-sqlite3(読み取りのみ) | 納入書の元データ | 新しいテーブルなし |
| Font | BIZ UDGothic Regular / Bold(TTF、OFL) | 日本語・等幅(全角:半角 = 2:1) | `assets/fonts/` に同梱 |
| Test | Vitest、pdfjs-dist(devDependency)、Playwright | レイアウトの特性化、PDF のスモーク、E2E | |

## File Structure Plan

### Directory Structure
```
assets/fonts/
├── BIZUDGothic-Regular.ttf     # 本文(同梱。取得元と SHA-256 は README.md)
├── BIZUDGothic-Bold.ttf        # 「不合格」の太字
├── OFL.txt                     # ライセンス全文と著作権表示
└── README.md                   # 取得元 URL・コミット・SHA-256・同梱理由

src/domain/report/              # 純粋ロジック(PDF・DB・Next を知らない)
├── layout-constants.ts         # 用紙・余白・フォントサイズ・高さ・幅・線の太さ(単位 u = 1/100 インチ)
├── draw.ts                     # 描画命令の型(Text/Line/Rect/PageDrawing)、u→pt、見積り幅(estimateWidth)、fitText
├── tanniryo-layout.ts          # 単位量計量印字記録: 行の配置(ブロック・縮小・改ページ)と計算式の置き場所
├── tanniryo-pages.ts           # 単位量計量印字記録: 1 伝票ぶんのページ描画、伝票をまたぐ通し番号
├── tanniryo-rules.ts           # 単位量計量印字記録: 罫線の規則(太線/細線/点線/結合セル)
├── nonyusho-types.ts           # NonyushoInput / NonyushoData の型
├── nonyusho-data.ts            # 納入書: 項目の組み立て(累計・記号・比・13 列)
├── nonyusho-columns.ts         # 納入書: 15 列の列名と、13 列の選び方
├── nonyusho-layout.ts          # 納入書: セルの配置(A5 横)と描画命令
├── file-names.ts               # PDF のファイル名、安全化、Content-Disposition
├── messages.ts                 # 画面・ルートのメッセージ文言(未選択、見つからない、作成失敗など)
└── *.test.ts                   # 上記ごとの単体テスト・特性化テスト

src/server/report/
├── font-files.ts               # 同梱フォントの読み込み(パス解決・キャッシュ)
├── pdf-renderer.ts             # PageDrawing[] → PDF バイト列(pdfkit)
├── tanniryo-report.ts          # 条件の検証 → buildResults → 載せる伝票の選別 → レイアウト → PDF
├── nonyusho-report.ts          # 伝票キーの検証 → 元データ読み込み → 組み立て → レイアウト → PDF
├── report-defaults.ts          # 出力条件の既定値(page.tsx から移す readDefaults)
└── *.test.ts

src/server/db/nonyusho-repo.ts  # 納入書の元データの読み取り(伝票 1 件、同じ予定の伝票、配合、ビン、設定)

src/app/api/report/
├── tanniryo/route.ts           # GET: 単位量計量印字記録の PDF(inline / ?download=1 で attachment)
└── nonyusho/route.ts           # GET: 納入書の PDF(同上)

src/app/report/
├── tanniryo/pdf/page.tsx       # 単位量計量印字記録のプレビュー画面(Server Component)
└── nonyusho/page.tsx           # 納入書のプレビュー画面(Server Component)

src/ui/report/
├── PdfPreview.tsx              # <iframe> とダウンロードのリンク、載せなかった伝票・警告の表示(Server Component)
├── PdfPreview.module.css
├── NonyushoButton.tsx          # 'use client'。未選択(保存前の新規入力も含む)ならメッセージ、選択時はプレビュー画面へ遷移
└── NonyushoButton.module.css

e2e/
├── report-pdf-tanniryo.spec.ts # 結果画面 → PDF 画面 → PDF 取得
└── report-pdf-nonyusho.spec.ts # 出荷実績 → 納入書ボタン → PDF 取得

tests/report-samples.test.ts    # REPORT_SAMPLES=1 のときだけ、サンプルの PDF を test-results/report-samples/ に書き出す(目視比較用)
```

### Modified Files
- `src/ui/Editor.tsx` — `EditorProps` に任意の `extraActions` を追加し、`ActionBar` の「閉じる」の隣に差し込む(下位互換)
- `src/ui/shukka/TicketEditor.tsx` — `extraActions` で `NonyushoButton` を渡す
- `src/ui/tanniryo/ResultView.tsx` — 結果の見出しの直後に「PDF を出力」リンクを追加(対象伝票があるときだけ)
- `src/app/report/tanniryo/page.tsx` — `readDefaults` を `server/report/report-defaults.ts` に移して共有
- `package.json` — `pdfkit`、`@types/pdfkit`(devDependency)、`pdfjs-dist`(devDependency)
- `.kiro/steering/tech.md`、`structure.md` — フォントの決定(BIZ UDGothic)と帳票の構成を追記(最終タスク)

> `domain/report/tanniryo-*.ts` は 3 つに分ける(配置計算 / ページ描画 / 罫線規則)。1 ファイル 800 行以内、関数 50 行以内を守るため。

## System Flows

### 単位量計量印字記録

```mermaid
sequenceDiagram
    participant U as 利用者
    participant R as ResultView
    participant P as /report/tanniryo/pdf
    participant A as /api/report/tanniryo
    participant S as tanniryo-report
    U->>R: PDF を出力 リンク
    R->>P: GET 条件(searchParams)
    P->>S: prepare(条件)
    S-->>P: invalid / empty / noPrintable / ok(載せない伝票, 警告)
    P-->>U: メッセージ または iframe と DL リンク
    U->>A: iframe が GET(同じ条件)
    A->>S: prepare then render
    S-->>A: PDF バイト列
    A-->>U: application/pdf inline
```

- `prepare` は条件の検証・`buildResults`・載せる伝票の選別までを行い、`render` がレイアウトと PDF 化を行う
- PDF 本体のルートは、条件が不正・対象が無い場合に 400/404/422 とプレーンテキストの日本語メッセージを返す(画面を経ずに URL を開いた場合のため)
- PDF 生成が例外になったら、`logger` に詳細を記録し、500 と「帳票の作成に失敗しました。」を返す(iframe にそのまま表示される)

### 納入書

```mermaid
sequenceDiagram
    participant U as 利用者
    participant B as NonyushoButton
    participant P as /report/nonyusho
    participant A as /api/report/nonyusho
    U->>B: 納入書 ボタン
    alt 伝票を選んでいない
        B-->>U: 納入書を出す伝票を一覧から選んでください。
    else 選んでいる
        B->>P: 遷移 ticket=キー
        P-->>U: 伝票が無ければ見つからない旨 / iframe と DL リンク
        U->>A: iframe が GET
        A-->>U: application/pdf inline
    end
```

## Requirements Traceability

| Requirement | Summary | Components | Interfaces | Flows |
|-------------|---------|------------|------------|-------|
| 1.1 | 結果画面に PDF 出力の操作 | ResultView(リンク追加) | `conditionToSearchParams` | 単位量フロー |
| 1.2 | 画面の条件で計算し直して PDF にする | tanniryo-report、report-defaults | `prepareTanniryoReport` | 単位量フロー |
| 1.3 | 判定基準・差の桁を保存しない | tanniryo-report(読み取りのみ) | — | — |
| 1.4 | 条件の誤りは PDF を作らず項目別に表示 | tanniryo/pdf page、tanniryo-report | `parseCondition` | 単位量フロー |
| 1.5 | 0 件は PDF を作らない | tanniryo-report、PdfPreview | `PrepareOutcome.empty` | 単位量フロー |
| 1.6 | すべて計算できない場合は PDF を作らず理由 | tanniryo-report、PdfPreview | `PrepareOutcome.noPrintable` | 単位量フロー |
| 1.7 | 一部だけ計算できない場合は載せた伝票だけ PDF、載せなかった伝票と理由を画面に示す | tanniryo-report、PdfPreview | `SkippedTicket` | 単位量フロー |
| 1.8 | PDF 表示画面とダウンロード | tanniryo/pdf page、PdfPreview | `downloadHref` | 単位量フロー |
| 1.9 | ファイル名 `単位量計量印字記録_{開始日}_{終了日}.pdf` | file-names | `tanniryoFileName` | — |
| 1.10 | 警告は PDF に載せず画面に示す | PdfPreview | `warningLines` | 単位量フロー |
| 1.11 | データを書き換えない | tanniryo-report、nonyusho-repo | 読み取り専用 | — |
| 2.1 | 納入書ボタン | NonyushoButton、Editor(extraActions) | `EditorProps.extraActions` | 納入書フロー |
| 2.2 | 選んだ伝票の納入書 PDF と表示 | nonyusho page、nonyusho-report | `prepareNonyusho` | 納入書フロー |
| 2.3 | 未選択メッセージ | NonyushoButton | メッセージ定数 | 納入書フロー |
| 2.4 | 伝票が存在しない場合の表示 | nonyusho page、nonyusho-report | `PrepareNonyushoOutcome.notFound` | 納入書フロー |
| 2.5 | ファイル名 `納入書_{出荷日}_{出荷No-枝番}_{伝票No}.pdf` | file-names | `nonyushoFileName` | — |
| 2.6 | データを書き換えない | nonyusho-repo | 読み取り専用 | — |
| 2.7 | 登録済みの内容を使う | nonyusho-report(DB から読む) | `loadNonyushoInput` | 納入書フロー |
| 3.1 | A4 縦 / A5 横 | layout-constants、pdf-renderer | `PageDrawing.widthU/heightU` | — |
| 3.2 | 日本語を埋め込みフォントで表示 | font-files、pdf-renderer | `registerFont` | — |
| 3.3 | 再配布できるフォントとライセンス同梱 | assets/fonts(OFL.txt、README.md) | — | — |
| 3.4 | 全角=サイズ・半角=半分の見積り | draw(`estimateWidth`) | `estimateWidth` | — |
| 3.5 | ファイル名の安全化 | file-names | `sanitizeFileNamePart` | — |
| 3.6 | 拡張子は常に `.pdf` | file-names | `withPdfExtension` | — |
| 3.7 | PDF を保存せず都度生成 | 2 つのルート(メモリ上のバッファを返す) | — | 両フロー |
| 3.8 | 失敗時のメッセージとログ | 2 つのルート | `logger.error` | 両フロー |
| 3.9 | 印刷はブラウザ任せ | PdfPreview(印刷操作を持たない) | — | — |
| 4.1 | 各伝票を新しいページから | tanniryo-pages | `layoutTanniryoDocument` | — |
| 4.2 | タイトル | tanniryo-pages | `TITLE` | — |
| 4.3 | 2 ページ目以降は(つづき) | tanniryo-pages | `titleFor(pageInTicket)` | — |
| 4.4 | 右上に通し番号と会社名 | tanniryo-pages | `pageNo`, `companyName` | — |
| 4.5 | ヘッダ 4 行の項目 | tanniryo-pages | `HEADER_ITEMS` | — |
| 4.6 | 計量時刻を全角空白 2 つで連結 | tanniryo-pages | — | — |
| 4.7 | 横位置の割合 | layout-constants | `HEADER_ITEMS` の割合 | — |
| 4.8 | 余白 40 / 35 | layout-constants | `TANNIRYO_PAGE` | — |
| 5.1 | 表の列構成と 2 段の見出し | tanniryo-layout、tanniryo-pages | `TicketLayout` | — |
| 5.2 | 材料列の幅 72 以下 | tanniryo-layout | `columnWidth` | — |
| 5.3 | 列見出しの縮小 | tanniryo-layout、draw | `headingFontSize` | — |
| 5.4 | 印字行の並び・桁・書式のとおり | tanniryo-pages | `PrintRow` をそのまま描く | — |
| 5.5 | 罫線の太さ | tanniryo-rules、layout-constants | `RULE_WIDTH` | — |
| 5.6 | 判定・逆算の区切りは太線 | tanniryo-rules | `horizontalRuleKind` | — |
| 5.7 | 結合セルの中は縦線なし | tanniryo-rules | `verticalRules` | — |
| 5.8 | 不合格の太字と枠 | tanniryo-pages | `failedFrame` | — |
| 5.9 | 合格は通常の太さ | tanniryo-pages | — | — |
| 5.10 | 基準を印字しないときは行を載せず高さを再計算 | tanniryo-layout(`PrintTable` は既に基準行を除外済みで、行数から計算) | `layoutTicket` | — |
| 5.11 | 計算式 22 行を 7pt・2 列 | tanniryo-pages | `FORMULA_LINES` | — |
| 6.1 | 行の標準の高さ 13.5 | layout-constants | `ROW_HEIGHT` | — |
| 6.2 | 0.8 倍を下限に縮める | tanniryo-layout | `verticalScale` | — |
| 6.3 | ブロックの切れ目で次ページへ | tanniryo-layout | `placeRows` | — |
| 6.4 | 1 ページより大きいブロックは途中で送る | tanniryo-layout | `placeRows` | — |
| 6.5 | 計算式は最終表ページの下に | tanniryo-layout | `placeFormula` | — |
| 6.6 | 入らなければ次ページの先頭 | tanniryo-layout | `placeFormula` | — |
| 6.7 | 本文の文字は 5pt を下回らない | tanniryo-layout | `bodyFontSize` | — |
| 6.8 | 行の高さ・ページ数を描画と一致 | tanniryo-layout、tanniryo-pages | `TicketLayout.pageCount` を描画が使う | — |
| 7.1 | No. | nonyusho-data | `NonyushoData.no` | — |
| 7.2 | 納入年月日の形 | nonyusho-data | `formatDeliveryDate` | — |
| 7.3 | 宛先 | nonyusho-data | `NonyushoData.addressee` | — |
| 7.4 | 製造会社名・工場名 | nonyusho-data | `joinCompanyFactory` | — |
| 7.5 | 納入場所・車番・発時刻 | nonyusho-data | — | — |
| 7.6 | 着は常に空欄 | nonyusho-data | `arrivalTime: ''` | — |
| 7.7 | 納入容積 | nonyusho-data | `formatVolume` | — |
| 7.8 | 累計 | nonyusho-data | `cumulativeVolume` | — |
| 7.9 | 見つからなければ空欄 | nonyusho-data | `cumulativeVolume` | — |
| 7.10 | 呼び方の 5 列 | nonyusho-data | `symbols` | — |
| 7.11 | セメント記号は最後の語(3 語以上) | nonyusho-data | `splitNominalName` | — |
| 7.12 | 区切りは半角/全角空白・タブ | nonyusho-data | `splitNominalName` | — |
| 7.13 | 呼び方が空なら空欄 | nonyusho-data | `splitNominalName` | — |
| 7.14 | 配合表 13 列 | nonyusho-columns、nonyusho-data | `MIX_TABLE_COLUMN_INDEXES` | — |
| 7.15 | 出荷指示配合値を使わない | nonyusho-data(入力に指示配合値を持たない) | `NonyushoInput` | — |
| 7.16 | 水セメント比 | nonyusho-data | `waterCementRatio` | — |
| 7.17 | 水結合材比 | nonyusho-data | `waterBinderRatio` | — |
| 7.18 | 細骨材率 | nonyusho-data | `fineAggregateRatio` | — |
| 7.19 | スラッジ固形分率は空欄 | nonyusho-data | `sludgeRatio: ''` | — |
| 7.20 | 備考 | nonyusho-data | `remarks` | — |
| 7.21 | 10 進演算 | nonyusho-data(`domain/numeric` のみ) | — | — |
| 8.1 | 1 伝票 1 ページ | nonyusho-layout、nonyusho-report | `layoutNonyusho` | — |
| 8.2 | 余白 35 / 30 | layout-constants | `NONYUSHO_PAGE` | — |
| 8.3 | 文字の大きさ | layout-constants | `NONYUSHO_FONT` | — |
| 8.4 | 配置順 | nonyusho-layout | `layoutNonyusho` | — |
| 8.5 | 表の構成 | nonyusho-layout | `ROWS` | — |
| 8.6 | 呼び方 5 列の幅の比と見出し | nonyusho-layout、layout-constants | `NOMINAL_RATIOS` | — |
| 8.7 | 比の 4 組 | nonyusho-layout | `RATIO_LABELS` | — |
| 8.8 | 罫線の太さと宛先の下線 | nonyusho-layout、layout-constants | `RULE_WIDTH` | — |
| 8.9 | 値の縮小 | nonyusho-layout、draw | `fitText` | — |
| 8.10 | 1 ページに収める | nonyusho-layout | A5 横の範囲に固定 | — |
| 9.1 | 納入書の項目が現行のサンプルと一致 | nonyusho-data.test(特性化) | — | — |
| 9.2 | レイアウトが現行の式の結果と一致 | tanniryo-layout.test、nonyusho-layout.test(特性化) | — | — |
| 9.3 | 目視比較の手順 | tests/report-samples.test、検証記録 | `REPORT_SAMPLES=1` | — |
| 9.4 | フォント差の許容を記録 | 検証記録(tasks の全体確認) | — | — |
| 9.5 | 規則を自動テストで確認 | 上記のテスト群 | — | — |
| 9.6 | 実機照合できない項目を区別して記録 | 検証記録 | — | — |

## Components and Interfaces

| Component | Layer | Intent | Req Coverage | Key Dependencies | Contracts |
|-----------|-------|--------|--------------|------------------|-----------|
| draw / layout-constants | domain | 描画命令の型、単位変換、見積り幅、定数の集約 | 3.1, 3.4, 4.7, 4.8, 5.5, 6.1, 8.2, 8.3 | なし | Service |
| tanniryo-layout / -pages / -rules | domain | 単位量計量印字記録のページ割りと描画命令 | 4, 5, 6 | tanniryo `PrintTable` (P0) | Service |
| nonyusho-types / -data / -columns | domain | 納入書の項目の組み立て | 7 | numeric (P0)、tanniryo `assignColumns` (P0) | Service |
| nonyusho-layout | domain | 納入書の配置と描画命令 | 8 | draw (P0) | Service |
| file-names | domain | ファイル名と `Content-Disposition` | 1.9, 2.5, 3.5, 3.6 | なし | Service |
| font-files / pdf-renderer | server | フォント読み込みと pdfkit による PDF 化 | 3.1, 3.2, 3.7 | pdfkit (P0) | Service |
| tanniryo-report | server | 条件の検証 → 選別 → PDF | 1 | build-results (P0)、tanniryo-layout (P0) | Service |
| nonyusho-report / nonyusho-repo | server | 元データの読み取り → 組み立て → PDF | 2, 7 | nonyusho-data (P0) | Service |
| ルートとプレビュー画面 | app | 配信と画面 | 1.4〜1.10, 2.2, 2.4, 3.7〜3.9 | server/report (P0) | API |
| PdfPreview / NonyushoButton / Editor 拡張 | ui | 画面の部品 | 1.8, 1.10, 2.1, 2.3 | — | State |

### domain/report

#### draw.ts と layout-constants.ts

| Field | Detail |
|-------|--------|
| Intent | 描画命令の型と、単位・文字幅・縮小の共通処理。レイアウト定数を 1 か所に集約する |
| Requirements | 3.1, 3.4, 4.7, 4.8, 5.5, 6.1, 8.2, 8.3 |

**Responsibilities & Constraints**
- 長さは **u(1/100 インチ)**、文字の大きさは **pt** で持つ。PDF にするときだけ `u × 0.72 = pt`
- 見積り幅は、`estimateWidth(text, fontSizePt) = Σ(半角 ? 0.5 : 1) × fontSizePt / 72 × 100`(u)。半角は `' '`〜`'~'` と半角カナ(U+FF61〜U+FF9F)
- `fitText` は現行の `DrawMoji` と同じ 1 回だけの比例縮小を行う。収まらないとき `size = max(minSize, size × width / textWidth)`

```typescript
export type Align = 'left' | 'center' | 'right';

export interface TextCommand {
  readonly kind: 'text';
  readonly text: string;
  readonly x: number;       // u。文字を置く枠の左端
  readonly y: number;
  readonly width: number;   // 枠の幅(u)。揃えの基準
  readonly height: number;  // 枠の高さ(u)。縦は常に中央
  readonly align: Align;
  readonly fontSize: number; // pt。縮小済みの最終値
  readonly bold: boolean;
}
export interface LineCommand {
  readonly kind: 'line';
  readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number;
  readonly lineWidth: number; // u
  readonly dashed: boolean;
}
export interface RectCommand {
  readonly kind: 'rect';
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
  readonly lineWidth: number; // u
}
export type DrawCommand = TextCommand | LineCommand | RectCommand;

export interface PageDrawing {
  readonly widthU: number;
  readonly heightU: number;
  readonly commands: readonly DrawCommand[];
}

export function estimateWidth(text: string, fontSizePt: number): number;
export function fitText(
  text: string, fontSizePt: number, widthU: number, minSizePt: number,
): { readonly fontSize: number; readonly textWidth: number };
export function uToPt(u: number): number;
```
- Invariants: 空文字や幅 0 以下の枠にはテキスト命令を作らない。`fitText` の戻りは `minSize` を下回らない(収まらなければはみ出す)

#### tanniryo-layout.ts / tanniryo-pages.ts / tanniryo-rules.ts

| Field | Detail |
|-------|--------|
| Intent | `PrintTable` を、現行の `TanniryoLayout.Keisan` / `MakeGyoIchi` / `MakeShiki` と同じ規則で配置し、ページごとの描画命令にする |
| Requirements | 4.1〜4.8, 5.1〜5.11, 6.1〜6.8 |

```typescript
export interface TicketLayout {
  readonly pageCount: number;           // = max(tablePageCount, formulaPage + 1)
  readonly tablePageCount: number;      // 表を描くページ数(最低 1)
  readonly rows: readonly RowPlacement[]; // 行ごとの { rowIndex, blockNo, pageInTicket, top, height }
  readonly pageBottoms: readonly number[]; // 表ページごとの最後の行の下端
  readonly rowHeight: number;           // 13.5 × verticalScale。全ページ共通
  readonly bodyFontSize: number;        // max(5, 8 × min(縦倍率, 横倍率))
  readonly headingFontSize: number;     // 8 × 横倍率(下限なし)
  readonly columnWidth: number;         // min(72, (右端 − 252) / 列数)
  readonly formula: { readonly pageInTicket: number; readonly top: number; readonly height: number } | null;
}

/** 1 伝票ぶんの配置。副作用なし。formulaCount は FORMULA_LINES.length(22)。 */
export function layoutTicket(table: PrintTable, formulaCount: number): TicketLayout;

export interface TanniryoDocumentInput {
  readonly tables: readonly PrintTable[];   // 載せる伝票だけ(呼び出し側で選別済み)
  readonly companyName: string;
  readonly formulaLines: readonly { readonly symbol: string; readonly text: string }[];
}
/** 伝票ごとに新しいページから始め、通し番号を 1 から振る。pages.length = Σ pageCount。 */
export function layoutTanniryoDocument(input: TanniryoDocumentInput): readonly PageDrawing[];
```

**配置の規則(現行の式のとおり。`research.md` 参照)**
- 内側の領域 `naka = (40, 35)〜(787, 1134)`。タイトル帯 36、ヘッダ 16×4、隙間 6、列見出し 30(2 段、各 15)。表の最初の行の上端 = 列見出しの下端
- 列幅: 左端 40 から、材料 160 + 単位 34 + バッチ 18(合計 212)を取る。材料列の左端の x は 40 + 212 = 252。材料列の幅は `min(72, (787 − 252) / 列数)`(列 0 なら 72)
- ブロック番号: 行を順に見て、`blockKey`(判定基準・判定は `diff` に正規化。それ以外は行の種別)が変わるたびに +1
- `tateBairitsu`: `必要 = 行数 × 13.5`、`空き = naka.下端 − 列見出しの下端`。`必要 <= 空き` なら 1、そうでなければ `max(0.8, 空き / 必要)`(**1 ページ目の空きだけ**で決める)
- `yokoBairitsu`: 全行のすべてのセル文字列について `最大見積り幅(8pt)` を求め、`haba = 列幅 − 6` に収まれば 1、そうでなければ `haba / 最大幅`。列見出し(材料名・ビン記号)も同様に `headingFontSize` を求める
- 行の高さ `rowHeight = 13.5 × tateBairitsu`
- 行の置き方(`placeRows`): `y = top`、ブロックごとに、`y > top` かつ `y + ブロックの行数 × rowHeight > bottom + 0.01` なら次ページの先頭へ。ブロック内で `y > top` かつ `y + rowHeight > bottom + 0.01` なら途中で次ページへ。置いた行の下端を各ページの `pageBottoms` に記録
- 計算式(`placeFormula`): `高さ = 14 + ceil(件数 / 2) × 11`、`top = 最終表ページの下端 + 8`。`top + 高さ <= naka.下端 + 0.01` なら最終表ページ、そうでなければ次ページ(列見出しの上端から)。次ページに置くときそのページは表を描かない
- `pageCount = max(tablePageCount, formulaPage + 1)`

**ページの描画(`tanniryo-pages.ts`)**
- タイトル「単位量計量印字記録」(14pt、帯の中央)。伝票の 2 ページ目以降は「単位量計量印字記録(つづき)」(全角かっこ)
- 帯の上半分の右寄せに `P. {通し番号}`(9pt)、下半分の右寄せに会社名(9pt)
- ヘッダ: 4 行、割合は要件 4.5・4.7 のとおり。項目名は固定幅 56 の枠に左寄せ、値は項目名の右から `項目右端 − 3` まで左寄せ(9pt、下限 5pt)。項目名は「出荷日付」「施工者名」「配合番号」「出荷No」「現 場 名」「呼 び 方」「伝票No」「車    番」「製 造 量」「容積割増」「発 時 刻」「時    刻」(現行の空白を含む表記)。計量時刻は全角空白 2 つで連結
- 列見出し: 左の 3 欄(「材料」「単位」「ﾊﾞｯﾁ」)は見出し帯の縦中央・中央寄せ。材料列は上段に材料名、下段にビン記号(`headingFontSize`、下限なし)
- 各行: 材料欄に大見出しを左寄せ(ページの先頭行・前の行と大見出しが違う行・ブロックの先頭行のとき)、小見出しを右寄せ。単位は中央、バッチは右寄せ、値は列ごとに右寄せ。結合セル(`PrintCell.colSpan >= 2`)は先頭の列に、結合範囲の中央寄せで 1 つだけ描く(`covered` の列には何も描かない)
- 不合格(`PrintCell.failed`): `bold: true` のテキストと、余白 1.5・線幅 1.0 の矩形枠。枠の高さ = `min(セル高さ, 太字の行の高さ) + 1.5`、幅 = `見積り幅 + 3`
- 計算式: `ShikiRect` の最上部に「計算式」(7pt、高さ 14)、式は 2 列(前半が左、後半が右)、行の高さ 11、`x = 左 + 列幅 × (i / 行数) + 3`

**罫線(`tanniryo-rules.ts`)**
- 横線(行 n と n+1 の間、同じページ内): 次の行がブロックの先頭で種別が `judge` / `backward` の最初の行(= 種別が変わる)なら太線(1.2)、ブロックが変わるだけなら細線(0.6)、同じブロックの中は点線(0.4)
- 縦線: 単位の左・バッチの左・最初の材料列の左の 3 本(細線 0.6、表の上端〜そのページの最後の行の下端)。材料列の区切りは、見出し部分は常に引き、行の部分は、その行の結合範囲の内側(`covered` を含む区間)では引かない
- 列見出しの下の横線と外枠は太線(1.2)
- 点線は `dashed: true`。描画器が `dash(2 × 線幅(pt), { space: 2 × 線幅(pt) })` にする

**Dependencies**
- Inbound: tanniryo-report — 載せる伝票の描画(P0)
- External: なし(`PrintTable` 型のみ)

**Implementation Notes**
- 現行は「ブロックの種別」の enum を持つが、`PrintTable` は `PrintBlock.kind`(`forward` / `judge` / `backward`)と `PrintRow.id` を持つ。`blockKey` は `PrintRow.id` と `PrintBlock` から導く(`diff`・`kijun`・`verdict` を 1 ブロックにする規則は `PrintBlock` が既にそうなっているかをタスクで確認し、違えば `PrintRow.id` で正規化する)
- 「基準を印字しない」ときは `buildPrintTable` が基準の行を既に除いているので、レイアウトは受け取った行数だけで計算する(要件 5.10)

#### nonyusho-types.ts / nonyusho-data.ts / nonyusho-columns.ts

| Field | Detail |
|-------|--------|
| Intent | 納入書の項目を、伝票・契約・配合・ビン・設定から組み立てる(純粋関数) |
| Requirements | 7.1〜7.21 |

```typescript
export interface NonyushoPlanTicket {     // 同じ予定(出荷日・出荷No・枝番)の伝票
  readonly ticketSeq: number;
  readonly departureTime: string;         // 'HH:mm' または ''
  readonly producedQuantity: DecimalText | null;
}
export interface NonyushoBin {
  readonly binNo: number; readonly materialKind: number; readonly symbol: string | null;
  readonly decimals: number; readonly isActive: boolean;
}
export interface NonyushoInput {
  readonly shipDate: string;              // yyyy-MM-dd
  readonly shipNoText: string;            // 出荷No-枝番(例 001-01)
  readonly ticketSeq: number;             // 伝票No(累計台数の数字)
  readonly contractorName: string;
  readonly siteName: string;
  readonly vehicleNo: string;
  readonly departureTime: string;
  readonly producedQuantity: DecimalText | null;
  readonly planTickets: readonly NonyushoPlanTicket[];
  readonly nominalName: string;           // 呼び方
  readonly nominalStrength: number | null;
  readonly slumpCm: number | null;
  readonly maxAggregateMm: number | null;
  readonly fineAggregateRatio: DecimalText | null;
  readonly mixRemarks: string;
  readonly bins: readonly NonyushoBin[];
  readonly mixUnitAmounts: readonly { readonly binNo: number; readonly unitAmount: DecimalText }[];
  readonly companyName: string;
  readonly factoryName: string;
}

export interface NonyushoData {
  readonly no: string; readonly deliveryDate: string; readonly addressee: string;
  readonly makerName: string; readonly place: string;
  readonly vehicleNo: string; readonly departureTime: string; readonly arrivalTime: ''; // 常に空欄
  readonly volume: string; readonly cumulative: string;
  readonly nominal: {
    readonly symbol: string; readonly strength: string; readonly slump: string;
    readonly maxAggregate: string; readonly cementSymbol: string;
  };
  readonly mixColumns: readonly { readonly heading: string; readonly value: string }[]; // 13
  readonly waterCementRatio: string; readonly waterBinderRatio: string;
  readonly fineAggregateRatio: string; readonly sludgeRatio: ''; // 常に空欄
  readonly remarks: readonly [string, string]; // [固定文言, 配合の備考]
}
export function buildNonyushoData(input: NonyushoInput): NonyushoData;
```

**Responsibilities & Constraints**
- 値はすべて**表示用の文字列**で返す(空欄は `''`)。丸め・桁は `domain/numeric` の `roundTo` / `formatDecimal` のみ
- 累計: `planTickets` を 発時刻(文字列の序数比較)→ 伝票No の昇順に並べ、先頭から当該伝票(`ticketSeq`)までの製造量(null は 0)を合計し、小数 2 桁。当該伝票が無ければ `''`
- 呼び方の分解(`splitNominalName`): 半角空白・全角空白・タブで分け、空の語は捨てる。記号 = 最初の語(語が無ければ `''`)。セメント記号 = 語が 3 つ以上のときの最後の語、それ以外は `''`
- 配合表 13 列: `assignColumns` と同じ割り当てで 15 列に単位量を載せ、計の列(7、11)を除く 13 列(0〜6、8〜10、12〜14)を取る。見出しは 15 列の列名(`columnHeading(index)`)、値はそのビンの計量桁で整形。ビンが無い列は値 `''`。**出荷指示配合値は入力に存在しない**(要件 7.15)
- 列名(`nonyusho-columns.ts` の `columnHeading`): 15 列の種別 `COLUMN_KINDS` に従い、区分に 1 列だけならその区分名(セメント・水)、複数列ならその区分名に丸数字(①②③、計の列を数えない)を付ける(例: 混和材①、細骨材①、粗骨材①、混和剤①)。**現行の `TanniryoCalc.GetRetsuMei` を読み、規則を確認してテストで固定する**(R-4)
- 水セメント比 = 水 ÷ セメント × 100(小数 1 桁、`roundTo`)。水が `''`、セメントが `''` または 0 のとき `''`。水結合材比 = 水 ÷(セメント + 混和材①②)× 100。混和材が全部空欄か合計 0、水が空欄、割る数が 0 のとき `''`(水・セメント・混和材は、配合表単位量を 15 列に載せた値の列 3・0・1・2)
- 納入年月日 `yyyy年M月d日`(先頭の 0 なし)。宛先 = 施工者名 + 半角空白 + 「殿」。製造会社名・工場名 = 空でない方を全角空白でつなぐ。納入容積 = 小数 2 桁 + ` m³`(値が無ければ `''`)
- 備考 1 行目は固定文言「配合の種別: 標準配合」(定数)

#### nonyusho-layout.ts

| Field | Detail |
|-------|--------|
| Intent | `NonyushoData` を A5 横 1 ページの描画命令にする |
| Requirements | 8.1〜8.10 |

```typescript
export interface NonyushoLayoutInput {
  readonly data: NonyushoData;
}
/** 常に 1 ページ(A5 横 827×583)。 */
export function layoutNonyusho(input: NonyushoLayoutInput): PageDrawing;
```

**配置(標準の A5 横。現行の定数から導いた座標)**
- 内側 `(35, 30)〜(792, 553)`(幅 757)。タイトル `(35, 30, 757, 36)` を 14pt で中央に。右上枠 `(532, 70, 260, 44)`(2 行、各 22。項目名 90 +値 170)。宛先は `(35, 70)` から `右上枠の左 − 20 = 512` まで、高さ 44、12pt、左寄せ。宛先の下線は y = 114 に細罫線(0.7)
- 表の上端 = 114 + 8 = 122。行(上から): 製造会社名・工場名(28)、納入場所(28)、運搬車番号・納入時刻(28)、納入容積・累計(28)、呼び方(見出し 22 + 値 28 = 50)、配合表(50)、比の 4 組(28)、備考(40)。下端 402。外枠 `(35, 122, 757, 280)` を太線 1.6
- 項目名は幅 120 の枠(8pt、左寄せ、枠線 0.7)。運搬車番号の値(幅 150)、納入時刻(項目名 90、「発」「着」各 30 の中央寄せ、発の値 90 中央寄せ、着の値は右端まで)、納入容積の値(150、左寄せ)、累計(項目名 90、値は右端まで左寄せ。現行 `TsukeruTanni` に合わせ、値が空でなければ ` m³` を付けて描く。納入容積の値はデータの時点で ` m³` 付き)
- 呼び方: 左に項目名(高さ 50 を貫く)、右は 5 列(幅は `637 × 比 / 637` = 150:100:100:137:150。最後の列は右端まで)。上段は見出し(7pt、中央)、下段は値(9pt、中央)
- 配合表: 左に項目名「配合表(kg/m³)」(高さ 50 を貫く)、右は 13 列を等分(`(757 − 120) / 13`、最後の列は右端まで)。上段は見出し(7pt、中央)、下段は値(9pt、右寄せ)
- 比の 4 組: 幅 `757 / 4 = 189.25`、各組は項目名(120、左寄せ 8pt)と値(残り、右寄せ 9pt)。最後の組は右端まで
- 備考: 項目名(120、高さ 40)と、右側の枠 1 つ(行数で等分して左寄せ 9pt の 2 行)
- 認印: 表の下に 10 空けて `(572, 412)` と `(682, 412)` に、見出し(高さ 18、中央、8pt)と空欄の枠(高さ 50)。見出しは「荷受職員認印」「出荷係」
- 値の文字は `fitText`(下限 5pt)で枠に収める。折り返さない
- 右上枠と表の外枠は線幅 1.6、そのほかの枠は 0.7

#### file-names.ts

```typescript
/** ファイル名に使えない文字(\ / : * ? " < > | と制御文字)を '_' に置き換える。 */
export function sanitizeFileNamePart(value: string): string;
export function tanniryoFileName(shipDateFrom: string, shipDateTo: string): string;
export function nonyushoFileName(shipDate: string, shipNoText: string, ticketSeq: number): string;
/** 拡張子 .pdf を常に付ける(すでに .pdf で終わるものは重ねない)。 */
export function withPdfExtension(name: string): string;
/** filename="ASCII 代替" と filename*=UTF-8''… を併記する。disposition は inline | attachment。 */
export function contentDisposition(fileName: string, disposition: 'inline' | 'attachment'): string;
```
- 例: `単位量計量印字記録_2026-12-01_2026-12-15.pdf`、`納入書_2026-12-01_001-01_2.pdf`。ASCII 代替は非 ASCII を `_` にし、`"` と `\` を含めない

### server/report

#### font-files.ts / pdf-renderer.ts

```typescript
export interface FontSet { readonly regular: Buffer; readonly bold: Buffer }
/** assets/fonts/ の TTF を process.cwd() 基準で読み、プロセス内でキャッシュする。 */
export function loadFonts(): FontSet;

export interface PdfInfo { readonly title: string }
/** PageDrawing[] を 1 つの PDF にする。ページサイズは各 PageDrawing の widthU/heightU を pt に直した値。 */
export function renderPdf(pages: readonly PageDrawing[], info: PdfInfo): Promise<Buffer>;
```
- pdfkit の `new PDFDocument({ size: [w, h], margin: 0, autoFirstPage: false, compress: true, font: <regular の Buffer>, info: { Title } })`。`registerFont('regular', …)`、`registerFont('bold', …)`
- `text` 命令は、`fontSize` で `font('regular' | 'bold')` を選び、枠 `(x, y, width, height)` の縦中央に置く(縦位置 = `y + (height − 行の高さ) / 2`、行の高さは `doc.currentLineHeight()`)。揃えは `align`。`lineBreak: false` で折り返さない
- `line` 命令は `lineWidth(uToPt(w))` で引き、`dashed` なら `dash(2 × 線幅, { space: 2 × 線幅 })`、引いたら `undash()`。`rect` 命令は `rect(...).stroke()`
- 例外はそのまま呼び出し側に伝える(握りつぶさない)

#### tanniryo-report.ts

```typescript
export interface SkippedTicket {
  readonly label: string;     // 出荷日 出荷No-枝番 伝票No
  readonly reason: string;
}
export type PrepareTanniryoOutcome =
  | { readonly kind: 'invalid'; readonly errors: ConditionErrors }     // tanniryo-calc の検証結果
  | { readonly kind: 'empty' }
  | { readonly kind: 'noPrintable'; readonly skipped: readonly SkippedTicket[] }
  | {
      readonly kind: 'ok';
      readonly condition: TanniryoCondition;
      readonly tables: readonly PrintTable[];            // 載せる伝票
      readonly skipped: readonly SkippedTicket[];         // 載せない伝票と理由
      readonly warnings: readonly { readonly label: string; readonly lines: readonly string[] }[];
      readonly fileName: string;
    };

export function prepareTanniryoReport(db: Db, params: SearchParamsInput): PrepareTanniryoOutcome;
export function renderTanniryoPdf(db: Db, ok: Extract<PrepareTanniryoOutcome, { kind: 'ok' }>): Promise<Buffer>;
```
- `prepareTanniryoReport`: `readReportDefaults(db)` → `parseCondition(params, defaults)`。誤りなら `invalid`。`buildResults` が `empty` なら `empty`。`outcome.kind === 'failed'`(`table === null`)の伝票を `skipped` に集め、載せられる伝票が 0 件なら `noPrintable`
- 警告(`PrintTable.warnings`)は `warningLines` で文言にして `warnings` に集める(PDF には載せない)
- `renderTanniryoPdf`: 会社名を `readCompanyName(db)` で読み、`layoutTanniryoDocument` → `renderPdf`。`info.title` はファイル名の拡張子なし
- 読み取りのみ。トランザクションは取らない

#### nonyusho-report.ts と nonyusho-repo.ts

```typescript
export type PrepareNonyushoOutcome =
  | { readonly kind: 'invalidKey' }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'ok'; readonly data: NonyushoData; readonly fileName: string };
export function prepareNonyusho(db: Db, ticketKeyText: string | undefined): PrepareNonyushoOutcome;
export function renderNonyushoPdf(data: NonyushoData, fileName: string): Promise<Buffer>;

// nonyusho-repo.ts(読み取り専用)
export function loadNonyushoInput(db: Db, key: TicketKey): NonyushoInput | 'none';
```
- `ticketKeyText` は `parseTicketKey`(`|` 区切り)で検証し、形が不正なら `invalidKey`
- `loadNonyushoInput` は、伝票 1 件(+予定の伝票一覧)、契約(施工者名・現場名)、配合(`loadMixDetail`)、ビン(`listBins`)、設定(会社名 `readCompanyName`、工場名は `readSetting(db, SETTING_KEYS.factoryName)`)を 1 回の読み取りにまとめる。伝票が無ければ `'none'`
- SQL はすべてプレースホルダー付きの `SELECT`。呼び出しは単一のスナップショットで読めるよう、読み取りトランザクション内で行う

### app

#### ルート(`/api/report/tanniryo`、`/api/report/nonyusho`)

| Method | Endpoint | Request | Response | Errors |
|--------|----------|---------|----------|--------|
| GET | `/api/report/tanniryo` | 出力条件の `searchParams`(`conditionToSearchParams` と同じキー)、`download=1` で attachment | `application/pdf`、`Content-Disposition`、`Cache-Control: no-store` | 400(条件不正)、404(対象なし)、422(すべて計算できない)、500(生成失敗)。本文は日本語のプレーンテキスト |
| GET | `/api/report/nonyusho` | `ticket`(`ticketKeyToString` の形)、`download=1` | 同上 | 400(キー不正)、404(伝票なし)、500 |

- `export const runtime = 'nodejs'`、`export const dynamic = 'force-dynamic'`
- `X-Frame-Options` などは付けない(同一オリジンの `<iframe>` で表示するため)
- 500 では `logger.error({ err, route }, '帳票の作成に失敗しました')` を記録し、本文は「帳票の作成に失敗しました。」のみ(詳細を出さない)

#### プレビュー画面(`/report/tanniryo/pdf`、`/report/nonyusho`)

- Server Component(`force-dynamic`)。`searchParams` を検証し、結果に応じて表示する
  - `invalid`: 誤りのある項目と、出力条件画面へ戻るリンク
  - `empty`: 「条件に合う出荷実績がありません。」
  - `noPrintable`: 計算できない理由を伝票ごとに表示
  - `ok`: ダウンロードのリンク(`…&download=1`)、`<iframe src="/api/report/…">`、載せなかった伝票と理由、警告(伝票の位置とビン)、戻るリンク
- 納入書: `invalidKey`・`notFound` は、出荷実績の画面へ戻るリンクとメッセージ(「選んだ伝票が見つかりません。」の趣旨)

### ui

#### PdfPreview.tsx
- props: `pdfSrc: string`、`downloadHref: string`、`fileName: string`、`skipped`、`warnings`、`backHref`、`backLabel`。状態を持たない Server Component。印刷の操作は持たない(要件 3.9)。`<iframe>` に `title` を付ける

#### NonyushoButton.tsx(`'use client'`)
- props: `selectedKey: string | null`(伝票キーの文字列)
- クリック時、`selectedKey === null` なら `<p role="alert">` に「納入書を出す伝票を一覧から選んでください。」を出し、遷移しない。選択中なら `router.push('/report/nonyusho?ticket=…')`。メッセージの定数は `src/domain/report/messages.ts`(`'use client'` から値を export しない規約に従い、別ファイル)

#### Editor の拡張
```typescript
export interface EditorExtraActionsContext<K> { readonly selectedKey: K | null }
// EditorProps<K, V> に追加
readonly extraActions?: (context: EditorExtraActionsContext<K>) => ReactNode;
```
- `ActionBar` の「閉じる」の隣に `extraActions?.({ selectedKey })` を描く。`TicketEditor` が `selectedKey` を `ticketKeyToString` に直して `NonyushoButton` に渡す(キーの型が文字列でなければ変換する)

## Data Models

新しいテーブル・列は作らない。納入書の元データは既存テーブルの読み取りのみ。

### Domain Model
- `NonyushoInput` → `NonyushoData` は、値の整形だけを行う変換(副作用なし)
- 「載せる伝票」は、tanniryo-calc の結果のうち `table !== null` の伝票。選別は `tanniryo-report` だけが行い、レイアウトは受け取った `PrintTable[]` をすべて描く
- 通し番号は、`layoutTanniryoDocument` の中で、載せた伝票の `pageCount` を足し込んで決まる(載せなかった伝票はページ番号に影響しない)

### Data Contracts & Integration
- 出力条件の URL: `/report/tanniryo/pdf?{conditionToSearchParams(condition)}` と `/api/report/tanniryo?{同じ}`。キーは tanniryo-calc の `CONDITION_FIELD_KEYS` + `showKijun`
- 納入書の URL: `/report/nonyusho?ticket={encodeURIComponent(ticketKeyToString(key))}`
- 保存先・履歴の契約は無い(都度生成)

## Error Handling

### Error Strategy
- 利用者の誤り(条件不正、0 件、計算できない、伝票が見つからない、未選択)は、画面の日本語メッセージで知らせ、PDF を作らない
- 生成の失敗(フォント読み込み、pdfkit の例外)は、サーバーログに詳細を残し、利用者には「帳票の作成に失敗しました。」だけを返す。失敗を握りつぶさない
- ルートは、直接 URL を開かれた場合に備えて 400/404/422/500 とメッセージ本文を返す

### Monitoring
- ログは既存の `logger`(pino)。メッセージに伝票キーなどの業務データを載せてよいが、個人情報は載せない(現行に個人情報はない)

## Testing Strategy

### Unit Tests(`src/domain/report/*.test.ts`)— 特性化テスト
- `estimateWidth` / `fitText`: 全角・半角・半角カナ・混在の幅、収まる場合と縮む場合、下限 5pt でのはみ出し(要件 3.4、6.7、8.9)
- `layoutTicket`: 現行の式を**手計算した固定ケース**で一致を確認する(標準的な 1 ページに収まる伝票、行が多く 0.8 倍に縮む伝票、0.8 倍でも収まらず次ページに送られる伝票、1 ページより大きいブロック、計算式が表の下に入る伝票・入らず次ページになる伝票)。期待値は実装側の関数を呼ばずに、現行の式から手で導く(要件 6.1〜6.8、9.2)
- `layoutTanniryoDocument`: 複数伝票の通し番号、2 ページ目以降のタイトル「(つづき)」、ヘッダの割合と位置、不合格のテキストが太字 + 枠になる命令、結合セルに命令が 1 つだけ出ること、点線・太線・細線の選択(要件 4.1〜4.8、5.1〜5.11)
- `buildNonyushoData`: 現行のサンプルデータ(`seed` の伝票)から手で求めた期待値(累計、記号 3 語/2 語/1 語/空/全角空白/タブ、水セメント比・水結合材比の境界(水空欄、セメント 0、混和材なし)、13 列の見出しと値の桁、備考、日付・宛先・製造会社名)(要件 7、9.1)
- `layoutNonyusho`: 標準 A5 の座標(外枠 `(35, 122, 757, 280)`、右上枠、認印の位置、呼び方 5 列と配合表 13 列の幅)の一致、値の縮小(要件 8)
- `file-names`: 例のファイル名、無効文字の置き換え、拡張子、`Content-Disposition` の形(要件 1.9、2.5、3.5、3.6)

### Integration Tests(`src/server/report/*.test.ts`、一時 DB)
- `prepareTanniryoReport`: 条件不正・0 件・一部計算不能・すべて計算不能・警告つきの 4 ケースの結果の形(要件 1.4〜1.7、1.10)
- `nonyusho-repo` + `prepareNonyusho`: サンプルの伝票から `NonyushoInput` を読み、キー不正・不存在・登録済みの内容を使うこと、書き込みが 0 件であること(要件 2.4、2.6、2.7、1.11)
- `renderPdf`: pdfjs で、ページ数が `PageDrawing` の数と一致し、日本語の文字列が取り出せ、各ページの用紙サイズが A4 縦 / A5 横であること、座標が命令と対応することのスモーク(要件 3.1、3.2、6.8)
- `tests/report-samples.test.ts`: `REPORT_SAMPLES=1` のとき、サンプルの全伝票の単位量計量印字記録と納入書を `test-results/report-samples/` に書き出す(通常は skip。要件 9.3)

### E2E(`e2e/`)
- 出力条件画面で結果を確認 → 「PDF を出力」 → プレビュー画面に `<iframe>` とダウンロードのリンクが出る → PDF 本体が `application/pdf` で `%PDF` から始まり、`Content-Disposition` に期待のファイル名が含まれる(要件 1.1、1.8、1.9、R-1 の確認)
- 該当なしの条件では PDF の `<iframe>` を出さずメッセージが出る(要件 1.5)
- 出荷実績の画面で、伝票を選ばずに「納入書」→ メッセージ、選んで「納入書」→ プレビュー画面と PDF 取得(ファイル名 `納入書_…`)(要件 2.1〜2.5)
- 共有 DB を使う E2E は、既存規約どおり終了時に画面から後始末して業務テーブルを空にする

### 検証の記録(目視比較)
- `REPORT_SAMPLES=1` で書き出した PDF を、現行アプリの出力と並べて目視し、ページ数・項目の位置・罫線・「不合格」の表示が同等であることを `.kiro/specs/report-pdf/` の検証記録(tasks の全体確認で作成)に残す。フォントの差による字形・折り返し位置の違いは、許容範囲として記録する。現行の実機で印字を確認できていない項目は区別して書く(要件 9.3、9.4、9.6)

## Security Considerations
- 入力は `searchParams`(条件)と `ticket`(キー)だけで、どちらも既存の検証(`parseCondition`、`parseTicketKey`)を通す。ファイルパスは利用者の入力から作らない(フォントは固定パス)
- ファイル名は `sanitizeFileNamePart` で無効文字を置き換え、拡張子を常に `.pdf` にする。`Content-Disposition` の値は `"` と制御文字を含めない
- SQL はプレースホルダーのみ。PDF のルートはデータを書き換えない
- 認証・権限は現行に無い(roadmap の範囲外)

## Performance & Scalability
- 計算と描画は 1 リクエスト内で同期的に完了する規模(数十伝票)を想定し、上限は設けない(現行も無い)。画面とルートで計算を 2 回行う(research.md の決定)
- フォントはプロセス内でキャッシュする(初回のみ 約 9MB を読む)
