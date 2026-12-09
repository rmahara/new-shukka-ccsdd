import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

describe('コンポーネントテスト環境', () => {
  it('DOM を描画して検査できる', () => {
    render(<p>テスト</p>);
    expect(screen.getByText('テスト')).toBeInTheDocument();
  });
});
