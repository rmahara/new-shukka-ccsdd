'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { isValidDateText } from '@/domain/shukka/dates';
import styles from './ShukkaDateField.module.css';

const MIN_DATE = '2000-01-01';
const MAX_DATE = '2099-12-31';
const LABEL = '出荷日';

type ShukkaDateFieldProps =
  | {
      /** 予定の画面: 「予定のある出荷日」から選ぶ(options は新しい日順)。 */
      readonly mode: 'select';
      readonly value: string;
      readonly options?: readonly string[];
    }
  | {
      /** 出荷実績・動荷重の画面: 日付を入力する(2000-01-01〜2099-12-31)。 */
      readonly mode: 'input';
      readonly value: string;
      readonly options?: undefined;
    };

/** 出荷日の選択部品。正しい日付になったときだけ `?date=` を更新し、サーバーのページを読み直す。 */
export function ShukkaDateField(props: ShukkaDateFieldProps) {
  const { mode, value } = props;
  const id = useId();
  const router = useRouter();
  const pathname = usePathname();
  // 入力中の不正な値を画面に残すための下書き。props の日が変わったら追従する
  const [draft, setDraft] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);
  if (syncedValue !== value) {
    setSyncedValue(value);
    setDraft(value);
  }

  const handleChange = (next: string) => {
    setDraft(next);
    if (!isValidDateText(next)) return;
    router.push(`${pathname}?date=${next}`);
  };

  return (
    <div className={styles.field}>
      <label htmlFor={id}>{LABEL}</label>
      {mode === 'select' ? (
        <select
          id={id}
          className={styles.control}
          value={value}
          onChange={(event) => handleChange(event.target.value)}
        >
          {(props.options ?? []).map((date) => (
            <option key={date} value={date}>
              {date}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type="date"
          className={styles.control}
          min={MIN_DATE}
          max={MAX_DATE}
          value={draft}
          onChange={(event) => handleChange(event.target.value)}
        />
      )}
    </div>
  );
}
