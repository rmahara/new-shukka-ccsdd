# Brief: shukka-flow

## Problem
出荷の中核(予定 → 実績(伝票)→ 動荷重)と、その採番・親子の整合性を、複数端末の同時利用でも壊れない形で再現する必要がある。

## Current State
現行は FrmYotei / FrmJisseki / FrmDokaju の3画面。採番は `MAX+1` をトランザクション内で読むだけで、DB 制約が無い。仕様は `02-business-rules.md` の E・F・G。

## Desired Outcome
- 出荷予定・出荷実績・動荷重を、現行と同じ入力ルールと削除ガードで登録できる
- 出荷No-枝番、伝票No(累計台数)、当日伝票累計台数、バッチ数、当日累計バッチ数が、現行と同じ規則で採番される
- 同時に登録しても、採番の重複や欠落が起きない

## Approach
採番とキー型(YoteiKey / DenpyoKey)をドメインとして持ち、DB のトランザクションと UNIQUE 制約で守る。画面は共通UI部品で組む。

## Scope
- **In**: 出荷予定(YT-01〜12)、出荷実績(JS-01〜11)、動荷重(DK-01〜15)、キー型と採番(`01-data-model.md` §3)、予定数量・製造量・練量・計量値の入力検証
- **Out**: 単位量の計算と合否判定、帳票、指示配合値(T_YOTEI_SHIJI)の入力画面(現行にも無い)

## Boundary Candidates
- 予定 / 実績 / 動荷重の3画面
- キー型と採番ロジック
- 親子の削除ガード(予定→伝票→バッチ)

## Out of Boundary
- 単位量計算(tanniryo-calc)、納入書の「累計」計算(report-pdf)

## Upstream / Downstream
- **Upstream**: foundation、master-data(契約・配合・ビン)
- **Downstream**: tanniryo-calc、report-pdf

## Existing Spec Touchpoints
- **Extends**: なし
- **Adjacent**: master-data(削除ガードが参照)

## Constraints
- 設定値(SETTEI_CHI)は現行どおり**手入力**。自動計算はしない(DK-15)
- バッチ単位の値(練量・計量時刻・当日累計バッチ数)の非正規形(全ビン行に複製)をどう持つかは design で判断する。現行は最大値などで矛盾を吸収している(D-9)
- 欠番・番号再利用の挙動(最大番号を消すと次で再利用)は現行どおりにするか design で判断し、記録する
- 時刻は `HH:mm` のみ(24:00以降は不可)。日付は2000〜2099年
