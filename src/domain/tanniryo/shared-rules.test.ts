import { describe, expect, it } from 'vitest';
import { Decimal, toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import type { BatchInput, TicketHeader } from './types';
import {
  divisor,
  surfaceRateOf,
  sumCorrections,
  usableBatches,
  usableVolumeFactor,
} from './shared-rules';

const t = (text: string): DecimalText => text as DecimalText;
const d = (text: string): Decimal => toDecimal(t(text));

const header = (producedQuantity: string | null, volumeFactor: string | null): TicketHeader => ({
  shipDate: '2026-12-01',
  shipNo: 1,
  branchNo: 1,
  ticketSeq: 1,
  contractorName: '施工者',
  siteName: '現場',
  mixNo: null,
  callName: '呼び方',
  vehicleNo: '1234',
  departureTime: null,
  producedQuantity: producedQuantity === null ? null : t(producedQuantity),
  volumeFactor: volumeFactor === null ? null : t(volumeFactor),
});

const batch = (batchNo: number, volume: string | null): BatchInput => ({
  batchNo,
  weighTime: null,
  volume: volume === null ? null : t(volume),
  details: [],
});

describe('usableVolumeFactor(順算・逆算で使う容積割増。6.5)', () => {
  it('正の数のときだけ Decimal で返す', () => {
    expect(usableVolumeFactor(header('3.75', '1.015'))?.equals(d('1.015'))).toBe(true);
    expect(usableVolumeFactor(header(null, '1'))?.equals(d('1'))).toBe(true);
  });

  it("'0' は使わない(null)", () => {
    expect(usableVolumeFactor(header('3.75', '0'))).toBeNull();
  });

  it('負の数は使わない(null)', () => {
    expect(usableVolumeFactor(header('3.75', '-1.015'))).toBeNull();
  });

  it('空(null)・空文字・数値でない文字列は使わない(null)', () => {
    expect(usableVolumeFactor(header('3.75', null))).toBeNull();
    expect(usableVolumeFactor(header('3.75', ''))).toBeNull();
    expect(usableVolumeFactor(header('3.75', 'abc'))).toBeNull();
  });
});

describe('usableBatches(練量が 0 より大きいバッチだけ。6.6)', () => {
  it('練量が正のバッチだけを、練量を Decimal にして返す', () => {
    const result = usableBatches([batch(1, '1.5'), batch(2, '2')]);

    expect(result.map((u) => u.batch.batchNo)).toEqual([1, 2]);
    expect(result[0]?.volume.equals(d('1.5'))).toBe(true);
    expect(result[1]?.volume.equals(d('2'))).toBe(true);
  });

  it("練量が '0'・負・空・数値でないバッチは除く", () => {
    const result = usableBatches([
      batch(1, '0'),
      batch(2, '-1'),
      batch(3, null),
      batch(4, ''),
      batch(5, 'x'),
      batch(6, '0.001'),
    ]);

    expect(result.map((u) => u.batch.batchNo)).toEqual([6]);
  });

  it('入力のバッチ番号の昇順を保つ', () => {
    const result = usableBatches([batch(1, '1'), batch(2, '0'), batch(3, '1'), batch(5, '1')]);

    expect(result.map((u) => u.batch.batchNo)).toEqual([1, 3, 5]);
  });

  it('バッチが無ければ空配列', () => {
    expect(usableBatches([])).toEqual([]);
  });

  it('入力のバッチ自体を返し、変更しない', () => {
    const input = [batch(1, '1')];

    expect(usableBatches(input)[0]?.batch).toBe(input[0]);
  });
});

describe('surfaceRateOf(骨材だけに使う表面水率。6.7)', () => {
  it('細骨材(4)・粗骨材(5)は値を Decimal で返す', () => {
    expect(surfaceRateOf(4, t('3.2'))?.equals(d('3.2'))).toBe(true);
    expect(surfaceRateOf(5, t('0.5'))?.equals(d('0.5'))).toBe(true);
  });

  it('骨材で空欄は 0 として扱う', () => {
    expect(surfaceRateOf(4, null)?.equals(d('0'))).toBe(true);
    expect(surfaceRateOf(5, null)?.equals(d('0'))).toBe(true);
    expect(surfaceRateOf(4, t(''))?.equals(d('0'))).toBe(true);
  });

  it('骨材以外(1・2・3・6)は値があっても null(使わない)', () => {
    for (const kind of [1, 2, 3, 6] as const) {
      expect(surfaceRateOf(kind, t('3.2'))).toBeNull();
      expect(surfaceRateOf(kind, null)).toBeNull();
    }
  });
});

describe('divisor(〔A〕〔B〕の割る数 = 製造量 × 容積割増。6.3、6.4)', () => {
  it('製造量 × 容積割増を返す', () => {
    expect(divisor(header('3.75', '1.015'))?.equals(d('3.80625'))).toBe(true);
  });

  it('製造量が空なら null', () => {
    expect(divisor(header(null, '1.015'))).toBeNull();
    expect(divisor(header('', '1.015'))).toBeNull();
  });

  it('容積割増が空なら null', () => {
    expect(divisor(header('3.75', null))).toBeNull();
  });

  it('どちらかが 0 以下なら null', () => {
    expect(divisor(header('0', '1.015'))).toBeNull();
    expect(divisor(header('-3.75', '1.015'))).toBeNull();
    expect(divisor(header('3.75', '0'))).toBeNull();
    expect(divisor(header('3.75', '-1'))).toBeNull();
  });

  it('途中で丸めない', () => {
    expect(divisor(header('3.333', '1.0007'))?.equals(d('3.3353331'))).toBe(true);
  });
});

describe('sumCorrections(骨材ごとの補正量の合計)', () => {
  it('値を足し合わせる', () => {
    expect(sumCorrections([d('1.5'), d('2.25'), d('0.1')]).equals(d('3.85'))).toBe(true);
  });

  it('null は除いて足す', () => {
    expect(sumCorrections([d('1.5'), null, d('2')]).equals(d('3.5'))).toBe(true);
    expect(sumCorrections([null, null]).equals(d('0'))).toBe(true);
  });

  it('空配列は 0', () => {
    expect(sumCorrections([]).equals(d('0'))).toBe(true);
  });

  it('負の値も足す(逆算の q − s)', () => {
    expect(sumCorrections([d('-1'), d('0.5')]).equals(d('-0.5'))).toBe(true);
  });
});
