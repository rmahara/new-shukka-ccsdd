# Brief: master-data

## Problem
出荷・計算・帳票は、契約・配合・計量ビンのマスタが前提になる。現行の登録・削除ガード・配合表単位量への反映ルールを再現する必要がある。

## Current State
現行は FrmKeiyaku / FrmHaigo / FrmBin の3画面。`docs/legacy-analysis/02-business-rules.md` の B・C・D に仕様がある。

## Desired Outcome
- 契約・配合・計量ビンを、現行と同じ入力ルールで登録・更新・削除できる
- 配合の単位量・比率から、配合表単位量への反映(HaigoHanei 相当)が現行と同じ結果になる
- 使用中のマスタは、現行と同じメッセージで削除を拒否する

## Approach
配合反映は純粋関数にして、現行の挙動(端数は最後のビンで調整)を特性化テストで固定する。登録は Server Action、画面は共通UI部品で組む。

## Scope
- **In**: 契約マスタ(KY-01〜04)、計量ビンマスタ(BN-01〜08)、配合情報(HG-01〜12)、配合表単位量への反映(HN-01〜08)、材料区分とビン数上限の管理
- **Out**: 帳票の列割り当て(tanniryo-calc)、出荷系の画面

## Boundary Candidates
- 契約 / ビン / 配合の3マスタ
- 配合反映の純粋ロジック
- 削除ガード(他テーブルからの参照確認)

## Out of Boundary
- 配合に対する出荷の集計、会社名・工場名の編集画面(現行に無い)

## Upstream / Downstream
- **Upstream**: foundation
- **Downstream**: shukka-flow(契約・配合の選択)、tanniryo-calc(ビン・配合表単位量)、report-pdf

## Existing Spec Touchpoints
- **Extends**: なし
- **Adjacent**: foundation(検証・共通UI)、shukka-flow(削除ガードが参照)

## Constraints
- 要判断: HaigoHanei で、比率のないビンに入力単位量があると、合計に含まれるが結果は空欄になる(04 の A-5)。現行どおり再現し、判断を requirements に記録する
- 材料区分: セメント1、混和材2、水1、細骨材3、粗骨材3、混和剤3 のビン上限。ビン番号は1〜13
- 「混和材」と「混和剤」は1字違い。UI 文言で混同しないようにする
