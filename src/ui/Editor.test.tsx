import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@/domain/result';
import { Editor, type EditorFieldsContext, type EditorProps } from './Editor';
import { FieldError, fieldErrorProps } from './FieldError';

interface Row {
  readonly code: string;
  readonly name: string;
}

const BLANK: Row = { code: '', name: '' };
const TOKYO: Row = { code: 'A1', name: '東京' };
const OSAKA: Row = { code: 'B2', name: '大阪' };
const OK: Result<unknown> = { ok: true, value: null };
const KEY_FIELDS = ['code'] as const;

/** 未確定の入力(draft)を内部に持つダミーのフィールド。再マウントで消えることの確認に使う。 */
function DraftInput({ label, onCommit }: { label: string; onCommit: () => void }) {
  const [draft, setDraft] = useState('');
  return (
    <input
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={onCommit}
    />
  );
}

function renderFields({ values, fieldErrors, isKeyLocked, changeValue }: EditorFieldsContext<Row>) {
  return (
    <div>
      <label>
        コード
        <input
          value={values.code}
          readOnly={isKeyLocked}
          onChange={(event) => changeValue('code', event.target.value)}
          {...fieldErrorProps('code', fieldErrors)}
        />
      </label>
      <FieldError name="code" errors={fieldErrors} />
      <label>
        名称
        <input
          value={values.name}
          onChange={(event) => changeValue('name', event.target.value)}
          {...fieldErrorProps('name', fieldErrors)}
        />
      </label>
      <FieldError name="name" errors={fieldErrors} />
      <DraftInput label="未確定" onCommit={() => undefined} />
    </div>
  );
}

function setup(overrides: Partial<EditorProps<string, Row>> = {}) {
  const onRegister = vi.fn<EditorProps<string, Row>['onRegister']>(async () => OK);
  const onDelete = vi.fn<EditorProps<string, Row>['onDelete']>(async () => OK);
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <Editor<string, Row>
      rows={[TOKYO, OSAKA]}
      keyOf={(row) => row.code}
      initialValues={() => BLANK}
      onRegister={onRegister}
      onDelete={onDelete}
      onClose={onClose}
      keyFields={KEY_FIELDS}
      columns={[
        { label: 'コード', render: (row) => row.code },
        { label: '名称', render: (row) => row.name },
      ]}
      renderFields={renderFields}
      {...overrides}
    />,
  );
  return { user, onRegister, onDelete, onClose };
}

const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole('textbox', { name });
const rowOf = (text: string) => screen.getByRole('row', { name: new RegExp(text) });

describe('Editor のフォーカス', () => {
  test('登録の確認に「はい」と答えて保存が終わると、「登録」ボタンにフォーカスが戻る', async () => {
    const { user, onRegister } = setup();
    await user.click(rowOf('東京'));
    await user.click(button('登録'));

    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'はい' }));

    await waitFor(() => expect(onRegister).toHaveBeenCalled());
    await waitFor(() => expect(button('登録')).toHaveFocus());
  });

  test('削除の確認に「いいえ」と答えると、「削除」ボタンにフォーカスが戻る', async () => {
    const { user } = setup();
    await user.click(rowOf('東京'));
    await user.click(button('削除'));

    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'いいえ' }),
    );

    await waitFor(() => expect(button('削除')).toHaveFocus());
  });

  test('削除に成功すると「削除」は使えなくなるので、「新規」ボタンにフォーカスが移る', async () => {
    const { user, onDelete } = setup();
    await user.click(rowOf('東京'));
    await user.click(button('削除'));

    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'はい' }));

    await waitFor(() => expect(onDelete).toHaveBeenCalled());
    await waitFor(() => expect(button('新規')).toHaveFocus());
  });
});

