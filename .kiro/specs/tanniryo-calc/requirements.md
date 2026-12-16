# Requirements Document

## Project Description (Input)
単位量計量印字記録の中核である「単位量計算と合否判定」を、レガシーのサンプルデータでの結果と一致する形で再現する。計算は DB に依存しない純粋なロジックとし、帳票(PDF)の描画は対象にしない。

- **誰の課題か**: 品質記録(単位量計量印字記録)を出力する工場の担当者と、後続の帳票(PDF)を開発するチーム。
- **現状**: 現行(C# WinForms + SQLite)は `TanniryoCalc`(読み込み → 計算 → 印字行)と出力条件画面(FrmTanniryoJoken)で計算している。仕様は `docs/legacy-analysis/03-reports-and-calc.md` の §1〜3。桁・丸め位置・列割り当ての規則が複雑で、再現を誤ると品質記録の結果が変わる。計算は C# `decimal` の四捨五入で、丸める行が指定されている。
- **変えたいこと**:
  - 伝票ごとに、順算・逆算・〔A〕〔B〕・差(%)・合否が、レガシーのサンプルデータでの結果と一致する。
  - ビンから帳票の列への割り当て(15 列、あふれた場合の警告)が現行と同じになる。
  - 出力条件(出荷日範囲、出荷No範囲、判定基準、差の桁)を指定して、対象伝票を抽出できる。
- **対象外**: PDF の描画とレイアウト(report-pdf)、動荷重の入力(shukka-flow)。

詳細な前提・制約・要判断(判定基準の保存、初期値)は `brief.md` を参照する。

## Requirements
<!-- Will be generated in /kiro-spec-requirements phase -->
