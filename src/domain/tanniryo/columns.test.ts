import { describe, expect, it } from 'vitest';
import { assignColumns } from './columns';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { BatchDetailInput, BinInfo, TicketInput } from './types';

const t = (text: string): DecimalText => text as DecimalText;

// 手で作った入力だけで、割り当て順・警告・あふれ・計量桁の保持を確かめる。

function bin(binNo: number, materialKind: number, overrides: Partial<BinInfo> = {}): BinInfo {
  return { binNo, materialKind, symbol: `B${binNo}`, decimals: 1, isActive: true, ...overrides };
}

interface DetailValues {
  readonly setValue?: string;
  readonly measuredValue?: string;
  readonly surfaceWaterRate?: string;
}

function detail(binNo: number, values: DetailValues = {}): BatchDetailInput {
  return {
    binNo,
    setValue: values.setValue === undefined ? null : t(values.setValue),
    measuredValue: values.measuredValue === undefined ? null : t(values.measuredValue),
    surfaceWaterRate: values.surfaceWaterRate === undefined ? null : t(values.surfaceWaterRate),
  };
}

interface Options {
  readonly planned?: Record<number, string>;
  readonly details?: readonly BatchDetailInput[];
  readonly secondBatchDetails?: readonly BatchDetailInput[];
}

function ticket(bins: readonly BinInfo[], options: Options = {}): TicketInput {
  const batches = [
    { batchNo: 1, weighTime: null, volume: t('1'), details: options.details ?? [] },
    ...(options.secondBatchDetails
      ? [{ batchNo: 2, weighTime: null, volume: t('1'), details: options.secondBatchDetails }]
      : []),
  ];
  return {
    header: {
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 1,
      contractorName: '',
      siteName: '',
      mixNo: null,
      callName: '',
      vehicleNo: '',
      departureTime: null,
      producedQuantity: t('1'),
      volumeFactor: t('1'),
    },
    bins,
    plannedAmounts: Object.fromEntries(
      Object.entries(options.planned ?? {}).map(([binNo, value]) => [binNo, t(value)]),
    ),
    instructedAmounts: {},
    batches,
  };
}

function slotBinNos(input: TicketInput): (number | null)[] {
  return assignColumns(input).slots.map((slot) => (slot === null ? null : slot.binNo));
}

describe('assignColumns: 15 列の並び', () => {
  it('ビンが 0 件でも長さ 15 の空の列と警告なしを返す', () => {
    const plan = assignColumns(ticket([]));
    expect(plan.slots).toHaveLength(15);
    expect(plan.slots.every((slot) => slot === null)).toBe(true);
    expect(plan.warnings).toEqual([]);
  });

  it('各区分の先頭の列から詰め、計の列(7, 11)は常に null になる', () => {
    const bins = [
      bin(1, 1),
      bin(2, 2),
      bin(3, 2),
      bin(4, 3),
      bin(5, 4),
      bin(6, 4),
      bin(7, 4),
      bin(8, 5),
      bin(9, 5),
      bin(10, 5),
      bin(11, 6),
      bin(12, 6),
      bin(13, 6),
    ];
    const planned = Object.fromEntries(bins.map((b) => [b.binNo, '10']));
    const nos = slotBinNos(ticket(bins, { planned }));
    expect(nos).toEqual([1, 2, 3, 4, 5, 6, 7, null, 8, 9, 10, null, 11, 12, 13]);
  });

  it('配合のあるビンはビン番号の昇順で割り当てる(入力の並びに依らない)', () => {
    const bins = [bin(9, 4), bin(3, 4), bin(5, 4)];
    const nos = slotBinNos(ticket(bins, { planned: { 9: '1', 3: '1', 5: '1' } }));
    expect(nos.slice(4, 8)).toEqual([3, 5, 9, null]);
  });
});

describe('assignColumns: 配合外のビンの追加', () => {
  it('配合のビンの後ろに、動荷重に値のある配合外ビンを昇順で足す', () => {
    const bins = [bin(2, 4), bin(7, 4), bin(5, 4), bin(1, 3)];
    const nos = slotBinNos(
      ticket(bins, {
        planned: { 7: '1' },
        details: [detail(5, { setValue: '3' }), detail(2, { measuredValue: '4' })],
      }),
    );
    expect(nos.slice(4, 8)).toEqual([7, 2, 5, null]);
  });

  it('全バッチの動荷重を見て、2 バッチ目だけにある値でも足す', () => {
    const nos = slotBinNos(
      ticket([bin(5, 4)], { secondBatchDetails: [detail(5, { measuredValue: '1.5' })] }),
    );
    expect(nos[4]).toBe(5);
  });

  it('表面水率だけが入っているビンは足さず、警告も出さない', () => {
    const plan = assignColumns(
      ticket([bin(5, 4), bin(6, 4, { isActive: false })], {
        details: [detail(5, { surfaceWaterRate: '2.5' }), detail(6, { surfaceWaterRate: '1' })],
      }),
    );
    expect(plan.slots.every((slot) => slot === null)).toBe(true);
    expect(plan.warnings).toEqual([]);
  });

  it("設定値 '0' は値ありとして足す", () => {
    expect(slotBinNos(ticket([bin(5, 4)], { details: [detail(5, { setValue: '0' })] }))[4]).toBe(5);
  });

  it('空文字・空白だけの値は値なしとして扱う', () => {
    const plan = assignColumns(
      ticket([bin(5, 4)], { details: [detail(5, { setValue: '', measuredValue: '  ' })] }),
    );
    expect(plan.slots.every((slot) => slot === null)).toBe(true);
  });

  it('どこにも使われていないビンは割り当てず警告も出さない', () => {
    const plan = assignColumns(ticket([bin(1, 1), bin(2, 4, { isActive: false }), bin(3, 9)]));
    expect(plan.slots.every((slot) => slot === null)).toBe(true);
    expect(plan.warnings).toEqual([]);
  });
});

