import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedSampleData } from '@/server/db/seed';
import { seedJudgeSettings } from '../../../../tests/tanniryo-fixtures';
import TanniryoPage, { dynamic } from './page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./actions', () => ({ saveJudgeSettings: vi.fn() }));

const MIGRATIONS_DIR = 'migrations';
const SAMPLE_FROM = '2026-12-01';
const SAMPLE_TO = '2026-12-07';
const SAMPLE_TICKET_COUNT = 36;

type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

const ALL_PERIOD: Params = { shipDateFrom: SAMPLE_FROM, shipDateTo: SAMPLE_TO };
const KIJUN: Params = {
  kijun1: '1',
  kijun2: '1',
  kijun3: '1',
  kijun4: '1',
  kijun5: '1',
  kijun6: '1',
  gosaDigits: '0',
};

const renderPage = async (params: Params = {}) =>
  render(await TanniryoPage({ searchParams: Promise.resolve(params) }));

/** page の返す要素から TanniryoScreen の props を取り出す。 */
function findScreenProps(node: ReactNode): Record<string, unknown> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) continue;
    const element = child as ReactElement<Record<string, unknown>>;
    if ('searchKey' in element.props) return element.props;
    const nested = findScreenProps(element.props.children as ReactNode);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

const settingsSnapshot = (db: Db) =>
  db.prepare('SELECT setting_key, setting_value FROM settings ORDER BY setting_key').all();

