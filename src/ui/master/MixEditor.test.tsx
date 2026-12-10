import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { BinRow } from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import type { MixHeaderRow, MixRegisterOutcome } from '@/domain/master/mix-header';
import type { MixRowStored } from '@/domain/master/mix-rows';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { Result } from '@/domain/result';
import { MixEditor, type MixEditorProps } from './MixEditor';

const dec = (text: string): DecimalText => text as DecimalText;

const bin = (binNo: number, materialKind: BinRow['materialKind'], name: string, isActive = true) =>
  ({
    binNo,
    materialKind,
    materialName: name,
    weighDecimals: 1,
    isActive,
    binSymbol: `S${binNo}`,
  }) satisfies BinRow;

const BINS: readonly BinRow[] = [
  bin(1, 1, 'N セメント'),
  bin(4, 4, '砂A'),
  bin(5, 4, '砂B'),
  bin(6, 4, '砂C'),
  bin(8, 5, '砕石A'),
  bin(9, 5, '砕石B'),
  bin(10, 6, '減水剤', false),
];

const header = (mixNo: string, overrides: Partial<MixHeaderRow> = {}): MixHeaderRow => ({
  mixNo,
  nominalName: `${mixNo}の配合`,
  nominalStrength: 24,
  slumpCm: 18,
  maxAggregateMm: 20,
  cementType: '普通',
  volumeFactor: dec('1.015'),
  fineAggregateRatio: dec('45.5'),
  remarks: '備考です',
  ...overrides,
});

const MIX_A = header('A01');
const MIX_B = header('B02', { nominalName: 'B の配合' });
const STORED: readonly MixRowStored[] = [
  { binNo: 1, inputAmount: dec('300'), ratio: null, unitAmount: dec('300') },
  { binNo: 4, inputAmount: dec('1000'), ratio: dec('60'), unitAmount: dec('600') },
  { binNo: 5, inputAmount: null, ratio: dec('40'), unitAmount: dec('400') },
  { binNo: 10, inputAmount: dec('5'), ratio: null, unitAmount: dec('5') },
];

const saved = (row: MixHeaderRow): Result<MixRegisterOutcome> => ({
  ok: true,
  value: { status: 'saved', header: row },
});

function setup(overrides: Partial<MixEditorProps> = {}) {
  const register = vi.fn<MixEditorProps['register']>(async () => saved(MIX_A));
  const remove = vi.fn<MixEditorProps['remove']>(async (): Promise<Result<null>> => ({
    ok: true,
    value: null,
  }));
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <MixEditor
      rows={[MIX_A, MIX_B]}
      details={{ A01: STORED }}
      bins={BINS}
      register={register}
      remove={remove}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { user, register, remove, onClose };
}

type User = ReturnType<typeof userEvent.setup>;
const button = (name: string) => screen.getByRole('button', { name });
const text = (name: string) => screen.getByRole('textbox', { name });
const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const answer = async (user: User, name: 'はい' | 'いいえ') =>
  user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));

async function fillHeader(user: User, mixNo = 'N01') {
  await user.type(text('配合番号'), mixNo);
  await user.type(text('呼び方'), '新配合');
}

const registerAndConfirm = async (user: User) => {
  await user.click(button('登録'));
  await answer(user, 'はい');
};

/** 砂 A/B/C に比率 50/30/20、砂A に単位量 1000 を入れる(反映で 3 行が変わる)。 */
async function fillSand(user: User) {
  await user.type(text('ビン4 砂Aの単位量'), '1000');
  await user.type(text('ビン4 砂Aの比率(%)'), '50');
  await user.type(text('ビン5 砂Bの比率(%)'), '30');
  await user.type(text('ビン6 砂Cの比率(%)'), '20');
}

