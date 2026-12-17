import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { reportMessages } from '@/domain/report/messages';
import { PdfPreview, type PdfPreviewProps } from './PdfPreview';

const BASE: PdfPreviewProps = {
  pdfSrc: '/api/report/tanniryo?from=2026-12-01',
  downloadHref: '/api/report/tanniryo?from=2026-12-01&download=1',
  fileName: '単位量計量印字記録_20261201_20261205.pdf',
  skipped: [],
  warnings: [],
  backHref: '/tanniryo',
  backLabel: reportMessages.backToCondition,
};

function renderPreview(overrides: Partial<PdfPreviewProps> = {}) {
  return render(<PdfPreview {...BASE} {...overrides} />);
}

describe('PdfPreview', () => {
  test('ダウンロードのリンクが downloadHref を指し、文言を持つ', () => {
    renderPreview();
    const link = screen.getByRole('link', { name: reportMessages.downloadLink });
    expect(link.getAttribute('href')).toBe(BASE.downloadHref);
  });

  test('iframe に title と src を付ける', () => {
    const { container } = renderPreview();
    const frame = container.querySelector('iframe');
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('title')).toBe(BASE.fileName);
    expect(frame?.getAttribute('src')).toBe(BASE.pdfSrc);
    expect(frame?.getAttribute('src')).not.toContain('#');
  });

  test('戻るリンクが backHref と backLabel を持つ', () => {
    renderPreview({ backHref: '/shukka/tickets', backLabel: reportMessages.backToTickets });
    const link = screen.getByRole('link', { name: reportMessages.backToTickets });
    expect(link.getAttribute('href')).toBe('/shukka/tickets');
  });

  test('載せなかった伝票があれば見出しと各行の label と reason を出す', () => {
    renderPreview({
      skipped: [
        { label: '2026/12/01 出荷No-枝番 001-1 伝票No 01', reason: '配合が未登録です' },
        { label: '2026/12/01 出荷No-枝番 002-1 伝票No 02', reason: '計量値がありません' },
      ],
    });
    expect(screen.getByRole('heading', { name: reportMessages.skippedHeading })).toBeDefined();
    expect(screen.getByText('2026/12/01 出荷No-枝番 001-1 伝票No 01')).toBeDefined();
    expect(screen.getByText('配合が未登録です')).toBeDefined();
    expect(screen.getByText('計量値がありません')).toBeDefined();
  });

  test('警告があれば見出しと伝票の位置と各行の文言を出す', () => {
    renderPreview({
      warnings: [
        {
          label: '2026/12/01 出荷No-枝番 001-1 伝票No 01',
          lines: ['ビン3 の値が基準を超えています', 'ビン5 が未設定です'],
        },
      ],
    });
    expect(screen.getByRole('heading', { name: reportMessages.warningHeading })).toBeDefined();
    expect(screen.getByText('2026/12/01 出荷No-枝番 001-1 伝票No 01')).toBeDefined();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items.some((t) => t?.includes('ビン3 の値が基準を超えています'))).toBe(true);
    expect(items.some((t) => t?.includes('ビン5 が未設定です'))).toBe(true);
  });

  test('載せなかった伝票も警告も無いときは両方の欄を出さない', () => {
    renderPreview();
    expect(screen.queryByRole('heading', { name: reportMessages.skippedHeading })).toBeNull();
    expect(screen.queryByRole('heading', { name: reportMessages.warningHeading })).toBeNull();
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
  });

  test('警告だけがあるとき載せなかった伝票の欄は出ない', () => {
    renderPreview({ warnings: [{ label: 'A', lines: ['x'] }] });
    expect(screen.queryByRole('heading', { name: reportMessages.skippedHeading })).toBeNull();
    expect(screen.getByRole('heading', { name: reportMessages.warningHeading })).toBeDefined();
  });

  test('印刷の操作を持たない', () => {
    const { container } = renderPreview({
      skipped: [{ label: 'L', reason: 'R' }],
      warnings: [{ label: 'W', lines: ['x'] }],
    });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.textContent).not.toContain('印刷');
    expect(container.innerHTML).not.toContain('print');
    expect(container.querySelector('[onclick]')).toBeNull();
  });

  test('警告の一覧は見出しに紐づく名前を持つ', () => {
    renderPreview({ warnings: [{ label: 'W', lines: ['x'] }] });
    const list = screen.getByRole('list', { name: reportMessages.warningHeading });
    expect(within(list).getByText('W')).toBeDefined();
  });
});
