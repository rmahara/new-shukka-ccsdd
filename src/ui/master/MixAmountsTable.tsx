'use client';

import type { BinRow } from '@/domain/master/bin';
import { materialLabel } from '@/domain/master/material-kind';
import type { MixRowInput } from '@/domain/master/mix-rows';
import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { displayDigits, formatDecimal } from '@/domain/numeric/format';
import type { FieldErrors } from '@/domain/result';
import { FieldError, fieldErrorProps } from '../FieldError';
import styles from './MixAmountsTable.module.css';

/** 入力できる項目(配合表単位量は反映の結果で、入力できない)。 */
export type MixAmountField = 'inputAmount' | 'ratio';

export interface MixAmountsTableProps {
  /** ビンの一覧(順序は問わない)。使用中のビンだけをビン番号の順に描く。 */
  readonly bins: readonly BinRow[];
  /** 行の現在値(文字列のまま)。行がないビンは空欄で表示する。 */
  readonly rows: readonly MixRowInput[];
  /** 項目別エラー。`<ビン番号>.<項目>` と区分別の `ratioTotal.<区分番号>` を使う。 */
  readonly errors: FieldErrors;
  readonly onChange: (binNo: number, field: MixAmountField, value: string) => void;
  readonly disabled?: boolean;
}

const RATIO_TOTAL_PREFIX = 'ratioTotal.';

/**
 * 保存値を表示用の文字列にする(11.5)。
 * ビンの小数桁と保存値の実際の小数桁の大きい方の桁数で表示するので、保存値は丸めない
 * (桁が足りなければ 0 埋め、多ければそのまま)。値がなければ空文字。
 */
export function formatStoredAmount(value: DecimalText | null, weighDecimals: number): string {
  if (value === null) return '';
  return formatDecimal(toDecimal(value), displayDigits(weighDecimals, value));
}

const EMPTY_ROW = { inputAmount: '', ratio: '', unitAmount: '' } as const;

/** 区分別の比率エラーを区分番号の順に取り出す。 */
function ratioTotalErrors(errors: FieldErrors): readonly (readonly [string, string])[] {
  return Object.entries(errors)
    .filter(([key, message]) => key.startsWith(RATIO_TOTAL_PREFIX) && message !== '')
    .sort(
      ([a], [b]) =>
        Number(a.slice(RATIO_TOTAL_PREFIX.length)) - Number(b.slice(RATIO_TOTAL_PREFIX.length)),
    );
}

/** 画面に出すビンの名前(材料名、なければビン記号)。 */
const binDisplayName = (bin: BinRow): string => bin.materialName ?? bin.binSymbol ?? '';

/**
 * 配合のビンごとの入力表(7.1〜7.5)。状態は持たず、値と変更は props で受け渡す。
 * 使用中のビンだけをビン番号の順に出し、単位量・比率は入力、配合表単位量は読み取り専用にする。
 * 区分別の比率エラーは表の上にまとめて出す。行に結びつかないエラーは呼び出し側が表示する。
 */
export function MixAmountsTable({ bins, rows, errors, onChange, disabled }: MixAmountsTableProps) {
  const rowByBinNo = new Map(rows.map((row) => [row.binNo, row]));
  const activeBins = bins.filter((bin) => bin.isActive).sort((a, b) => a.binNo - b.binNo);

  const renderInput = (bin: BinRow, field: MixAmountField | 'unitAmount', suffix: string) => {
    const binLabel = `ビン${bin.binNo} ${binDisplayName(bin)}`.trim();
    const name = `${bin.binNo}.${field}`;
    const value = (rowByBinNo.get(bin.binNo) ?? EMPTY_ROW)[field];
    const isReadOnly = field === 'unitAmount';
    return (
      <>
        <input
          type="text"
          inputMode="decimal"
          className={styles.numeric}
          aria-label={`${binLabel}の${suffix}`}
          value={value}
          readOnly={isReadOnly}
          disabled={disabled}
          onChange={
            isReadOnly ? undefined : (event) => onChange(bin.binNo, field, event.target.value)
          }
          {...fieldErrorProps(name, errors)}
        />
        <FieldError name={name} errors={errors} />
      </>
    );
  };

  return (
    <div>
      {ratioTotalErrors(errors).map(([key, message]) => (
        <p key={key} role="alert" className={styles.groupError}>
          {message}
        </p>
      ))}
      <table className={styles.table}>
        <caption className={styles.caption}>配合のビンごとの単位量</caption>
        <thead>
          <tr>
            <th scope="col">ビン番号</th>
            <th scope="col">材料区分</th>
            <th scope="col">材料名・ビン記号</th>
            <th scope="col">単位量</th>
            <th scope="col">比率(%)</th>
            <th scope="col">配合表単位量</th>
          </tr>
        </thead>
        <tbody>
          {activeBins.map((bin) => (
            <tr key={bin.binNo}>
              <th scope="row" className={styles.binNo}>
                {bin.binNo}
              </th>
              <td>{materialLabel(bin.materialKind)}</td>
              <td>{binDisplayName(bin)}</td>
              <td>{renderInput(bin, 'inputAmount', '単位量')}</td>
              <td>{renderInput(bin, 'ratio', '比率(%)')}</td>
              <td>{renderInput(bin, 'unitAmount', '配合表単位量')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
