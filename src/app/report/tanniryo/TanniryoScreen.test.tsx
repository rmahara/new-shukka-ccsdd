import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Result } from '@/domain/result';
import type { RawCondition } from '@/domain/tanniryo/condition';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { ACTION_FAILURE_MESSAGE } from '@/ui/useEditorState';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const saveJudgeSettings = vi.fn<(fd: FormData) => Promise<Result<{ saved: true }>>>();
vi.mock('./actions', () => ({
  saveJudgeSettings: (fd: FormData) => saveJudgeSettings(fd),
}));

import { TanniryoScreen } from './TanniryoScreen';

const initial: RawCondition = {
  shipDateFrom: '2026-12-01',
  shipDateTo: '2026-12-31',
  shipNoFrom: '002',
  shipNoTo: '',
  kijun1: '1',
  kijun2: '2',
  kijun3: '3',
  kijun4: '4',
  kijun5: '5',
  kijun6: '6',
  gosaDigits: '1',
  showKijun: true,
};

function renderScreen(overrides: Partial<Parameters<typeof TanniryoScreen>[0]> = {}) {
  return render(
    <TanniryoScreen initial={initial} initialErrors={{}} searchKey="k1" {...overrides}>
      <p>結果の本体</p>
    </TanniryoScreen>,
  );
}