describe('app/report/tanniryo/page', () => {
  let db: Db;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
  });

  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  it('force-dynamic で、見出し h1 を持つ', async () => {
    seedSampleData(db);
    await renderPage();
    expect(dynamic).toBe('force-dynamic');
    expect(screen.getByRole('heading', { level: 1, name: '単位量計算' })).toBeInTheDocument();
  });

  describe('検索条件なし', () => {
    beforeEach(() => {
      seedSampleData(db);
    });

    it('入力欄だけを出し、結果は出さない(出荷日は実績の最小〜最大、出荷No は空、基準を印字しない)', async () => {
      await renderPage();
      expect(screen.getByLabelText('出荷日(開始)')).toHaveValue(SAMPLE_FROM);
      expect(screen.getByLabelText('出荷日(終了)')).toHaveValue(SAMPLE_TO);
      expect(screen.getByLabelText('出荷No(開始)')).toHaveValue('');
      expect(screen.getByLabelText('出荷No(終了)')).toHaveValue('');
      expect(screen.getByLabelText('基準を印字する')).not.toBeChecked();
      expect(screen.queryByRole('heading', { name: '結果' })).not.toBeInTheDocument();
      expect(screen.queryByText(tanniryoMessages.noTickets)).not.toBeInTheDocument();
    });

    it('他のキー(未知のキー)だけのときも、検索条件なしとして扱う', async () => {
      await renderPage({ foo: 'bar' });
      expect(screen.queryByRole('heading', { name: '結果' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('出荷日(開始)')).toHaveValue(SAMPLE_FROM);
    });

    it('保存済みの判定基準と差の桁を初期表示する(保存と開き直し)', async () => {
      seedJudgeSettings(db, { kijun: { 1: '2.5', 3: '1.5' }, gosaDigits: '2' });
      await renderPage();
      expect(screen.getByLabelText('セメント(基準)')).toHaveValue('2.5');
      expect(screen.getByLabelText('水(基準)')).toHaveValue('1.5');
      expect(screen.getByLabelText('差の桁')).toHaveValue('2');
    });
  });

  it('未登録の判定基準と差の桁は 0 で表示し、注意を出す', async () => {
    await renderPage();
    expect(screen.getByLabelText('セメント(基準)')).toHaveValue('0');
    expect(screen.getByLabelText('差の桁')).toHaveValue('0');
    expect(screen.getByText(tanniryoMessages.zeroKijunNotice)).toBeInTheDocument();
  });

  it('6 区分の判定基準を別々に保存すると、それぞれの入力欄に初期表示される', async () => {
    seedJudgeSettings(db, {
      kijun: { 1: '1.1', 2: '2.2', 3: '3.3', 4: '4.4', 5: '5.5', 6: '6.6' },
    });
    await renderPage();
    const labels = ['セメント', '混和材', '水', '細骨材', '粗骨材', '混和剤'];
    labels.forEach((name, index) => {
      const digit = String(index + 1);
      expect(screen.getByLabelText(`${name}(基準)`)).toHaveValue(`${digit}.${digit}`);
    });
  });

  it('未登録のとき、全区分の判定基準が 0 になる', async () => {
    await renderPage();
    for (const name of ['セメント', '混和材', '水', '細骨材', '粗骨材', '混和剤']) {
      expect(screen.getByLabelText(`${name}(基準)`)).toHaveValue('0');
    }
  });

  it('実績が無いとき、出荷日の初期値は今日(日本時間)になる', async () => {
    await renderPage();
    expect(screen.getByLabelText('出荷日(開始)')).toHaveValue('2026-12-16');
    expect(screen.getByLabelText('出荷日(終了)')).toHaveValue('2026-12-16');
  });

  describe('検索条件あり', () => {
    beforeEach(() => {
      seedSampleData(db);
    });

    it('正しい条件で結果と伝票数を出す(h1 の次が h2「結果」)', async () => {
      await renderPage({ ...ALL_PERIOD, ...KIJUN });
      expect(screen.getByRole('heading', { level: 2, name: '結果' })).toBeInTheDocument();
      expect(screen.getByText(`対象の伝票数: ${SAMPLE_TICKET_COUNT} 件`)).toBeInTheDocument();
      expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(SAMPLE_TICKET_COUNT);
    });

    it('入力欄には使った条件が入る', async () => {
      await renderPage({ ...ALL_PERIOD, ...KIJUN, showKijun: '1' });
      expect(screen.getByLabelText('基準を印字する')).toBeChecked();
      expect(screen.getByLabelText('セメント(基準)')).toHaveValue('1');
    });

    it('空文字だけの条件(shipNoFrom=)も条件ありで、日付は初期値のまま結果を出す', async () => {
      await renderPage({ shipNoFrom: '' });
      expect(screen.getByRole('heading', { level: 2, name: '結果' })).toBeInTheDocument();
      expect(screen.getByLabelText('出荷日(開始)')).toHaveValue(SAMPLE_FROM);
      expect(screen.getByLabelText('出荷日(終了)')).toHaveValue(SAMPLE_TO);
      expect(screen.getByLabelText('出荷日(開始)')).not.toHaveAccessibleDescription(
        tanniryoMessages.shipDateFormat,
      );
      expect(screen.getByText(`対象の伝票数: ${SAMPLE_TICKET_COUNT} 件`)).toBeInTheDocument();
    });

    it('日付が空文字の条件(shipDateFrom=)は日付の項目に誤りを出し、結果は出さない', async () => {
      await renderPage({ shipDateFrom: '' });
      expect(screen.getByLabelText('出荷日(開始)')).toHaveAccessibleDescription(
        tanniryoMessages.shipDateFormat,
      );
      expect(screen.queryByRole('heading', { name: '結果' })).not.toBeInTheDocument();
    });

    it('showKijun だけの条件(showKijun=1)でも条件ありで、基準を印字するにチェックが入る', async () => {
      await renderPage({ showKijun: '1' });
      expect(screen.getByLabelText('基準を印字する')).toBeChecked();
      expect(screen.getByRole('heading', { level: 2, name: '結果' })).toBeInTheDocument();
    });

    it('出荷No の前方一致で絞り込む', async () => {
      await renderPage({ ...ALL_PERIOD, ...KIJUN, shipNoFrom: '002', shipNoTo: '002' });
      const count = screen.getByText(/対象の伝票数:/).textContent ?? '';
      const total = Number(/(\d+) 件/.exec(count)?.[1]);
      expect(total).toBeGreaterThan(0);
      expect(total).toBeLessThan(SAMPLE_TICKET_COUNT);
      for (const heading of screen.getAllByRole('heading', { level: 3 })) {
        expect(heading.textContent).toMatch(/出荷No-枝番 002-/);
      }
    });

    it('該当なしのときは文言を出す', async () => {
      await renderPage({ shipDateFrom: '2027-01-01', shipDateTo: '2027-01-31', ...KIJUN });
      expect(screen.getByText(tanniryoMessages.noTickets)).toBeInTheDocument();
    });

    it('日付の大小の誤りを項目別に出し、結果は出さない', async () => {
      await renderPage({ shipDateFrom: SAMPLE_TO, shipDateTo: SAMPLE_FROM, ...KIJUN });
      expect(screen.getByLabelText('出荷日(開始)')).toHaveAccessibleDescription(
        tanniryoMessages.shipDateRange,
      );
      expect(screen.queryByRole('heading', { name: '結果' })).not.toBeInTheDocument();
      expect(screen.queryByText(tanniryoMessages.noTickets)).not.toBeInTheDocument();
    });

    it('基準が負のとき、その項目に誤りを出し、入力値をそのまま残す', async () => {
      await renderPage({ ...ALL_PERIOD, ...KIJUN, kijun2: '-1' });
      const field = screen.getByLabelText('混和材(基準)');
      expect(field).toHaveValue('-1');
      expect(field).toHaveAccessibleDescription(tanniryoMessages.kijunInvalid(2));
      expect(screen.queryByRole('heading', { name: '結果' })).not.toBeInTheDocument();
    });

    it('判定基準を条件の値で変えると合否が変わり、設定値は変わらない', async () => {
      seedJudgeSettings(db, { kijun: { 1: '0', 2: '0', 3: '0', 4: '0', 5: '0', 6: '0' } });
      const before = settingsSnapshot(db);
      const verdictOf = async (kijun: string) => {
        const { unmount } = await renderPage({
          ...ALL_PERIOD,
          kijun1: kijun,
          kijun2: kijun,
          kijun3: kijun,
          kijun4: kijun,
          kijun5: kijun,
          kijun6: kijun,
          gosaDigits: '0',
        });
        const text = within(document.body)
          .getAllByRole('heading', { level: 3 })
          .map((h) => h.textContent ?? '')
          .join('|');
        unmount();
        return text;
      };
      const strict = await verdictOf('0');
      const loose = await verdictOf('100');
      expect(strict).not.toBe(loose);
      expect(loose).not.toContain('不合格あり');
      expect(settingsSnapshot(db)).toEqual(before);
    });

    it('表示の前後で settings が変わらない', async () => {
      const before = settingsSnapshot(db);
      await renderPage({ ...ALL_PERIOD, ...KIJUN });
      await renderPage();
      expect(settingsSnapshot(db)).toEqual(before);
    });
  });

  describe('searchKey', () => {
    it('検索条件の文字列(キー順に安定、未知のキーは含まない)を渡す', async () => {
      const element = await TanniryoPage({
        searchParams: Promise.resolve({
          shipDateTo: '2026-12-07',
          foo: 'x',
          shipDateFrom: '2026-12-01',
        }),
      });
      expect(findScreenProps(element)?.searchKey).toBe(
        'shipDateFrom=2026-12-01&shipDateTo=2026-12-07',
      );
    });

    it('同名キーが重複しているときは最初の要素を使う', async () => {
      const element = await TanniryoPage({
        searchParams: Promise.resolve({ shipNoFrom: ['002', '003'] }),
      });
      expect(findScreenProps(element)?.searchKey).toBe('shipNoFrom=002');
    });

    it('検索条件が無いときは空文字', async () => {
      const element = await TanniryoPage({ searchParams: Promise.resolve({}) });
      expect(findScreenProps(element)?.searchKey).toBe('');
    });
  });
});
