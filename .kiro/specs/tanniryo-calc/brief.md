# Brief: tanniryo-calc

## Problem
単位量計量印字記録の中核である単位量計算と合否判定は、桁・丸め位置・列割り当ての規則が複雑で、再現を誤ると品質記録の結果が変わる。

## Current State
現行は `TanniryoCalc`(Yomikomi → Keisan → 印字行)と、出力条件画面(FrmTanniryoJoken)。仕様は `03-reports-and-calc.md` の §1〜3。計算は C# `decimal` の四捨五入で、丸める行が指定されている。

## Desired Outcome
- 伝票ごとに、順算・逆算・〔A〕〔B〕・差(%)・合否が、レガシーのサンプルデータでの結果と一致する
- ビンから帳票の列への割り当て(15列、あふれた場合の警告)が現行と同じになる
- 出力条件(出荷日範囲、出荷No範囲、判定基準、差の桁)を指定して、対象伝票を抽出できる

## Approach
計算を DB に依存しない純粋関数(入力モデル → 結果モデル)として実装する。データ読み込み(Yomikomi 相当)は別関数に分ける。10進演算は foundation のユーティリティを使い、各行の丸め位置を `03` の指定どおりにする。

## Scope
- **In**: 対象伝票の抽出(出荷No範囲の前方一致を含む)、列割り当て(GetBinRetsu)、順算(e〜m)、逆算(q〜w)、設定値計・計量値計、〔A〕〔B〕、差(%)、合否判定、印字行モデル(行の並びと桁・書式)、出力条件の入力検証と判定基準・差の桁の保存
- **Out**: PDF の描画とレイアウト(report-pdf)、動荷重の入力(shukka-flow)

## Boundary Candidates
- 計算の純粋ロジック
- データ読み込み(DB → 入力モデル)
- 印字行モデルの生成
- 出力条件(検証・保存)

## Out of Boundary
- 用紙・フォント・罫線・改ページ(report-pdf)

## Upstream / Downstream
- **Upstream**: foundation、master-data、shukka-flow
- **Downstream**: report-pdf

## Existing Spec Touchpoints
- **Extends**: なし
- **Adjacent**: report-pdf(印字行モデルが入力になる)

## Constraints
- 最重要: 丸めは四捨五入(0から遠ざかる)で、途中値は丸めない。〔A〕〔B〕・設定値単位量は計量桁+1。差の判定は丸めた値で行う
- 割る数は「製造量×容積割増」で、バッチ練量の合計ではない(整合チェックは現行に無い。04 の A-4)
- 要判断: 「プレビュー」押下で判定基準が保存される副作用(A-10)。Web版でも保存するか、requirements で決める
- 要判断: 判定基準の初期値が 0 だと全件ほぼ不合格になりうる(A-11)
- 指示配合値は常に空(入力画面が無い)ため、順算は配合計画値を使う経路が実質の標準になる
- 特性化テストの基準にサンプルデータ(不合格ケース・境界値ケースを含む)を使う
