import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ConditionErrors, RawCondition } from '@/domain/tanniryo/condition';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { ConditionForm } from './ConditionForm';

afterEach(cleanup);

const INITIAL: RawCondition = {
  shipDateFrom: '2026-12-01',
  shipDateTo: '2026-12-15',
  shipNoFrom: '002',
  shipNoTo: '010-01',
  kijun1: '1.5',
  kijun2: '2',
  kijun3: '1',
  kijun4: '3',
  kijun5: '3.5',
  kijun6: '4',
  gosaDigits: '1',
  showKijun: true,
};

const KIND_LABELS = ['セメント', '混和材', '水', '細骨材', '粗骨材', '混和剤'] as const;

interface Overrides {
  readonly initial?: RawCondition;
  readonly errors?: ConditionErrors;
  readonly saved?: boolean;
  readonly onSave?: (raw: RawCondition) => void;
  readonly onShow?: (raw: RawCondition) => void;
}

function renderForm(overrides: Overrides = {}) {
  const onSave = overrides.onSave ?? vi.fn();
  const onShow = overrides.onShow ?? vi.fn();
  render(
    <ConditionForm
      initial={overrides.initial ?? INITIAL}
      errors={overrides.errors ?? {}}
      saved={overrides.saved ?? false}
      onSave={onSave}
      onShow={onShow}
    />,
  );
  return { onSave, onShow };
}

const kijunInput = (label: string) => screen.getByLabelText(new RegExp(`^${label}`));

describe('ConditionForm 初期値', () => {
  test('渡された値を各入力欄に表示する', () => {
    renderForm();

    expect(screen.getByLabelText('出荷日(開始)')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('出荷日(終了)')).toHaveValue('2026-12-15');
    expect(screen.getByLabelText('出荷No(開始)')).toHaveValue('002');
    expect(screen.getByLabelText('出荷No(終了)')).toHaveValue('010-01');
    expect(kijunInput('セメント')).toHaveValue('1.5');
    expect(kijunInput('粗骨材')).toHaveValue('3.5');
    expect(screen.getByLabelText('差の桁')).toHaveValue('1');
    expect(screen.getByLabelText('基準を印字する')).toBeChecked();
  });

  test('判定基準は 6 区分を区分名のラベルつきで並べる', () => {
    renderForm();

    const labels = screen
      .getAllByLabelText(/^(セメント|混和材|水|細骨材|粗骨材|混和剤)/)
      .map((el) => el.getAttribute('name'));
    expect(labels).toEqual(['kijun1', 'kijun2', 'kijun3', 'kijun4', 'kijun5', 'kijun6']);
    for (const name of KIND_LABELS) {
      expect(kijunInput(name)).toBeInTheDocument();
    }
  });

  test('差の桁は 0・1・2 から選べる', () => {
    renderForm();

    const options = screen.getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(['0', '1', '2']);
  });

  test('出荷No の入力例を示す', () => {
    renderForm();

    expect(screen.getByLabelText('出荷No(開始)')).toHaveAttribute('placeholder', '002-01-003');
    expect(screen.getByText(/入力例: 002 \/ 002-01 \/ 002-01-003/)).toBeInTheDocument();
  });

  test('会社名・工場名の欄は無い', () => {
    renderForm();

    expect(screen.queryByLabelText(/会社/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/工場/)).not.toBeInTheDocument();
  });

  test('ボタンは「保存」と「結果を表示」の 2 つ', () => {
    renderForm();

    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons).toEqual(['保存', '結果を表示']);
  });

  test('基準を印字するがオフの初期値はオフで表示する', () => {
    renderForm({ initial: { ...INITIAL, showKijun: false } });

    expect(screen.getByLabelText('基準を印字する')).not.toBeChecked();
  });
});

describe('ConditionForm 基準 0 の注意', () => {
  test.each(['0', '0.0', '0.00', ' 0 '])('基準が %j のとき注意を表示する', (value) => {
    renderForm({ initial: { ...INITIAL, kijun3: value } });

    expect(screen.getByText(tanniryoMessages.zeroKijunNotice)).toBeInTheDocument();
  });

  test.each(['0.1', '1', '', '10', '00.5', '0x0', '1e0', '0e0', '.', '-0'])(
    '基準が %j のとき注意を出さない',
    (value) => {
      renderForm({ initial: { ...INITIAL, kijun3: value } });

      expect(screen.queryByText(tanniryoMessages.zeroKijunNotice)).not.toBeInTheDocument();
    },
  );

  test('基準がすべて 0 でなければ非表示', () => {
    renderForm();

    expect(screen.queryByText(tanniryoMessages.zeroKijunNotice)).not.toBeInTheDocument();
  });

  test('入力を 0 に変えると表示され、戻すと消える', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.clear(kijunInput('水'));
    await user.type(kijunInput('水'), '0');
    expect(screen.getByText(tanniryoMessages.zeroKijunNotice)).toBeInTheDocument();

    await user.clear(kijunInput('水'));
    await user.type(kijunInput('水'), '2');
    expect(screen.queryByText(tanniryoMessages.zeroKijunNotice)).not.toBeInTheDocument();
  });

  test('基準 0 の注意は誤りがあっても常に表示する', () => {
    renderForm({
      initial: { ...INITIAL, kijun1: '0' },
      errors: { shipDateFrom: tanniryoMessages.shipDateFormat },
    });

    expect(screen.getByText(tanniryoMessages.zeroKijunNotice)).toBeInTheDocument();
  });
});

