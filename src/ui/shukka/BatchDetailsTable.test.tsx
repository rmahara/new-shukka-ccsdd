import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { BatchDetailBin, BatchDetailInput } from '@/domain/shukka/batch-details';
import {
  BatchDetailsTable,
  initialDetailValues,
  type BatchDetailsTableProps,
} from './BatchDetailsTable';

afterEach(cleanup);

const CEMENT: BatchDetailBin = {
  binNo: 1,
  weighDecimals: 1,
  materialKind: 1,
  label: 'ビン1 N セメント',
};
const SAND: BatchDetailBin = { binNo: 4, weighDecimals: 0, materialKind: 4, label: 'ビン4 砂' };
const GRAVEL: BatchDetailBin = { binNo: 5, weighDecimals: 0, materialKind: 5, label: 'ビン5 砂利' };

const row = (
  binNo: number,
  setValue = '',
  measuredValue = '',
  surfaceWaterRate = '',
): BatchDetailInput => ({
  binNo,
  setValue,
  measuredValue,
  surfaceWaterRate,
});

function setup(overrides: Partial<BatchDetailsTableProps> = {}) {
  const onChange = vi.fn<BatchDetailsTableProps['onChange']>();
  const user = userEvent.setup();
  render(
    <BatchDetailsTable
      bins={[CEMENT, SAND, GRAVEL]}
      values={[row(1, '300.0', '301.5'), row(4, '800', '799', '3.5')]}
      errors={{}}
      onChange={onChange}
      {...overrides}
    />,
  );
  return { user, onChange };
}

describe('BatchDetailsTable', () => {
  test('ビンごとに 1 行、ビン番号の順にラベルと値を出す', () => {
    setup({ bins: [GRAVEL, CEMENT, SAND] });
    const rows = within(screen.getAllByRole('rowgroup')[1]!).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByRole('rowheader')).toHaveTextContent('ビン1 N セメント');
    expect(within(rows[2]!).getByRole('rowheader')).toHaveTextContent('ビン5 砂利');
    expect(screen.getByLabelText('ビン1 N セメントの設定値')).toHaveValue('300.0');
    expect(screen.getByLabelText('ビン1 N セメントの計量値')).toHaveValue('301.5');
    expect(screen.getByLabelText('ビン5 砂利の設定値')).toHaveValue('');
  });

  test('骨材以外のビンの表面水率は入力できない(読み取り専用)', async () => {
    const { user, onChange } = setup();
    const water = screen.getByLabelText('ビン1 N セメントの表面水率');
    expect(water).toHaveAttribute('readonly');
    await user.type(water, '1');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('ビン4 砂の表面水率')).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('ビン5 砂利の表面水率')).not.toHaveAttribute('readonly');
  });

  test('入力の変更が、全ビン分の値として onChange で親に伝わる(値は入力のまま)', async () => {
    const { user, onChange } = setup();
    await user.type(screen.getByLabelText('ビン4 砂の設定値'), '1');
    expect(onChange).toHaveBeenLastCalledWith([
      row(1, '300.0', '301.5'),
      row(4, '8001', '799', '3.5'),
      row(5),
    ]);
    await user.type(screen.getByLabelText('ビン5 砂利の表面水率'), '2');
    expect(onChange).toHaveBeenLastCalledWith([
      row(1, '300.0', '301.5'),
      row(4, '800', '799', '3.5'),
      row(5, '', '', '2'),
    ]);
  });

  test('disabled なら入力欄が無効になる', () => {
    setup({ disabled: true });
    expect(screen.getByLabelText('ビン1 N セメントの設定値')).toBeDisabled();
  });

  test('項目別エラーが該当の入力に結びつく', () => {
    setup({
      errors: {
        '1.setValue': '設定値が不正です。',
        '4.surfaceWaterRate': '表面水率が不正です。',
        '5.measuredValue': '計量値が必要です。',
      },
    });
    expect(screen.getByLabelText('ビン1 N セメントの設定値')).toHaveAccessibleDescription(
      '設定値が不正です。',
    );
    expect(screen.getByLabelText('ビン4 砂の表面水率')).toHaveAccessibleDescription(
      '表面水率が不正です。',
    );
    expect(screen.getByLabelText('ビン5 砂利の計量値')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('ビン1 N セメントの計量値')).not.toHaveAttribute('aria-invalid');
  });

  test('rows の誤りと行のビン番号の誤り、未知のキーは表の上の要約に出る', () => {
    setup({
      errors: {
        rows: 'いずれかのビンに入力してください。',
        '9.binNo': 'ビン9の行が正しくありません。',
        other: '想定外の誤りです。',
      },
    });
    const table = screen.getByRole('table');
    const messages = [
      'いずれかのビンに入力してください。',
      'ビン9の行が正しくありません。',
      '想定外の誤りです。',
    ];
    for (const message of messages) {
      const alert = screen.getByText(message);
      expect(alert).toHaveAttribute('role', 'alert');
      expect(table.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    }
  });

  test('表示中のビンの <binNo>.binNo の誤りは、その行に出す', () => {
    setup({ errors: { '4.binNo': '行が重複しています。' } });
    const rows = within(screen.getAllByRole('rowgroup')[1]!).getAllByRole('row');
    expect(within(rows[1]!).getByText('行が重複しています。')).toBeInTheDocument();
  });

  test('表に caption と列見出しがある', () => {
    setup();
    expect(screen.getByRole('table', { name: 'バッチの明細' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(4);
  });
});

describe('initialDetailValues(保存値の表示桁、8.13)', () => {
  test('ビンの桁を減らした後でも、保存値は桁を失わずに表示する', () => {
    const reduced: BatchDetailBin = { ...CEMENT, weighDecimals: 1 };
    const values = initialDetailValues([reduced], [row(1, '300.123', '301.5')]);
    expect(values).toEqual([row(1, '300.123', '301.5')]);
    setup({ bins: [reduced], values });
    expect(screen.getByLabelText('ビン1 N セメントの設定値')).toHaveValue('300.123');
  });

  test('ビンの桁より保存値の桁が少なければ 0 埋めし、保存のないビンは空欄', () => {
    expect(initialDetailValues([CEMENT, SAND], [row(1, '300', '12')])).toEqual([
      row(1, '300.0', '12.0'),
      row(4),
    ]);
  });
});
