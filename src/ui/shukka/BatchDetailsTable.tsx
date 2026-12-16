'use client';

import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { formatDecimal } from '@/domain/numeric/format';
import type { FieldErrors } from '@/domain/result';
import {
  allowsSurfaceWater,
  detailDisplayDigits,
  type BatchDetailBin,
  type BatchDetailInput,
  type BatchDetailStored,
} from '@/domain/shukka/batch-details';
import { FieldError, fieldErrorProps } from '../FieldError';
import styles from './BatchDetailsTable.module.css';

type DetailField = 'setValue' | 'measuredValue' | 'surfaceWaterRate';

const FIELD_LABELS: Readonly<Record<DetailField, string>> = {
  setValue: '設定値',
  measuredValue: '計量値',
  surfaceWaterRate: '表面水率',
};
const FIELDS: readonly DetailField[] = ['setValue', 'measuredValue', 'surfaceWaterRate'];
const ROW_ERROR_SUFFIXES: readonly string[] = [...FIELDS, 'binNo'];

export interface BatchDetailsTableProps {
  /** 表示するビン(使用中 + 登録済み。順序は問わず、ビン番号の順に描く)。 */
  readonly bins: readonly BatchDetailBin[];
  /** ビンごとの現在の入力(文字列のまま)。行がないビンは空欄で表示する。 */
  readonly values: readonly BatchDetailInput[];
  /** 項目別エラー。`<ビン番号>.<項目>`、`<ビン番号>.binNo`、`rows` を使う。 */
  readonly errors: FieldErrors;
  /** 変更後の、表示中の全ビン分の入力を渡す。 */
  readonly onChange: (next: readonly BatchDetailInput[]) => void;
  readonly disabled?: boolean;
}

const blankRow = (binNo: number): BatchDetailInput => ({
  binNo,
  setValue: '',
  measuredValue: '',
  surfaceWaterRate: '',
});

/** 保存値を表示用の文字列にする。ビンの桁と保存値の桁の大きいほうで表示し、丸めない(8.13)。 */
function formatStored(bin: BatchDetailBin, value: string): string {
  if (value.trim() === '') return '';
  return formatDecimal(toDecimal(value.trim() as DecimalText), detailDisplayDigits(bin, value));
}

/**
 * 保存済みの明細から、表の初期値を作る。設定値・計量値は 8.13 の表示桁で整える。
 * 表面水率は保存した文字列のまま。保存のないビンは空欄の行にする。
 */
export function initialDetailValues(
  bins: readonly BatchDetailBin[],
  stored: readonly BatchDetailStored[],
): readonly BatchDetailInput[] {
  const storedByNo = new Map(stored.map((row) => [row.binNo, row]));
  return [...bins]
    .sort((a, b) => a.binNo - b.binNo)
    .map((bin) => {
      const saved = storedByNo.get(bin.binNo);
      if (saved === undefined) return blankRow(bin.binNo);
      return {
        binNo: bin.binNo,
        setValue: formatStored(bin, saved.setValue),
        measuredValue: formatStored(bin, saved.measuredValue),
        surfaceWaterRate: saved.surfaceWaterRate,
      };
    });
}

/** 行に出せないエラー(rows、表示していないビン、未知のキー)を表の上の要約用に取り出す。 */
function summaryErrors(errors: FieldErrors, binNos: ReadonlySet<number>): readonly string[] {
  const rowKeys = new Set(
    [...binNos].flatMap((binNo) => ROW_ERROR_SUFFIXES.map((suffix) => `${binNo}.${suffix}`)),
  );
  return Object.entries(errors)
    .filter(([key, message]) => message !== '' && !rowKeys.has(key))
    .map(([, message]) => message);
}

/**
 * バッチの明細の入力表(8.1, 8.4, 8.7, 8.11, 8.13)。状態は持たず、値と変更は props で受け渡す。
 * 値は入力のまま扱い、計算しない。表面水率は骨材(細骨材・粗骨材)以外では読み取り専用にする。
 */
export function BatchDetailsTable({
  bins,
  values,
  errors,
  onChange,
  disabled,
}: BatchDetailsTableProps) {
  const sortedBins = [...bins].sort((a, b) => a.binNo - b.binNo);
  const rows = sortedBins.map(
    (bin) => values.find((value) => value.binNo === bin.binNo) ?? blankRow(bin.binNo),
  );

  const handleChange = (binNo: number, field: DetailField, value: string): void => {
    onChange(rows.map((row) => (row.binNo === binNo ? { ...row, [field]: value } : row)));
  };

  const summary = summaryErrors(errors, new Set(sortedBins.map((bin) => bin.binNo)));

  return (
    <div>
      {summary.map((message, index) => (
        <p key={`${index}-${message}`} role="alert" className={styles.summaryError}>
          {message}
        </p>
      ))}
      <table className={styles.table}>
        <caption className={styles.caption}>バッチの明細</caption>
        <thead>
          <tr>
            <th scope="col">ビン</th>
            <th scope="col">設定値</th>
            <th scope="col">計量値</th>
            <th scope="col">表面水率(%)</th>
          </tr>
        </thead>
        <tbody>
          {sortedBins.map((bin, index) => {
            const row = rows[index]!;
            const rowErrorName = `${bin.binNo}.binNo`;
            return (
              <tr key={bin.binNo}>
                <th scope="row">
                  {bin.label}
                  <FieldError name={rowErrorName} errors={errors} />
                </th>
                {FIELDS.map((field) => {
                  const name = `${bin.binNo}.${field}`;
                  const isReadOnly =
                    field === 'surfaceWaterRate' && !allowsSurfaceWater(bin.materialKind);
                  return (
                    <td key={field} className={isReadOnly ? styles.readonlyCell : undefined}>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={styles.numeric}
                        aria-label={`${bin.label}の${FIELD_LABELS[field]}`}
                        value={row[field]}
                        readOnly={isReadOnly}
                        disabled={disabled}
                        onChange={
                          isReadOnly
                            ? undefined
                            : (event) => handleChange(bin.binNo, field, event.target.value)
                        }
                        {...fieldErrorProps(name, errors)}
                      />
                      <FieldError name={name} errors={errors} />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
