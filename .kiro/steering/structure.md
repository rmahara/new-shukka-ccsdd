# Project Structure

## Organization Philosophy

**ドメイン別(機能別)+ 純粋ロジックの分離**。コードは業務ドメインごとに分け、各ドメインの中で「ロジック(純粋)/ データアクセス / UI」を分ける。
依存の向きは `UI → アクション(境界)→ ロジック・データアクセス` の一方向。ロジック層は UI・DB・Next.js に依存しない。

## Directory Patterns(予定。Next.js 作成後に実態に合わせて更新)

### 画面・ルート
**Location**: `/src/app/`
**Purpose**: Next.js のルート。マスタ(`master/`)、出荷(`shukka/`)、帳票(`report/`)の3グループで構成。ページは薄く保ち、ロジックを持たない

### ドメイン
**Location**: `/src/domain/<domain>/`
**Purpose**: ドメインごとの純粋ロジック・型・検証スキーマ(例: `tanniryo/`(単位量計算)、`haigo/`(配合反映)、`shukka-key/`(採番・キー))
**Example**: 単位量計算は入力(読み込んだデータ)から結果を返す純粋関数。DB を触らない

### データアクセス
**Location**: `/src/server/db/`
**Purpose**: スキーマ定義、マイグレーション、リポジトリ。採番や親子の整合性はトランザクション内で処理する

### 帳票
**Location**: `/src/server/report/`
**Purpose**: PDF 生成。レイアウト定数(用紙・余白・列幅・フォントサイズ)を1か所に集約し、描画と分離する

### テスト
**Location**: 対象と同じ階層の `*.test.ts`、E2E は `/e2e/`
**Purpose**: 計算ロジックは、レガシーのサンプルデータを使った特性化テストを置く

### ドキュメント
**Location**: `/docs/legacy-analysis/`
**Purpose**: 現行(レガシー)仕様の調査結果。刷新の一次資料として spec から参照する

## Naming Conventions

- **Files**: kebab-case(例: `tanniryo-calc.ts`)。React コンポーネントのファイルは PascalCase
- **Components**: PascalCase
- **Functions / variables**: camelCase、真偽値は `is` / `has` / `should` / `can` で始める
- **Constants**: UPPER_SNAKE_CASE
- **業務用語**: ドメイン用語はレガシーのローマ字(Yotei, Jisseki, Haigo 等)ではなく、意味の分かる英語を基本とする。対応表は `docs/` に置き、画面の表示は現行の日本語用語を維持する

## Import Organization

```typescript
import { calcTanniryo } from '@/domain/tanniryo'   // 絶対パス(ドメイン)
import { toRow } from './mapper'                    // 同一ディレクトリは相対
```

**Path Aliases**:
- `@/`: `src/`

## Code Organization Principles

- ロジック層(`/src/domain`)は DB・HTTP・React を import しない
- DB に触れるのは `/src/server/db` のみ。UI から直接 SQL を呼ばない
- 検証スキーマはドメイン側に置き、画面(クライアント)とアクション(サーバー)で共有する
- 外部入力は境界で必ず検証する。ロジック層は検証済みの値を受け取る

---
_Document patterns, not file trees. New files following patterns shouldn't require updates_
_updated_at: 2026-12-09_
