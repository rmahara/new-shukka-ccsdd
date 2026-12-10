import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { FieldErrors } from '@/domain/result';
import { FieldError, fieldErrorProps } from './FieldError';

afterEach(cleanup);

const errors: FieldErrors = {
  name: '品名は必須です。',
  weight: '重量は半角数字で入力してください。',
};

function NameField({ fieldErrors }: { readonly fieldErrors: FieldErrors }) {
  return (
    <div>
      <label htmlFor="name">品名</label>
      <input id="name" name="name" {...fieldErrorProps('name', fieldErrors)} />
      <FieldError name="name" errors={fieldErrors} />
    </div>
  );
}

describe('FieldError', () => {
  it('項目別エラーが対応する入力と aria-describedby で結ばれ、読める', () => {
    render(<NameField fieldErrors={errors} />);

    const input = screen.getByLabelText('品名');
    const message = screen.getByText('品名は必須です。');
    expect(input).toHaveAttribute('aria-describedby', message.id);
    expect(input).toHaveAccessibleDescription('品名は必須です。');
  });

  it('エラーがない項目では何も描画しない', () => {
    const { container } = render(<FieldError name="remark" errors={errors} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('別の項目のエラーは表示しない', () => {
    render(<FieldError name="name" errors={errors} />);

    expect(screen.getByText('品名は必須です。')).toBeInTheDocument();
    expect(screen.queryByText('重量は半角数字で入力してください。')).not.toBeInTheDocument();
  });

  it('role="alert" と項目名に基づく id を持つ', () => {
    render(<FieldError name="weight" errors={errors} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('重量は半角数字で入力してください。');
    expect(alert).toHaveAttribute('id', 'weight-error');
  });

  it('メッセージの HTML をエスケープしてテキストとして表示する', () => {
    const malicious: FieldErrors = { name: '<script>alert(1)</script>' };
    const { container } = render(<FieldError name="name" errors={malicious} />);

    expect(screen.getByRole('alert')).toHaveTextContent('<script>alert(1)</script>');
    expect(container.querySelector('script')).toBeNull();
  });
});

describe('fieldErrorProps', () => {
  it('エラーがある項目では aria-invalid と aria-describedby を返す', () => {
    expect(fieldErrorProps('name', errors)).toEqual({
      'aria-invalid': true,
      'aria-describedby': 'name-error',
    });
  });

  it('エラーがない項目では属性を返さない', () => {
    expect(fieldErrorProps('remark', errors)).toEqual({});
  });

  it('空のメッセージはエラーとみなさない', () => {
    expect(fieldErrorProps('name', { name: '' })).toEqual({});
  });
});
