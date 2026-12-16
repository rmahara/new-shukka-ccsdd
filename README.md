# 生コン出荷管理システム(new-shukka-ccsdd)

legacy-shukka(C# WinForms + SQLite)を Next.js の Web システムへ刷新するプロジェクト。cc-sdd(仕様駆動開発)で進める。仕様は `.kiro/specs/`、方針は `.kiro/steering/`。

## 必要なもの

- Node.js 22.12 以上(開発は 24)
- 依存の導入は **`npm ci`**(`.npmrc` の `ignore-scripts=true` を使う。better-sqlite3 はビルド済みバイナリ同梱のため C++ ツールセット不要)

## 設定(環境変数)

`.env.example` を参考に設定する。

| 名前            | 必須 | 内容                                                                                                      |
| --------------- | ---- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_PATH` | 必須 | SQLite ファイルの保存先。サーバーの**ローカルディスク**上のパス。ネットワーク共有(`\\server\share`)は不可 |
| `LOG_DIR`       | 任意 | ログの出力先。省略時は標準出力のみ。ローテーションなし(運用側で対応)                                      |
| `LOG_LEVEL`     | 任意 | `debug` / `info` / `warn` / `error`(既定 `info`)                                                          |

設定が不足・不正だと、起動時に設定名をエラーに出して終了コード 1 で終了する。

## 開発・確認の手順

| 目的                                              | コマンド             |
| ------------------------------------------------- | -------------------- |
| 開発サーバー                                      | `npm run dev`        |
| 型検査 + 静的チェック + 書式 + 自動テスト         | `npm run check`      |
| 自動テストのみ                                    | `npm test`           |
| 網羅率(domain・server の下限 80%)                 | `npm run coverage`   |
| 本番ビルド                                        | `npm run build`      |
| 起動スモーク E2E(ビルドして起動、Chromium が必要) | `npm run e2e`        |
| マイグレーションの手動適用                        | `npm run db:migrate` |
| サンプル(架空)データの投入                        | `npm run db:seed`    |

## 本番の起動

```
npm ci
npm run build
npm start        # 環境変数 DATABASE_PATH などを設定したうえで
```

- **Windows ではルートの `start.bat` をダブルクリックすると起動できる**。未導入なら依存の導入、未ビルドならビルドを行い、ブラウザで `http://localhost:3000` を開く。`.env.local` があればその設定を使い、なければデータを `data\shukka.db`、ログを `logs\` に置く。ポートは環境変数 `PORT` で変えられる。
- **`npm start` はプロジェクトのルートで実行する**。マイグレーションは作業ディレクトリの `migrations/` から読むため、別のディレクトリから起動すると「ディレクトリが見つかりません」で終了する。
- 起動時にスキーマが自動で作成・更新される(適用済みの変更は書き換え検出あり)。業務データは自動投入されない(`npm run db:seed` は明示実行)。
- ヘルスチェック: `GET /api/health` → 200 `{"status":"ok","schemaVersion":"…"}`、接続できないときは 503。

## 改行コード

リポジトリは LF 固定(`.gitattributes`)。
