# Brief: foundation

## Problem
刷新の全 spec が共有する土台(雛形、DB、10進演算、検証、共通UI)がない。各 spec が個別に作ると、丸めや採番の挙動がずれる。

## Current State
コードなし(steering と `docs/legacy-analysis/` のみ)。現行は WinForms + SQLite で、画面クラスが DB と検証を直接持つ。

## Desired Outcome
- Next.js プロジェクトが動き、DB(SQLite)に接続してマイグレーションとサンプルデータ投入ができる
- 10進演算・丸め(0から遠ざかる四捨五入)・桁検証が共通ユーティリティとして使える
- 現行の入力検証ルール(必須・桁・日付・時刻・コード形式)が共通スキーマとして使える
- 共通UI部品(一覧+入力欄+新規/登録/削除、確認ダイアログ、コード欄とコンボの連動)が使える

## Approach
Next.js(App Router)+ TypeScript strict + SQLite(同期ドライバ)+ decimal.js 等。ロジックは `src/domain`、DB は `src/server/db` に分ける(steering の structure.md)。テストは Vitest。

## Scope
- **In**: 雛形・lint・テスト基盤、DB スキーマ(全テーブル。`docs/legacy-analysis/01-data-model.md`)、マイグレーション、サンプルデータ(DbInitSample 相当、架空データ)、10進/丸めユーティリティ、入力検証(02-business-rules の A-1〜A-3)、共通UI部品、設定(M_SETTEI)の読み書き
- **Out**: 各業務画面、採番ロジック(shukka-flow)、計算(tanniryo-calc)、PDF

## Boundary Candidates
- DB 層(スキーマ・接続・トランザクション)
- 数値層(10進・丸め・桁)
- 検証層(スキーマ・メッセージ)
- 共通UI部品

## Out of Boundary
- 業務ロジック全般。キー型と採番は shukka-flow が所有する

## Upstream / Downstream
- **Upstream**: なし
- **Downstream**: 全 spec

## Existing Spec Touchpoints
- **Extends**: なし
- **Adjacent**: なし

## Constraints
- DB ファイルはサーバーのローカルディスク。WAL と `busy_timeout` を設定する
- FK と UNIQUE を DB に宣言する(現行はアプリ検査のみ)。例: 同日・同契約・同配合の予定
- 小数の保存形式(TEXT か整数スケールか)は design で決める。float は使わない
- better-sqlite3 は Windows と Node のバージョンで install の可否を実機確認する
- Next.js は最新のパッチ版を使う
