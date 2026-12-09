# Research & Design Decisions: foundation

## Summary
- **Feature**: `foundation`
- **Discovery Scope**: New Feature(greenfield、全体調査)
- **Key Findings**:
  - 現行バージョン(2026-12-09 に npm で確認): next 16.5.1 / react 19.3.1 / better-sqlite3 13.2.0 / decimal.js 10.6.0 / zod 4.6.7 / vitest 5.1.2 / pino 10.4.0 / @playwright/test 1.65.2 / typescript-eslint 8.75.0
  - **TypeScript は 6.0.x に固定する**。最新は 7.0.2 だが、typescript-eslint 8.75.0 の peer が `typescript >=4.8.4 <6.1.0` のため、7 系は lint が成立しない(要再確認: 7 対応版が出たら見直す)
  - Node は **22.12 以上(開発機は 24 LTS)**。better-sqlite3 13 が `>=22`、Vitest 5 が `^22.12 || ^24 || >=26`、Next 16.5 が `>=20.9`
  - SQLite の WAL はネットワークファイルシステム上で動かない。サーバーのローカルディスク + 単一サーバー構成が前提(要件 8.4・8.5 の根拠)
  - SQLite の STRICT テーブルでも、TEXT 列に数値(float)を束縛すると文字列に変換されて保存される。**float 混入は DB では防げず、アプリ境界の型で防ぐ**(要件 4.6)

## Research Log

### 技術構成の実現性(roadmap 作成時の確認の再利用)
- **Context**: Next.js + SQLite + サーバー側 PDF の構成が成立するか
- **Sources Consulted**: https://www.sqlite.org/wal.html 、https://sqlite.org/useovernet.html 、https://nextjs.org/docs/app/api-reference/config/next-config-js/serverExternalPackages 、https://nextjs.org/blog/CVE-2025-66478
- **Findings**: WAL はネットワーク共有で不可。better-sqlite3 は Next.js が自動でバンドル外にする(自動除外リスト掲載)。Windows の Node 24 でプリビルド欠落による install 失敗の報告が過去にあり、現在は解消済み(実機確認が必要)。Next.js 15/16 の RCE(CVE-2025-55182 ほか)は最新パッチ版で解消
- **Implications**: DB はローカルディスク固定。ネイティブモジュールはサーバー側で `npm ci`。Next.js は最新パッチ版を固定

### ORM / クエリ層の要否
- **Context**: マイグレーション(要件 2.2)と型付きクエリをどう実現するか
- **Findings**: drizzle-orm は 0.45.x(0.x 系)で、kysely も 0.29.x。Kysely は非同期 API で同期ドライバを包むため、「トランザクション内で MAX+1 を読んで INSERT する」処理が不必要に複雑になる。Drizzle は better-sqlite3 の同期トランザクションを使えるが、生成マイグレーションでは STRICT・CHECK(GLOB)・複合 FK を手で補う場面が多い
- **Implications**: 業務の中心は「トランザクション内の SQL」。ORM を入れず、better-sqlite3 + 前進のみの SQL マイグレーション + 型付きの薄いリポジトリで足りる(Decision 1)

### 10進演算の丸めモード
- **Context**: 現行の `MidpointRounding.AwayFromZero` を再現する
- **Findings**: decimal.js の `ROUND_HALF_UP`(モード 4)は「中間値は 0 から遠ざかる方向」(公式 API ドキュメントの定義。実装時にテストで確認する)。C# decimal は 28〜29 桁で、decimal.js の `precision` を 28 にして揃える
- **Implications**: `Decimal.clone({ precision: 28, rounding: Decimal.ROUND_HALF_UP })` の専用コンストラクタを1か所で作り、全 spec がそれを使う。除算の桁数差は丸め後に影響しない想定だが、tanniryo-calc の特性化テストで確認する

## Architecture Pattern Evaluation

| Option | Description | Strengths | Risks / Limitations | Notes |
|--------|-------------|-----------|---------------------|-------|
| 層分離(domain / server / ui / app) | 純粋ロジックを domain に隔離し、server が DB・ログ、ui が画面部品を持つ | 計算・検証を DB なしでテストできる。steering の方針と一致 | 層間の import 規則を守る必要(ESLint で強制) | 採用 |
| 機能別のみ(feature folder) | 機能ごとにすべてを同居 | 変更が局所化 | 純粋ロジックとサーバー専用コードが混在しやすい | Foundation は共有基盤なので不採用。後続 spec は `domain/<feature>` の形で従う |

## Design Decisions

### Decision 1: ORM を使わず、better-sqlite3 + SQL マイグレーション + 薄いリポジトリ
- **Context**: 要件 2.2〜2.9、8.1〜8.3
- **Alternatives Considered**:
  1. Drizzle ORM + drizzle-kit — 型は付くが 0.x で、STRICT・CHECK・採番トランザクションに手書き SQL が混ざる
  2. Kysely — 非同期 API が同期トランザクションと相性が悪い
  3. better-sqlite3 + SQL ファイル — 依存が最少で、SQL を全面的に制御できる
