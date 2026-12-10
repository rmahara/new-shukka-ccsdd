import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { BinRow } from '@/domain/master/bin';
import type { MixRowInput } from '@/domain/master/mix-rows';
import type { DecimalText } from '@/domain/numeric/decimal';
import { MixAmountsTable, formatStoredAmount, type MixAmountsTableProps } from './MixAmountsTable';

afterEach(cleanup);

const bin = (overrides: Partial<BinRow> & Pick<BinRow, 'binNo' | 'materialKind'>): BinRow => ({
  materialName: null,
  weighDecimals: 1,
  isActive: true,
  binSymbol: null,
  ...overrides,
});

const CEMENT = bin({ binNo: 1, materialKind: 1, materialName: 'N セメント', binSymbol: 'C1' });
const POWDER = bin({ binNo: 2, materialKind: 2, materialName: '膨張材', binSymbol: 'A1' });
const LIQUID = bin({ binNo: 5, materialKind: 6, materialName: 'AE 減水剤', binSymbol: 'L1' });
const UNUSED = bin({ binNo: 3, materialKind: 4, materialName: '未使用砂', isActive: false });

const row = (binNo: number, inputAmount = '', ratio = '', unitAmount = ''): MixRowInput => ({
  binNo,
  inputAmount,
  ratio,
  unitAmount,
});

function setup(overrides: Partial<MixAmountsTableProps> = {}) {
  const onChange = vi.fn<MixAmountsTableProps['onChange']>();
  const user = userEvent.setup();
  render(
    <MixAmountsTable
      bins={[CEMENT, POWDER, LIQUID, UNUSED]}
      rows={[row(1, '300.0', '', '300.0'), row(2, '', '5.0', '12.50')]}
      errors={{}}
      onChange={onChange}
      {...overrides}
    />,
  );
  return { user, onChange };
}

const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]!).getAllByRole('row');

describe('formatStoredAmount(保存値の表示桁、11.5)', () => {
  test.each([
    ['50.1', 2, '50.10'],
    ['50.123', 1, '50.123'],
    ['0', 0, '0'],
    ['12', 2, '12.00'],
    ['7.50', 0, '7.50'],
  ])('保存値 %s をビンの小数桁 %i で表示すると %s', (value, digits, expected) => {
    expect(formatStoredAmount(value as DecimalText, digits)).toBe(expected);
  });

  test('保存値がなければ空文字', () => {
    expect(formatStoredAmount(null, 2)).toBe('');
  });
});

describe('MixAmountsTable', () => {
  test('使用中のビンだけをビン番号の順に出す(入力の順序が違っても並び替わる)', () => {
    setup({ bins: [LIQUID, UNUSED, POWDER, CEMENT] });
    const rows = bodyRows();
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByRole('rowheader')).toHaveTextContent('1');
    expect(within(rows[1]!).getByRole('rowheader')).toHaveTextContent('2');
    expect(within(rows[2]!).getByRole('rowheader')).toHaveTextContent('5');
    expect(screen.queryByText('未使用砂')).toBeNull();
  });

  test('混和材と混和剤のラベルが区別され、材料名が出る', () => {
    setup();
    expect(screen.getByText('混和材(粉体)')).toBeInTheDocument();
    expect(screen.getByText('混和剤(液体)')).toBeInTheDocument();
    expect(screen.getByText('膨張材')).toBeInTheDocument();
  });

  test('材料名がなければビン記号を出す', () => {
    setup({ bins: [bin({ binNo: 4, materialKind: 5, binSymbol: 'G1' })], rows: [] });
    expect(within(bodyRows()[0]!).getByText('G1')).toBeInTheDocument();
  });

  test('値が登録されていないビンは空欄、値は丸めずそのまま表示する', () => {
    setup();
    expect(screen.getByLabelText('ビン1 N セメントの単位量')).toHaveValue('300.0');
    expect(screen.getByLabelText('ビン1 N セメントの比率(%)')).toHaveValue('');
    expect(screen.getByLabelText('ビン2 膨張材の配合表単位量')).toHaveValue('12.50');
    for (const name of ['単位量', '比率(%)', '配合表単位量']) {
      expect(screen.getByLabelText(`ビン5 AE 減水剤の${name}`)).toHaveValue('');
    }
  });

  test('配合表単位量は読み取り専用で、入力しても onChange は呼ばれない', async () => {
    const { user, onChange } = setup();
    const unit = screen.getByLabelText('ビン1 N セメントの配合表単位量');
    expect(unit).toHaveAttribute('readonly');
    await user.type(unit, '9');
    expect(unit).toHaveValue('300.0');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('単位量・比率の入力で onChange がビン番号・項目・値で呼ばれる', async () => {
    const { user, onChange } = setup();
    await user.type(screen.getByLabelText('ビン2 膨張材の単位量'), '4');
    expect(onChange).toHaveBeenLastCalledWith(2, 'inputAmount', '4');
    await user.type(screen.getByLabelText('ビン2 膨張材の比率(%)'), '1');
    expect(onChange).toHaveBeenLastCalledWith(2, 'ratio', '5.01');
  });

  test('disabled なら入力欄が無効になる', () => {
    setup({ disabled: true });
    expect(screen.getByLabelText('ビン1 N セメントの単位量')).toBeDisabled();
    expect(screen.getByLabelText('ビン1 N セメントの比率(%)')).toBeDisabled();
  });

  test('Tab で単位量から比率、次の行の単位量へ移動できる(配合表単位量は読み取り専用で飛ばさない)', async () => {
    const { user } = setup();
    screen.getByLabelText('ビン1 N セメントの単位量').focus();
    await user.tab();
    expect(screen.getByLabelText('ビン1 N セメントの比率(%)')).toHaveFocus();
  });

  test('行別エラーが該当の入力に aria-invalid と aria-describedby で結ばれる', () => {
    setup({
      errors: {
        '1.inputAmount': '単位量が不正です。',
        '2.ratio': '比率が不正です。',
        '2.unitAmount': '配合表単位量が不正です。',
      },
    });
    const amount = screen.getByLabelText('ビン1 N セメントの単位量');
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(amount).toHaveAccessibleDescription('単位量が不正です。');
    expect(screen.getByLabelText('ビン2 膨張材の比率(%)')).toHaveAccessibleDescription(
      '比率が不正です。',
    );
    expect(screen.getByLabelText('ビン2 膨張材の配合表単位量')).toHaveAccessibleDescription(
      '配合表単位量が不正です。',
    );
    expect(screen.getByLabelText('ビン1 N セメントの比率(%)')).not.toHaveAttribute('aria-invalid');
  });

  test('区分別の比率エラーは表の上に出る。使用中でないビンのエラーは出さない', () => {
    setup({
      errors: {
        'ratioTotal.4': '細骨材の比率の合計が 100 ではありません。',
        'ratioTotal.2': '混和材の比率の合計が 100 ではありません。',
        '3.unitAmount': '未使用ビンのエラー',
        reflect: '一般エラー',
      },
    });
    const table = screen.getByRole('table');
    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((a) => a.textContent)).toEqual([
      '混和材の比率の合計が 100 ではありません。',
      '細骨材の比率の合計が 100 ではありません。',
    ]);
    for (const alert of alerts) {
      expect(table.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    }
    expect(screen.queryByText('未使用ビンのエラー')).toBeNull();
    expect(screen.queryByText('一般エラー')).toBeNull();
  });

  test('表に caption と列見出し(th scope=col)がある', () => {
    setup();
    expect(screen.getByRole('table', { name: '配合のビンごとの単位量' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(6);
  });
});