describe('Editor', () => {
  test('行の選択で入力欄に反映され、更新の状態でキー項目は読み取り専用になる(7.2, 7.4)', async () => {
    const { user } = setup();

    await user.click(rowOf('東京'));

    expect(field('コード')).toHaveValue('A1');
    expect(field('コード')).toHaveAttribute('readonly');
    expect(field('名称')).toHaveValue('東京');
    expect(rowOf('東京')).toHaveAttribute('aria-current', 'true');
  });

  test('「新規」で入力欄が初期状態になる(7.3)', async () => {
    const { user } = setup();
    await user.click(rowOf('東京'));

    await user.click(button('新規'));

    expect(field('コード')).toHaveValue('');
    expect(field('コード')).not.toHaveAttribute('readonly');
    expect(rowOf('東京')).not.toHaveAttribute('aria-current');
  });

  test('削除は確認ダイアログが開いて既定のフォーカスが「いいえ」。「いいえ」では実行されない(7.5)', async () => {
    const { user, onDelete } = setup();
    await user.click(rowOf('東京'));

    await user.click(button('削除'));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('削除しますか?')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'いいえ' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'いいえ' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('削除の確認で「はい」を選ぶと onDelete(key) が呼ばれ、成功が表示される', async () => {
    const { user, onDelete } = setup();
    await user.click(rowOf('東京'));
    await user.click(button('削除'));

    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'はい' }));

    expect(onDelete).toHaveBeenCalledExactlyOnceWith('A1');
    expect(await screen.findByRole('status')).toHaveTextContent('削除しました。');
    expect(field('コード')).toHaveValue('');
  });

  test('登録は確認ダイアログの既定が「はい」で、「はい」で onRegister(values, mode) が呼ばれる(7.5)', async () => {
    const { user, onRegister } = setup();
    await user.type(field('コード'), 'C3');
    await user.type(field('名称'), '名古屋');

    await user.click(button('登録'));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('登録しますか?')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'はい' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'はい' }));
    expect(onRegister).toHaveBeenCalledExactlyOnceWith({ code: 'C3', name: '名古屋' }, 'new');
    expect(await screen.findByRole('status')).toHaveTextContent('登録しました。');
  });

  test('確認文言と成功メッセージを差し替えられる', async () => {
    const { user } = setup({
      confirmMessages: { register: '保存しますか?' },
      messages: { registered: '保存しました。' },
    });

    await user.click(button('登録'));
    expect(screen.getByText('保存しますか?')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'はい' }));

    expect(await screen.findByRole('status')).toHaveTextContent('保存しました。');
  });

  test('成功メッセージを関数で指定すると、登録の結果の value から作った文言が表示される', async () => {
    const registered = vi.fn(
      (value: unknown) => `伝票 ${(value as { no: string }).no} を登録しました。`,
    );
    const { user } = setup({
      onRegister: async () => ({ ok: true, value: { no: 'S-0001' } }),
      messages: { registered },
    });

    await user.click(button('登録'));
    await user.click(screen.getByRole('button', { name: 'はい' }));

    expect(await screen.findByRole('status')).toHaveTextContent('伝票 S-0001 を登録しました。');
    expect(registered).toHaveBeenCalledWith({ no: 'S-0001' });
  });

  test('成功メッセージを関数で指定しても、削除の文言は変わらない', async () => {
    const { user } = setup({ messages: { registered: () => '登録OK' } });
    await user.click(rowOf('東京'));
    await user.click(button('削除'));

    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'はい' }));

    expect(await screen.findByRole('status')).toHaveTextContent('削除しました。');
  });

  test.each([
    ['conflict', 'すでに登録されています。'],
    ['not_found', 'ほかの利用者が削除した可能性があります。'],
  ] as const)(
    '%s の結果はエラーとして表示され、入力値が保持される(7.6, 7.7)',
    async (kind, message) => {
      const failure: Result<unknown> = { ok: false, error: { kind, message } };
      const { user } = setup({ onRegister: async () => failure });
      await user.type(field('コード'), 'A1');

      await user.click(button('登録'));
      await user.click(screen.getByRole('button', { name: 'はい' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(field('コード')).toHaveValue('A1');
    },
  );

  test('validation の結果の項目別エラーが、該当フィールドの近くに表示される', async () => {
    const failure: Result<unknown> = {
      ok: false,
      error: { kind: 'validation', fieldErrors: { name: '名称を入力してください。' } },
    };
    const { user } = setup({ onRegister: async () => failure });

    await user.click(button('登録'));
    await user.click(screen.getByRole('button', { name: 'はい' }));

    expect(await screen.findByText('名称を入力してください。')).toBeVisible();
    expect(field('名称')).toHaveAttribute('aria-invalid', 'true');
    expect(field('コード')).not.toHaveAttribute('aria-invalid');
  });

  test('新規の状態では削除ボタンが無効(7.5)', async () => {
    const { user } = setup();
    expect(button('削除')).toBeDisabled();

    await user.click(rowOf('東京'));

    expect(button('削除')).toBeEnabled();
  });

  test('実行中はボタンが無効で、二重に実行されない', async () => {
    let finish: (result: Result<unknown>) => void = () => undefined;
    const pending = new Promise<Result<unknown>>((resolve) => {
      finish = resolve;
    });
    const onRegister = vi.fn<EditorProps<string, Row>['onRegister']>(() => pending);
    const { user } = setup({ onRegister });

    await user.click(button('登録'));
    await user.click(screen.getByRole('button', { name: 'はい' }));

    expect(button('登録')).toBeDisabled();
    expect(button('新規')).toBeDisabled();
    expect(button('削除')).toBeDisabled();
    await user.click(button('登録'));
    expect(onRegister).toHaveBeenCalledTimes(1);
    finish(OK);
    expect(await screen.findByRole('status')).toBeVisible();
    expect(button('登録')).toBeEnabled();
  });

  test('「閉じる」で onClose が呼ばれる', async () => {
    const { user, onClose } = setup();

    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('「新規」を連続で押すと、フィールド内部の未確定入力もリセットされる', async () => {
    const { user } = setup();
    await user.type(field('未確定'), 'zzz');
    expect(field('未確定')).toHaveValue('zzz');

    await user.click(button('新規'));

    expect(field('未確定')).toHaveValue('');
  });

  test('行の選択でもフィールド内部の未確定入力がリセットされる', async () => {
    const { user } = setup();
    await user.type(field('未確定'), 'zzz');

    await user.click(rowOf('大阪'));

    expect(field('未確定')).toHaveValue('');
  });

  test('一覧は Enter と Space のキーボード操作で選択できる', async () => {
    const { user } = setup();

    rowOf('大阪').focus();
    await user.keyboard('{Enter}');
    expect(field('コード')).toHaveValue('B2');

    rowOf('東京').focus();
    await user.keyboard(' ');
    expect(field('コード')).toHaveValue('A1');
  });
});

describe('Editor の extraActions', () => {
  const buttonNames = () => screen.getAllByRole('button').map((b) => b.textContent);

  test('渡さないとき、操作ボタンは既存の 4 つだけで、余計な要素を足さない', () => {
    setup();

    expect(buttonNames()).toEqual(['新規', '登録', '削除', '閉じる']);
  });

  test('渡したとき、「閉じる」の隣に描かれる', () => {
    setup({ extraActions: () => <button type="button">追加</button> });

    expect(buttonNames()).toEqual(['新規', '登録', '削除', '閉じる', '追加']);
    expect(button('追加').parentElement).toBe(button('閉じる').parentElement);
  });

  test('selectedKey は未選択で null、行を選ぶと行のキーが渡る', async () => {
    const { user } = setup({
      extraActions: ({ selectedKey }) => <output aria-label="選択中">{String(selectedKey)}</output>,
    });
    expect(screen.getByLabelText('選択中')).toHaveTextContent('null');

    await user.click(rowOf('大阪'));

    expect(screen.getByLabelText('選択中')).toHaveTextContent('B2');
  });
});