describe('ConditionForm 項目別の誤り', () => {
  test('誤りを項目の位置に表示し、入力欄と関連付ける', () => {
    renderForm({
      errors: {
        shipDateFrom: tanniryoMessages.shipDateRange,
        shipNoTo: tanniryoMessages.shipNoFormat,
        kijun5: tanniryoMessages.kijunInvalid(5),
        gosaDigits: tanniryoMessages.gosaDigitsInvalid,
      },
    });

    const cases: readonly [HTMLElement, string][] = [
      [screen.getByLabelText('出荷日(開始)'), tanniryoMessages.shipDateRange],
      [screen.getByLabelText('出荷No(終了)'), tanniryoMessages.shipNoFormat],
      [kijunInput('粗骨材'), tanniryoMessages.kijunInvalid(5)],
      [screen.getByLabelText('差の桁'), tanniryoMessages.gosaDigitsInvalid],
    ];
    for (const [input, message] of cases) {
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
    }
  });

  test('誤りのない項目には aria-invalid を付けない', () => {
    renderForm({ errors: { shipDateFrom: tanniryoMessages.shipDateRange } });

    expect(screen.getByLabelText('出荷日(終了)')).not.toHaveAttribute('aria-invalid');
    expect(kijunInput('セメント')).not.toHaveAttribute('aria-invalid');
  });
});

describe('ConditionForm 保存の通知', () => {
  test('saved が true のとき role=status で通知する', () => {
    renderForm({ saved: true });

    expect(screen.getByRole('status')).toHaveTextContent(tanniryoMessages.saved);
  });

  test('saved が false のとき通知を出さない', () => {
    renderForm({ saved: false });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('ConditionForm ボタン', () => {
  test('2 つのボタンは type="button" で、送信(submit)にならない', () => {
    renderForm();

    expect(screen.getByRole('button', { name: '保存' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: '結果を表示' })).toHaveAttribute('type', 'button');
  });

  test('「保存」は現在の入力値を onSave に渡し、onShow は呼ばない', async () => {
    const user = userEvent.setup();
    const { onSave, onShow } = renderForm();

    await user.clear(kijunInput('セメント'));
    await user.type(kijunInput('セメント'), '2.5');
    await user.selectOptions(screen.getByLabelText('差の桁'), '2');
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({ ...INITIAL, kijun1: '2.5', gosaDigits: '2' });
    expect(onShow).not.toHaveBeenCalled();
  });

  test('「結果を表示」は変更した出荷日・出荷No を onShow に渡し、onSave は呼ばない', async () => {
    const user = userEvent.setup();
    const { onSave, onShow } = renderForm();

    await user.clear(screen.getByLabelText('出荷No(開始)'));
    await user.type(screen.getByLabelText('出荷No(開始)'), '003');
    await user.clear(screen.getByLabelText('出荷日(開始)'));
    await user.type(screen.getByLabelText('出荷日(開始)'), '2026-11-30');
    await user.click(screen.getByRole('button', { name: '結果を表示' }));

    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onShow).toHaveBeenCalledWith({
      ...INITIAL,
      shipNoFrom: '003',
      shipDateFrom: '2026-11-30',
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  test('基準を印字するをオフにすると showKijun が false で渡る(値が欠けない)', async () => {
    const user = userEvent.setup();
    const { onShow, onSave } = renderForm();

    await user.click(screen.getByLabelText('基準を印字する'));
    await user.click(screen.getByRole('button', { name: '結果を表示' }));
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ showKijun: false }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ showKijun: false }));
  });

  test('オフの初期値をオンにして渡せる', async () => {
    const user = userEvent.setup();
    const { onShow } = renderForm({ initial: { ...INITIAL, showKijun: false } });

    await user.click(screen.getByLabelText('基準を印字する'));
    await user.click(screen.getByRole('button', { name: '結果を表示' }));

    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ showKijun: true }));
  });
});
