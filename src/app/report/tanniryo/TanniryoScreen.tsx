'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import type { Result } from '@/domain/result';
import {
  rawToSearchParams,
  type ConditionErrors,
  type RawCondition,
} from '@/domain/tanniryo/condition';
import { KIJUN_FIELD_KEYS } from '@/domain/tanniryo/types';
import { ConditionForm } from '@/ui/tanniryo/ConditionForm';
import { ACTION_FAILURE_MESSAGE } from '@/ui/useEditorState';
import { saveJudgeSettings } from './actions';

const MENU_PATH = '/';
const TANNIRYO_PATH = '/report/tanniryo';

export interface TanniryoScreenProps {
  /** 入力欄の初期値(検索条件または保存済みの値から作る)。 */
  readonly initial: RawCondition;
  /** サーバーが検証した誤り。 */
  readonly initialErrors: ConditionErrors;
  /** 元の検索条件の文字列。変わると入力欄を作り直す(ブラウザの戻る・進む対策)。 */
  readonly searchKey: string;
  /** 結果の確認表示(Server Component)。ここでは並べるだけにする。 */
  readonly children?: ReactNode;
}

/** 保存の結果として画面に出す状態。 */
interface SaveOutcome {
  readonly saved: boolean;
  readonly errors: ConditionErrors;
  readonly failureMessage: string | null;
}

/** 保存に送る値。基準 6 区分と差の桁だけで、出荷日・出荷No・基準を印字するは送らない。 */
function toSaveFormData(raw: RawCondition): FormData {
  const fd = new FormData();
  for (const key of [...KIJUN_FIELD_KEYS, 'gosaDigits'] as const) {
    fd.set(key, raw[key]);
  }
  return fd;
}

function toOutcome(result: Result<unknown>): SaveOutcome {
  if (result.ok) return { saved: true, errors: {}, failureMessage: null };
  if (result.error.kind === 'validation') {
    return { saved: false, errors: result.error.fieldErrors, failureMessage: null };
  }
  return { saved: false, errors: {}, failureMessage: result.error.message };
}

const FAILED_OUTCOME: SaveOutcome = {
  saved: false,
  errors: {},
  failureMessage: ACTION_FAILURE_MESSAGE,
};

interface PanelProps {
  readonly initial: RawCondition;
  readonly initialErrors: ConditionErrors;
}

/** 入力欄と、保存・遷移・閉じるの結線。searchKey ごとに作り直される。 */
function ConditionPanel({ initial, initialErrors }: PanelProps) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  // 同じ描画内の連続クリックでも二重に送らないための同期的な印。
  const inFlight = useRef(false);

  const save = async (raw: RawCondition) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      setOutcome(toOutcome(await saveJudgeSettings(toSaveFormData(raw))));
    } catch {
      setOutcome(FAILED_OUTCOME);
    } finally {
      inFlight.current = false;
    }
  };

  // 検証を通さずに URL にし、誤りはサーバー側の検証で項目別に出す。
  const show = (raw: RawCondition) =>
    router.push(`${TANNIRYO_PATH}?${rawToSearchParams(raw).toString()}`);

  return (
    <>
      <ConditionForm
        initial={initial}
        errors={outcome === null ? initialErrors : outcome.errors}
        saved={outcome?.saved ?? false}
        onSave={(raw) => void save(raw)}
        onShow={show}
      />
      {outcome?.failureMessage ? <p role="alert">{outcome.failureMessage}</p> : null}
      <div>
        <button type="button" onClick={() => router.push(MENU_PATH)}>
          閉じる
        </button>
      </div>
    </>
  );
}

/** 出力条件の入力欄と結果の確認表示を並べる薄い包み。 */
export function TanniryoScreen({
  initial,
  initialErrors,
  searchKey,
  children,
}: TanniryoScreenProps) {
  return (
    <>
      <ConditionPanel key={searchKey} initial={initial} initialErrors={initialErrors} />
      {children}
    </>
  );
}