describe('MixEditor', () => {
  test('新規・登録・削除・閉じるの操作があり、閉じるで onClose が呼ばれる(11.1)', async () => {
    const { user, onClose } = setup();

    expect(button('新規')).toBeEnabled();
    expect(button('登録')).toBeEnabled();
    expect(button('削除')).toBeDisabled();
    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  test('新規では容積割増の初期値が 1.015 で、配合番号は入力できる(6.4)', () => {
    setup();

    expect(text('容積割増')).toHaveValue('1.015');
    expect(text('配合番号')).not.toHaveAttribute('readonly');
  });

  test('使用中のビンだけがビンごとの表に出る', () => {
    setup();

    expect(screen.getByRole('row', { name: /砕石B/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /減水剤/ })).not.toBeInTheDocument();
  });

  test('一覧の行の選択でヘッダとビン表に反映される(11.2)', async () => {
    const { user } = setup();

    await user.click(rowOf('A01'));

    expect(text('配合番号')).toHaveValue('A01');
    expect(text('呼び方')).toHaveValue('A01の配合');
    expect(text('備考')).toHaveValue('備考です');
    expect(text('ビン4 砂Aの単位量')).toHaveValue('1000.0');
    expect(text('ビン4 砂Aの比率(%)')).toHaveValue('60');
    expect(text('ビン4 砂Aの配合表単位量')).toHaveValue('600.0');
    expect(text('ビン5 砂Bの単位量')).toHaveValue('');
  });

  test('更新状態では配合番号が固定され、FormData に mixNo と mode が入る(6.7)', async () => {
    const { user, register } = setup();

    await user.click(rowOf('A01'));
    await user.type(text('配合番号'), '9');
    expect(text('配合番号')).toHaveValue('A01');
    await registerAndConfirm(user);

    const fd = register.mock.calls[0]?.[0] as FormData;
    expect(fd.get('mixNo')).toBe('A01');
    expect(fd.get('mode')).toBe('update');
  });

  test('事前検証でヘッダの誤りが項目別に出て、サーバーは呼ばれない(6.6)', async () => {
    const { user, register } = setup();

    await registerAndConfirm(user);

    expect(register).not.toHaveBeenCalled();
    expect(text('配合番号')).toHaveAttribute('aria-invalid', 'true');
    expect(text('呼び方')).toHaveAttribute('aria-invalid', 'true');
  });

  test('事前検証で行の誤りが項目別に出て、サーバーは呼ばれない(7.1)', async () => {
    const { user, register } = setup();

    await fillHeader(user);
    await user.type(text('ビン4 砂Aの単位量'), 'abc');
    await registerAndConfirm(user);

    expect(register).not.toHaveBeenCalled();
    expect(text('ビン4 砂Aの単位量')).toHaveAttribute('aria-invalid', 'true');
  });

  test('事前検証で比率合計の誤りが区分別に出て、サーバーは呼ばれない(8.1)', async () => {
    const { user, register } = setup();

    await fillHeader(user);
    await user.type(text('ビン4 砂Aの単位量'), '1000');
    await user.type(text('ビン4 砂Aの比率(%)'), '50');
    await user.type(text('ビン5 砂Bの比率(%)'), '30');
    await registerAndConfirm(user);

    expect(register).not.toHaveBeenCalled();
    expect(screen.getAllByRole('alert').map((node) => node.textContent)).toContain(
      masterMessages.ratioTotalInvalid(4, '80'),
    );
  });

  test('register の FormData にモード・ヘッダ・rows の JSON が入る(9.4)', async () => {
    const { user, register } = setup();

    await fillHeader(user);
    await user.type(text('ビン1 N セメントの単位量'), '300');
    await registerAndConfirm(user);

    const fd = register.mock.calls[0]?.[0] as FormData;
    expect(fd.get('mode')).toBe('new');
    expect(fd.get('mixNo')).toBe('N01');
    expect(fd.get('nominalName')).toBe('新配合');
    expect(fd.get('volumeFactor')).toBe('1.015');
    const rows = JSON.parse(fd.get('rows') as string) as { binNo: number; inputAmount: string }[];
    expect(rows.map((row) => row.binNo)).toEqual([1, 4, 5, 6, 8, 9]);
    expect(rows[0]).toEqual({ binNo: 1, inputAmount: '300', ratio: '', unitAmount: '' });
  });

  test('反映で変わる行が 3 行までなら列挙し、既定は「いいえ」。同意で配合表単位量が更新される(8.9)', async () => {
    const { user } = setup();
    await fillSand(user);

    await user.click(button('反映'));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent(
      masterMessages.reflectConfirm(['ビン4 砂A', 'ビン5 砂B', 'ビン6 砂C']),
    );
    expect(dialog).not.toHaveTextContent('など');
    expect(within(dialog).getByRole('button', { name: 'いいえ' })).toHaveFocus();
    await answer(user, 'はい');

    expect(text('ビン4 砂Aの配合表単位量')).toHaveValue('500.0');
    expect(text('ビン5 砂Bの配合表単位量')).toHaveValue('300.0');
    expect(text('ビン6 砂Cの配合表単位量')).toHaveValue('200.0');
  });

  test('反映で変わる行が 4 行以上なら 3 行だけ示して「など」を付ける(8.9)', async () => {
    const { user } = setup();
    await fillSand(user);
    await user.type(text('ビン8 砕石Aの単位量'), '800');
    await user.type(text('ビン8 砕石Aの比率(%)'), '60');
    await user.type(text('ビン9 砕石Bの比率(%)'), '40');

    await user.click(button('反映'));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('など');
    expect(dialog).toHaveTextContent('ビン6 砂C');
    expect(dialog).not.toHaveTextContent('ビン8');
  });

  test('反映に同意しない場合は配合表単位量を変更しない(8.10)', async () => {
    const { user } = setup();
    await fillSand(user);

    await user.click(button('反映'));
    await answer(user, 'いいえ');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(text('ビン4 砂Aの配合表単位量')).toHaveValue('');
  });

  test('反映の確認は Esc で「いいえ」と同じになり、閉じる', async () => {
    const { user } = setup();
    await fillSand(user);

    await user.click(button('反映'));
    // jsdom は Esc から cancel を発火しないため、ブラウザが出す cancel イベントを直接送る。
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(text('ビン4 砂Aの配合表単位量')).toHaveValue('');
    expect(button('反映')).toBeEnabled();
  });

  test('変わる行がなければ確認なしで配合表単位量に反映する', async () => {
    const { user } = setup();

    await user.type(text('ビン1 N セメントの単位量'), '300');
    await user.click(button('反映'));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(text('ビン1 N セメントの配合表単位量')).toHaveValue('300.0');
  });

  test('反映で比率合計が 100 でなければ区分別のエラーを出し、確認しない(8.5)', async () => {
    const { user } = setup();
    await user.type(text('ビン4 砂Aの単位量'), '1000');
    await user.type(text('ビン4 砂Aの比率(%)'), '50');

    await user.click(button('反映'));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('alert')
        .some((node) => node.textContent === masterMessages.ratioTotalInvalid(4, '50')),
    ).toBe(true);
    expect(text('ビン4 砂Aの配合表単位量')).toHaveValue('');
  });

  test('行に結びつかないサーバーの項目エラーは一般エラーとして表示される(4.3)', async () => {
    const { user } = setup({
      register: vi.fn(async (): Promise<Result<MixRegisterOutcome>> => ({
        ok: false,
        error: {
          kind: 'validation',
          fieldErrors: {
            '10.unitAmount': '減水剤の配合表単位量は空欄にできません。',
            reflect: masterMessages.reflectRequired,
          },
        },
      })),
    });

    await fillHeader(user);
    await registerAndConfirm(user);

    const messages = screen.getAllByRole('alert').map((node) => node.textContent);
    expect(messages).toContain('減水剤の配合表単位量は空欄にできません。');
    expect(messages).toContain(masterMessages.reflectRequired);
  });

  test('サーバーの conflict のメッセージが表示される', async () => {
    const { user } = setup({
      register: vi.fn(async (): Promise<Result<MixRegisterOutcome>> => ({
        ok: false,
        error: { kind: 'conflict', message: 'この配合番号は既に登録されています。' },
      })),
    });

    await fillHeader(user);
    await registerAndConfirm(user);

    expect(await screen.findByText('この配合番号は既に登録されています。')).toBeInTheDocument();
  });

  test('削除の確認に配合表単位量の件数が入り、既定は「いいえ」。「はい」で mixNo 付きの remove が呼ばれる(10.1)', async () => {
    const { user, remove } = setup();

    await user.click(rowOf('A01'));
    await user.click(button('削除'));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent(masterMessages.mixDeleteConfirm(4));
    expect(within(dialog).getByRole('button', { name: 'いいえ' })).toHaveFocus();
    await answer(user, 'はい');

    const fd = remove.mock.calls[0]?.[0] as FormData;
    expect(fd.get('mixNo')).toBe('A01');
  });

  test('削除の確認で「いいえ」なら remove は呼ばれない', async () => {
    const { user, remove } = setup();

    await user.click(rowOf('B02'));
    await user.click(button('削除'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(masterMessages.mixDeleteConfirm(0));
    await answer(user, 'いいえ');

    expect(remove).not.toHaveBeenCalled();
  });
});
