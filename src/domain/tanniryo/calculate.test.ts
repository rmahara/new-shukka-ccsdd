import { describe, expect, it } from 'vitest';
import { calculateTicket } from './calculate';
import { tanniryoMessages } from './messages';
import type { DecimalText } from '@/domain/numeric/decimal';
import type {
  BatchInput,
  BinInfo,
  CalculatedOutcome,
  JudgeSettings,
  TicketHeader,
  TicketInput,
  TicketOutcome,
} from './types';

const t = (text: string): DecimalText => text as DecimalText;

// 手計算の小さな伝票: セメント(ビン 1)・細骨材(ビン 4)・粗骨材(ビン 6)、2 バッチ(練量 1)。
// 製造量 2、容積割増 1、差の桁 1、基準は全区分 2。使用外のビン 9 が配合にあるので警告が 1 件出る。
// 列の位置: セメント 0、細骨材 4(計 7)、粗骨材 8(計 11)。

function bin(binNo: number, materialKind: number, isActive = true): BinInfo {
  return { binNo, materialKind, symbol: `B${binNo}`, decimals: 1, isActive };
}

const BINS: readonly BinInfo[] = [bin(1, 1), bin(4, 4), bin(6, 5), bin(9, 1, false)];

function header(mixNo: string | null): TicketHeader {
  return {
    shipDate: '2026-12-01',
    shipNo: 1,
    branchNo: 1,
    ticketSeq: 1,
    contractorName: '施工者',
    siteName: '現場',
    mixNo,
    callName: '呼び方',
    vehicleNo: '1234',
    departureTime: '08:00',
    producedQuantity: t('2'),
    volumeFactor: t('1'),
  };
}

function batch(batchNo: number, cement: string, fine: string, rate: string | null): BatchInput {
  return {
    batchNo,
    weighTime: `08:0${batchNo}`,
    volume: t('1'),
    details: [
      { binNo: 1, setValue: t('300'), measuredValue: t(cement), surfaceWaterRate: null },
      {
        binNo: 4,
        setValue: t('800'),
        measuredValue: t(fine),
        surfaceWaterRate: rate === null ? null : t(rate),
      },
      { binNo: 6, setValue: t('1000'), measuredValue: t('1000'), surfaceWaterRate: null },
    ],
  };
}

function ticket(overrides: Partial<TicketInput> = {}): TicketInput {
  return {
    header: header('M1'),
    bins: BINS,
    plannedAmounts: { 1: t('300'), 4: t('800'), 6: t('1000'), 9: t('10') },
    instructedAmounts: {},
    batches: [batch(1, '301', '820', '5'), batch(2, '299', '820', null)],
    ...overrides,
  };
}

const SETTINGS: JudgeSettings = {
  kijunByKind: { 1: t('2'), 2: t('2'), 3: t('2'), 4: t('2'), 5: t('2'), 6: t('2') },
  gosaDigits: 1,
};

function calculated(outcome: TicketOutcome): CalculatedOutcome {
  if (outcome.kind !== 'calculated') throw new Error('計算できる伝票のはずです');
  return outcome;
}

