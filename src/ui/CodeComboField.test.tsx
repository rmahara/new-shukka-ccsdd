import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CodeOption } from '@/domain/code-match';
import { CodeComboField, validateCodeField } from './CodeComboField';

const options: readonly CodeOption[] = [
  { code: '007', label: '契約A' },
  { code: 'ab-1', label: '契約B' },
  { code: 'AB-2', label: '契約<C>' },
];

function Harness({
  initial = '',
  onChange = () => {},
  error,
}: {
  readonly initial?: string;
  readonly onChange?: (code: string) => void;
  readonly error?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form onSubmit={(event) => event.preventDefault()} data-testid="form">
      <CodeComboField
        label="契約コード"
        options={options}
        value={value}
        error={error}
        onChange={(code) => {
          setValue(code);
          onChange(code);
        }}
      />
      <button type="button" onClick={() => setValue('ab-1')}>
        外から変更
      </button>
    </form>
  );
}

const codeInput = () => screen.getByLabelText('契約コード');
const combo = () => screen.getByLabelText('契約コードの一覧');

describe('CodeComboField', () => {
  it('Enter で確定するとマスタの表記に直り onChange が呼ばれコンボが連動する (7.8)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.type(codeInput(), ' AB-1 {Enter}');

    expect(codeInput()).toHaveValue('ab-1');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('ab-1');
    expect(combo()).toHaveValue('ab-1');
    expect(codeInput()).not.toHaveAttribute('aria-invalid');
  });

  it('フォーカス離脱でも同じく確定する (7.8)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.type(codeInput(), '007');
    await user.tab();

    expect(onChange).toHaveBeenCalledWith('007');
    expect(combo()).toHaveValue('007');
  });

  it('照合規則: 完全一致を優先し、大文字小文字は無視する (7.8)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.type(codeInput(), 'AB-2{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('AB-2');
    await user.clear(codeInput());
    await user.type(codeInput(), 'ab-2{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('AB-2');
    expect(codeInput()).toHaveValue('AB-2');
  });

  it('コンボを選ぶとコード欄にそのコードが表示され onChange が呼ばれる (7.9)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.selectOptions(combo(), '契約B');

    expect(codeInput()).toHaveValue('ab-1');
    expect(onChange).toHaveBeenCalledWith('ab-1');
  });

  it('コンボには「選択してください」の空オプションがある', () => {
    render(<Harness />);

    expect(combo()).toHaveValue('');
    expect(screen.getByRole('option', { name: '選択してください' })).toBeInTheDocument();
  });

  it('未登録の入力は欄に残り、エラーが関連付き、コンボは未選択になる (7.11)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="007" onChange={onChange} />);
    expect(combo()).toHaveValue('007');

    await user.clear(codeInput());
    await user.type(codeInput(), 'zzz{Enter}');

    expect(codeInput()).toHaveValue('zzz');
    expect(codeInput()).toHaveAttribute('aria-invalid', 'true');
    expect(codeInput()).toHaveAccessibleDescription('未登録の契約コードです(zzz)。');
    expect(screen.getByRole('alert')).toHaveTextContent('未登録の契約コードです(zzz)。');
    expect(combo()).toHaveValue('');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('未登録のとき、確定済みの値が残っていなければ onChange を呼ばない', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.type(codeInput(), 'zzz');
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(codeInput()).toHaveValue('zzz');
    expect(codeInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('入力し直すとエラー表示が消える', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(codeInput(), 'zzz{Enter}');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.type(codeInput(), 'x');

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('空のまま Enter で確定すると空のエラーを示す (7.10)、離脱だけでは示さない', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(codeInput());
    await user.tab();
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(codeInput());
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent(
      '契約コードを入力するか、一覧から選んでください。',
    );
  });

  it('validateCodeField は空・未登録をラベル付きのキーで返し、登録済みは ok (7.10, 7.11)', () => {
    const empty = validateCodeField('  ', options, '契約コード');
    expect(empty).toEqual({
      ok: false,
      error: {
        kind: 'validation',
        fieldErrors: { 契約コード: '契約コードを入力するか、一覧から選んでください。' },
      },
    });
    const unknown = validateCodeField('zzz', options, '契約コード');
    expect(unknown.ok).toBe(false);
    const found = validateCodeField('AB-1', options, '契約コード');
    expect(found).toEqual({ ok: true, value: options[1] });
  });

  it('error プロップの表示も aria で関連付く', () => {
    render(<Harness error="登録できません。" />);

    expect(codeInput()).toHaveAttribute('aria-invalid', 'true');
    expect(codeInput()).toHaveAccessibleDescription('登録できません。');
  });

  it('value が外から変わるとコード欄とコンボが同期し、エラーは消える (f)', async () => {
    const user = userEvent.setup();
    render(<Harness initial="007" />);
    await user.clear(codeInput());
    await user.type(codeInput(), 'zzz{Enter}');
    expect(screen.getByRole('alert')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '外から変更' }));

    expect(codeInput()).toHaveValue('ab-1');
    expect(combo()).toHaveValue('ab-1');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('IME 変換中の Enter では確定しない (g)', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.change(codeInput(), { target: { value: '007' } });
    fireEvent.keyDown(codeInput(), { key: 'Enter', isComposing: true });

    expect(onChange).not.toHaveBeenCalled();
    expect(codeInput()).toHaveValue('007');
  });

  it('Enter ではフォームが submit されない (g)', () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <CodeComboField label="契約コード" options={options} value="" onChange={() => {}} />
        <button type="submit">登録</button>
      </form>,
    );

    fireEvent.change(codeInput(), { target: { value: '007' } });
    const notPrevented = fireEvent.keyDown(codeInput(), { key: 'Enter' });

    expect(notPrevented).toBe(false);
  });

  it('表示ラベルとエラーは文字列として出力される (i)', async () => {
    const user = userEvent.setup();
    render(<Harness error="<b>失敗</b>" />);

    expect(screen.getByRole('option', { name: '契約<C>' })).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).toBe('<b>失敗</b>');
    expect(screen.getByRole('alert').querySelector('b')).toBeNull();
    await user.selectOptions(combo(), 'AB-2');
    expect(codeInput()).toHaveValue('AB-2');
  });
});