describe('TanniryoScreen', () => {
  beforeEach(() => {
    push.mockClear();
    saveJudgeSettings.mockReset();
  });

  it('入力欄と children(結果)を並べて描画する', () => {
    renderScreen();
    expect(screen.getByLabelText('出荷日(開始)')).toHaveValue('2026-12-01');
    expect(screen.getByText('結果の本体')).toBeInTheDocument();
  });

  it('サーバーが検証した誤りを項目の位置に出す', () => {
    renderScreen({ initialErrors: { shipNoFrom: tanniryoMessages.shipNoFormat } });
    expect(screen.getByText(tanniryoMessages.shipNoFormat)).toBeInTheDocument();
  });

  it('「保存」は基準 6 区分と差の桁だけを送り、成功なら通知を出す', async () => {
    saveJudgeSettings.mockResolvedValue({ ok: true, value: { saved: true } });
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText(tanniryoMessages.saved)).toBeInTheDocument();
    const fd = saveJudgeSettings.mock.calls[0]![0];
    expect(Array.from(fd.keys()).sort()).toEqual([
      'gosaDigits',
      'kijun1',
      'kijun2',
      'kijun3',
      'kijun4',
      'kijun5',
      'kijun6',
    ]);
    expect(fd.get('kijun3')).toBe('3');
    expect(fd.get('gosaDigits')).toBe('1');
    expect(push).not.toHaveBeenCalled();
  });

  it('保存しても入力値は残り、遷移しない', async () => {
    saveJudgeSettings.mockResolvedValue({ ok: true, value: { saved: true } });
    renderScreen();
    await userEvent.clear(screen.getByLabelText('出荷日(開始)'));
    await userEvent.type(screen.getByLabelText('出荷日(開始)'), '2026-12-05');

    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    await screen.findByText(tanniryoMessages.saved);
    expect(screen.getByLabelText('出荷日(開始)')).toHaveValue('2026-12-05');
    expect(push).not.toHaveBeenCalled();
  });

  it('保存の誤り(項目別)を入力欄に出し、通知は出さない', async () => {
    saveJudgeSettings.mockResolvedValue({
      ok: false,
      error: { kind: 'validation', fieldErrors: { kijun2: tanniryoMessages.kijunInvalid(2) } },
    });
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText(tanniryoMessages.kijunInvalid(2))).toBeInTheDocument();
    expect(screen.queryByText(tanniryoMessages.saved)).not.toBeInTheDocument();
  });

  it('再度保存すると、前回の誤りや通知は新しい結果に置き換わる', async () => {
    saveJudgeSettings.mockResolvedValueOnce({
      ok: false,
      error: { kind: 'validation', fieldErrors: { kijun2: tanniryoMessages.kijunInvalid(2) } },
    });
    saveJudgeSettings.mockResolvedValueOnce({ ok: true, value: { saved: true } });
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(tanniryoMessages.kijunInvalid(2));
    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByText(tanniryoMessages.saved)).toBeInTheDocument();
    expect(screen.queryByText(tanniryoMessages.kijunInvalid(2))).not.toBeInTheDocument();
  });

  it('想定外の失敗は固定文言で知らせる', async () => {
    saveJudgeSettings.mockResolvedValue({
      ok: false,
      error: { kind: 'busy', message: '他の処理が実行中です。' },
    });
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('他の処理が実行中です。');
  });

  it('保存の操作が例外を投げたら、内部情報を出さず固定文言にする', async () => {
    saveJudgeSettings.mockRejectedValue(new Error('secret detail'));
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(ACTION_FAILURE_MESSAGE);
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
  });

  it('保存中は二重に送信しない', async () => {
    let resolve: (r: Result<{ saved: true }>) => void = () => {};
    saveJudgeSettings.mockReturnValue(new Promise((r) => (resolve = r)));
    renderScreen();

    const button = screen.getByRole('button', { name: '保存' });
    await userEvent.click(button);
    await userEvent.click(button);
    expect(saveJudgeSettings).toHaveBeenCalledTimes(1);

    resolve({ ok: true, value: { saved: true } });
    await screen.findByText(tanniryoMessages.saved);
    await userEvent.click(button);
    await waitFor(() => expect(saveJudgeSettings).toHaveBeenCalledTimes(2));
  });

  it('「結果を表示」は保存せず、検索条件つきで遷移する(showKijun=1)', async () => {
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '結果を表示' }));

    expect(saveJudgeSettings).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    const url = new URL(push.mock.calls[0]![0] as string, 'http://x');
    expect(url.pathname).toBe('/report/tanniryo');
    expect(url.searchParams.get('shipDateFrom')).toBe('2026-12-01');
    expect(url.searchParams.get('shipNoFrom')).toBe('002');
    expect(url.searchParams.get('kijun5')).toBe('5');
    expect(url.searchParams.get('showKijun')).toBe('1');
  });

  it('「基準を印字する」をオフにすると showKijun=0 になる', async () => {
    renderScreen();
    await userEvent.click(screen.getByRole('checkbox', { name: '基準を印字する' }));

    await userEvent.click(screen.getByRole('button', { name: '結果を表示' }));

    const url = new URL(push.mock.calls[0]![0] as string, 'http://x');
    expect(url.searchParams.get('showKijun')).toBe('0');
  });

  it('誤った入力でも検証せずに遷移する(誤りはサーバー側で出す)', async () => {
    renderScreen();
    await userEvent.clear(screen.getByLabelText('出荷No(開始)'));
    await userEvent.type(screen.getByLabelText('出荷No(開始)'), 'bad');
    await userEvent.clear(screen.getByLabelText('セメント(基準)'));

    await userEvent.click(screen.getByRole('button', { name: '結果を表示' }));

    const url = new URL(push.mock.calls[0]![0] as string, 'http://x');
    expect(url.searchParams.get('shipNoFrom')).toBe('bad');
    expect(url.searchParams.get('kijun1')).toBe('');
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    renderScreen();

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
    expect(saveJudgeSettings).not.toHaveBeenCalled();
  });

  it('searchKey が変わると入力欄を作り直し、新しい初期値と誤りを表示する', () => {
    const { rerender } = renderScreen();
    rerender(
      <TanniryoScreen
        initial={{ ...initial, shipDateFrom: '2026-11-01' }}
        initialErrors={{}}
        searchKey="k2"
      >
        <p>結果の本体</p>
      </TanniryoScreen>,
    );
    expect(screen.getByLabelText('出荷日(開始)')).toHaveValue('2026-11-01');
  });
});