describe('calculateTicket', () => {
  describe('計算できない伝票', () => {
    it('配合番号が無い伝票は「配合が見つかりません」で計算できない', () => {
      const input = ticket({ header: header(null) });
      expect(calculateTicket(input, SETTINGS)).toEqual({
        kind: 'failed',
        header: input.header,
        reason: tanniryoMessages.failedMixNotFound,
      });
    });

    it('配合番号が空白だけの伝票も「配合が見つかりません」で計算できない', () => {
      const input = ticket({ header: header('   ') });
      expect(calculateTicket(input, SETTINGS)).toEqual({
        kind: 'failed',
        header: input.header,
        reason: tanniryoMessages.failedMixNotFound,
      });
    });

    it('ビンが 1 件も無い伝票は「ビンが 1 件も登録されていません」で計算できない', () => {
      const input = ticket({ bins: [] });
      expect(calculateTicket(input, SETTINGS)).toEqual({
        kind: 'failed',
        header: input.header,
        reason: tanniryoMessages.failedNoBins,
      });
    });

    it('両方に当てはまるときは配合が見つからない理由を優先する', () => {
      const outcome = calculateTicket(ticket({ header: header(null), bins: [] }), SETTINGS);
      expect(outcome.kind === 'failed' && outcome.reason).toBe(tanniryoMessages.failedMixNotFound);
    });
  });

  describe('通常の伝票', () => {
    const { result, header: outHeader } = calculated(calculateTicket(ticket(), SETTINGS));
    const columnAt = (index: number) => {
      const found = result.columns.find((c) => c.index === index);
      if (found === undefined) throw new Error(`列 ${index} がありません`);
      return found;
    };

    it('ヘッダを入力のまま返し、使われている列だけを昇順で持つ', () => {
      expect(outHeader).toEqual(header('M1'));
      expect(result.columns.map((c) => c.index)).toEqual([0, 4, 8]);
      expect(result.columns.map((c) => [c.kind, c.binNo, c.symbol, c.keta])).toEqual([
        [1, 1, 'B1', 1],
        [4, 4, 'B4', 1],
        [5, 6, 'B6', 1],
      ]);
      expect(columnAt(0).planned).toBe('300');
      expect(columnAt(0).instructed).toBeNull();
    });

    it('順算の代表値(セメント・細骨材)', () => {
      expect(columnAt(0).forward.f?.toFixed(1)).toBe('300.0');
      expect(columnAt(0).forward.batches[1]?.k?.toFixed(1)).toBe('300.0');
      expect(columnAt(0).forward.batches[1]?.m?.toFixed(2)).toBe('300.00');
      // 細骨材: バッチ 1 は表面水率 5% → 800 × 1.05 = 840、バッチ 2 は表面水率なしで 800
      expect(columnAt(4).forward.batches[1]?.g?.toFixed(0)).toBe('5');
      expect(columnAt(4).forward.batches[1]?.k?.toFixed(1)).toBe('840.0');
      expect(columnAt(4).forward.batches[2]?.k?.toFixed(1)).toBe('800.0');
    });

    it('逆算の代表値(細骨材)', () => {
      // バッチ 1: 820 ÷ 1.05 = 780.95… → 781.0、バッチ 2: 820.0。w = (781 + 820) ÷ 2 = 800.5
      expect(columnAt(4).backward.batches[1]?.t?.toFixed(1)).toBe('781.0');
      expect(columnAt(4).backward.batches[2]?.t?.toFixed(1)).toBe('820.0');
      expect(columnAt(4).backward.w?.toFixed(1)).toBe('800.5');
    });

    it('判定の代表値(個別列と骨材の計)', () => {
      expect(columnAt(0).judge.a?.toFixed(2)).toBe('300.00');
      expect(columnAt(0).judge.b?.toFixed(2)).toBe('300.00');
      expect(columnAt(0).judge.diff?.toFixed(1)).toBe('0.0');
      expect(columnAt(0).judge.pass).toBe(true);
      expect(columnAt(4).judge.diff).toBeNull();
      expect(columnAt(4).judge.pass).toBeNull();
      expect(result.aggregates.map((a) => [a.kind, a.width])).toEqual([
        [4, 1],
        [5, 1],
      ]);
      const fine = result.aggregates[0];
      expect(fine?.a?.toFixed(2)).toBe('800.00');
      expect(fine?.b?.toFixed(2)).toBe('820.00');
      expect(fine?.diff?.toFixed(1)).toBe('2.5');
      expect(fine?.pass).toBe(false);
      expect(result.aggregates[1]?.pass).toBe(true);
    });

    it('全体の合否・差の桁・バッチの見出し情報を持つ', () => {
      expect(result.verdict).toBe('fail');
      expect(result.gosaDigits).toBe(1);
      expect(result.batches).toEqual([
        { batchNo: 1, weighTime: '08:01', volume: '1' },
        { batchNo: 2, weighTime: '08:02', volume: '1' },
      ]);
    });

    it('警告が結果に含まれる', () => {
      expect(result.warnings).toEqual([{ kind: 'excluded', binNo: 9, reason: 'inactive' }]);
    });
  });

  it.each([0, 2] as const)('差の桁 %i が結果の gosaDigits になる', (gosaDigits) => {
    const { result } = calculated(calculateTicket(ticket(), { ...SETTINGS, gosaDigits }));
    expect(result.gosaDigits).toBe(gosaDigits);
  });

  it('バッチが 0 件でも計算でき、値は空・合否は none になる', () => {
    const { result } = calculated(calculateTicket(ticket({ batches: [] }), SETTINGS));
    expect(result.batches).toEqual([]);
    expect(result.columns.map((c) => c.index)).toEqual([0, 4, 8]);
    expect(result.columns[0]?.forward.batches).toEqual({});
    expect(result.columns[0]?.judge.a).toBeNull();
    expect(result.verdict).toBe('none');
  });

  it('同じ入力を繰り返しても結果が一致する', () => {
    const input = ticket();
    expect(calculateTicket(input, SETTINGS)).toEqual(calculateTicket(input, SETTINGS));
  });

  it('入力を書き換えず、凍結した入力でも計算できる', () => {
    const input = ticket();
    const before = JSON.stringify(input);
    const frozenSettings = Object.freeze({ ...SETTINGS });
    deepFreeze(input);
    expect(() => calculateTicket(input, frozenSettings)).not.toThrow();
    expect(JSON.stringify(input)).toBe(before);
  });

  it('数値として読めない保存値は握りつぶさず例外を投げる', () => {
    const bad = ticket({ batches: [batch(1, 'abc', '820', null)] });
    expect(() => calculateTicket(bad, SETTINGS)).toThrow();
  });
});

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