describe('assignColumns: 対象外のビンの警告', () => {
  it('使用外のビンは割り当てず inactive の警告にする', () => {
    const plan = assignColumns(ticket([bin(1, 1, { isActive: false })], { planned: { 1: '300' } }));
    expect(plan.slots.every((slot) => slot === null)).toBe(true);
    expect(plan.warnings).toEqual([{ kind: 'excluded', binNo: 1, reason: 'inactive' }]);
  });

  it('区分が 1〜6 以外のビンは invalidKind の警告にする', () => {
    const plan = assignColumns(
      ticket([bin(1, 0), bin(2, 7)], {
        planned: { 1: '1' },
        details: [detail(2, { setValue: '1' })],
      }),
    );
    expect(plan.slots.every((slot) => slot === null)).toBe(true);
    expect(plan.warnings).toEqual([
      { kind: 'excluded', binNo: 1, reason: 'invalidKind' },
      { kind: 'excluded', binNo: 2, reason: 'invalidKind' },
    ]);
  });

  it('ビンマスタに無いビンは、配合・動荷重のどちらから参照されても unknown の警告にする', () => {
    const plan = assignColumns(
      ticket([], { planned: { 8: '1' }, details: [detail(3, { measuredValue: '2' })] }),
    );
    expect(plan.warnings).toEqual([
      { kind: 'excluded', binNo: 3, reason: 'unknown' },
      { kind: 'excluded', binNo: 8, reason: 'unknown' },
    ]);
  });

  it('使用外かつ区分不正のビンは、使用外を理由にする', () => {
    const plan = assignColumns(ticket([bin(1, 9, { isActive: false })], { planned: { 1: '1' } }));
    expect(plan.warnings).toEqual([{ kind: 'excluded', binNo: 1, reason: 'inactive' }]);
  });

  it('警告はビン番号の昇順で、対象外とあふれが混ざっても並ぶ', () => {
    const bins = [bin(10, 1), bin(4, 1), bin(6, 1, { isActive: false })];
    const plan = assignColumns(
      ticket(bins, {
        planned: { 10: '1', 4: '1', 6: '1' },
        details: [detail(2, { setValue: '1' })],
      }),
    );
    expect(plan.warnings).toEqual([
      { kind: 'excluded', binNo: 2, reason: 'unknown' },
      { kind: 'excluded', binNo: 6, reason: 'inactive' },
      { kind: 'overflow', binNo: 10, materialKind: 1 },
    ]);
    expect(plan.slots[0]?.binNo).toBe(4);
  });
});

describe('assignColumns: 列数超過のあふれ', () => {
  const cases: readonly { kind: 1 | 2 | 3 | 4 | 5 | 6; capacity: number }[] = [
    { kind: 1, capacity: 1 },
    { kind: 2, capacity: 2 },
    { kind: 3, capacity: 1 },
    { kind: 4, capacity: 3 },
    { kind: 5, capacity: 3 },
    { kind: 6, capacity: 3 },
  ];

  it.each(cases)('区分 $kind は $capacity 列を超えた 1 つがあふれになる', ({ kind, capacity }) => {
    const bins = Array.from({ length: capacity + 1 }, (_, i) => bin(i + 1, kind));
    const planned = Object.fromEntries(bins.map((b) => [b.binNo, '1']));
    const plan = assignColumns(ticket(bins, { planned }));
    const assigned = plan.slots.filter((slot) => slot !== null).map((slot) => slot?.binNo);
    expect(assigned).toEqual(bins.slice(0, capacity).map((b) => b.binNo));
    expect(plan.warnings).toEqual([{ kind: 'overflow', binNo: capacity + 1, materialKind: kind }]);
  });

  it('あふれるのは配合外から足したビンのほうで、番号が小さくても配合のビンが先に入る', () => {
    const bins = [bin(1, 1), bin(2, 1)];
    const plan = assignColumns(
      ticket(bins, { planned: { 2: '1' }, details: [detail(1, { setValue: '1' })] }),
    );
    expect(plan.slots[0]?.binNo).toBe(2);
    expect(plan.warnings).toEqual([{ kind: 'overflow', binNo: 1, materialKind: 1 }]);
  });

  it('対象外のビンは列を消費しない', () => {
    const bins = [bin(1, 1, { isActive: false }), bin(2, 1)];
    const plan = assignColumns(ticket(bins, { planned: { 1: '1', 2: '1' } }));
    expect(plan.slots[0]?.binNo).toBe(2);
    expect(plan.warnings).toEqual([{ kind: 'excluded', binNo: 1, reason: 'inactive' }]);
  });
});

describe('assignColumns: 計量桁の保持', () => {
  it('slots のビンから計量桁(decimals)を取り出せる', () => {
    const plan = assignColumns(
      ticket([bin(1, 1, { decimals: 0 }), bin(2, 4, { decimals: 2 })], {
        planned: { 1: '1', 2: '1' },
      }),
    );
    expect(plan.slots[0]?.decimals).toBe(0);
    expect(plan.slots[4]?.decimals).toBe(2);
  });
});
