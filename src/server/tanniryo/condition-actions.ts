import { z } from 'zod';
import { SETTING_KEYS, hanteiKijunKey } from '@/domain/settings/keys';
import { validateJudgeSettings } from '@/domain/tanniryo/condition';
import { ActionFailure, createAction, type ActionDeps } from '@/server/actions/define-action';
import { getDb } from '@/server/db/connection';
import { writeSetting } from '@/server/db/settings-repo';

/** 保存する判定基準の材料区分(1〜6)。 */
const KINDS = [1, 2, 3, 4, 5, 6] as const;

/** 送られていない項目は空の入力として扱い、domain の検証で項目別の誤りにする。 */
const textField = z.string().default('');

/** 保存の入力。判定基準 6 区分と差の桁だけを受ける(出荷日・出荷No・基準を印字するは受けない)。 */
const saveSchema = z.object({
  kijun1: textField,
  kijun2: textField,
  kijun3: textField,
  kijun4: textField,
  kijun5: textField,
  kijun6: textField,
  gosaDigits: textField,
});

/** 判定基準の保存の成功値。画面は `tanniryoMessages.saved` を通知に使う。 */
export interface SaveJudgeSettingsOutcome {
  readonly saved: true;
}

/**
 * 判定基準と差の桁の保存の Server Action 実体を作る(テストは一時 DB を注入する)。
 * 検証がすべて通ったときだけ、同じ BEGIN IMMEDIATE の中で 7 件を書き込む(要件 2.1, 2.2)。
 */
export function createConditionActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const saveJudgeSettings = defineAction({
    name: 'saveJudgeSettings',
    schema: saveSchema,
    handler: (input, tx): SaveJudgeSettingsOutcome => {
      const result = validateJudgeSettings(input);
      if (!result.ok) {
        throw new ActionFailure({ kind: 'validation', fieldErrors: result.errors });
      }
      const { kijunByKind, gosaDigits } = result.value;
      for (const kind of KINDS) {
        writeSetting(tx, hanteiKijunKey(kind), kijunByKind[kind]);
      }
      writeSetting(tx, SETTING_KEYS.gosaDigits, String(gosaDigits));
      return { saved: true };
    },
  });

  return { saveJudgeSettings };
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const conditionActions = createConditionActions({ getDb });