- **Selected Approach**: 3。マイグレーションは `migrations/*.sql` を実行する約 60 行のランナーで自前実装
- **Rationale**: 業務の本質が「同期トランザクション内の SQL」であり、現行も同じ構造。依存と抽象を最小にする(simplification)
- **Trade-offs**: 行の型は手書きのマッパーで保つ必要がある。マッパーごとに Vitest で DB 往復テストを置いて drift を防ぐ
- **Follow-up**: 後続 spec のリポジトリ数が増えて手書きが負担になったら、ORM を再検討する

### Decision 2: 小数は TEXT で保存し、型は `DecimalText`(ブランド付き文字列)
- **Context**: 要件 2.8(桁と値を変えずに保存)、4.1、4.6
- **Alternatives Considered**: 1. INTEGER のスケール値(桁を保持できない: `3.30` と `3.3` の区別が消える) 2. REAL(誤差が入る)
- **Selected Approach**: 現行と同じ TEXT。数値演算が必要な SQL は `CAST(col AS NUMERIC)` を使い、業務計算は必ずアプリ側の decimal で行う
- **Rationale**: 現行データとの互換と、桁(`3.30`)の保持
- **Trade-offs**: SQL での数値比較・並べ替えに CAST が必要。DB は float の混入を防げないため、リポジトリの引数型を `DecimalText` に限定する
- **Follow-up**: 業務画面で SQL の SUM などを使う場合は、CAST の結果を再度 decimal に戻して丸めない

### Decision 3: 書き込みは `BEGIN IMMEDIATE`、接続は1つ、WAL + busy_timeout
- **Context**: 要件 8.1〜8.3、2.9
- **Selected Approach**: 接続は WAL、`busy_timeout=5000`、`foreign_keys=ON`。書き込みトランザクションは `db.transaction(fn).immediate()` で開始し、トランザクション内で MAX+1 を読んでも他の書き込みと競合しない。UNIQUE/PK 違反は `ConflictError`、BUSY 超過は `BusyError`
- **Rationale**: SQLite の書き込みロックで採番を直列化し、DB 制約を最後の防壁にする
- **Trade-offs**: 書き込みは直列になる。同時利用が数十人規模なら問題ない想定

### Decision 4: 起動時の初期化は `instrumentation.ts` で行う
- **Context**: 要件 1.4、1.5
- **Selected Approach**: `register()` で設定検証 → DB を開く → 未適用のマイグレーションを適用。失敗は例外にして起動を中止
- **Follow-up**: **要実装時確認**: `register()` で例外を投げたときの Next.js の挙動(プロセスが終了するか、エラー画面で起動し続けるか)。後者なら、ヘルスチェックと起動スクリプトで失敗を検知する

### Decision 5: 入力検証は zod 4 のフィールド部品 + 日本語メッセージ辞書
- **Selected Approach**: `domain/validation` にフィールド部品(`requiredText`、`decimalText`、`dateText`、`timeText`、`codeText`、`requiredSelect`)を置き、クライアントとサーバーで同じスキーマを使う。値は文字列のまま検証する
- **Rationale**: 要件 5.12。現行の `NyuryokuCheck` に対応する

### Decision 6: スキーマ名は英語、現行名との対応表を保持
- **Selected Approach**: テーブル・列は意味の分かる英語の snake_case。対応表は design.md に置く。画面表示は現行の日本語用語を維持(steering の方針)
- **Trade-offs**: 後続 spec が現行コードを見ながら作業するとき、対応表を引く手間が増える

### Decision 7: 画面は素の CSS、UI 部品ライブラリは入れない
- **Rationale**: 業務画面は「一覧+入力欄+操作ボタン」の定型。部品ライブラリの導入は過剰(simplification)。確認ダイアログは標準の `<dialog>` を使う

### Decision 8: マイグレーションの命名と整合性チェック
- **Selected Approach**: ファイル名は `YYYYMMDDHHMM_<name>.sql`(辞書順で適用)。`schema_migrations` に ID と SHA-256 を記録し、適用済みファイルが書き換えられていたら起動を中止する。後続 spec は自分の変更を新しいファイルとして追加する(番号衝突を避けるためタイムスタンプ方式)

## Risks & Mitigations
- `register()` 失敗時の挙動が想定と違う — 起動確認テスト(Playwright)と `/api/health` の DB チェックで検知する
- better-sqlite3 の Windows 導入失敗 — 最初のタスクで `npm ci` が通ることを確認し、失敗時は VS Build Tools を導入する
- 手書きマッパーの drift — DB 往復テストをテーブルごとに置く
- TypeScript 7 へ移れない — typescript-eslint の対応を定期確認する
- 除算の桁数差による丸め結果のずれ — tanniryo-calc の特性化テストで検出する
- UNC パス判定はベストエフォート(ドライブ文字にマップされた共有は検出できない) — 運用手順書に「ローカルディスク限定」を明記する

## References
- [SQLite WAL](https://www.sqlite.org/wal.html) — WAL はネットワークファイルシステム不可
- [SQLite over a network](https://sqlite.org/useovernet.html) — ネットワーク経由の利用の注意
- [Next.js serverExternalPackages](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverExternalPackages) — ネイティブモジュールの扱い
- [Next.js CVE-2025-66478](https://nextjs.org/blog/CVE-2025-66478) — パッチ版を使う根拠
- `docs/legacy-analysis/01-data-model.md`、`02-business-rules.md` — 現行のデータ構造と検証ルール
