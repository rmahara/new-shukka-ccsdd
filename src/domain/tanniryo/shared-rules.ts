import { Decimal, add, mul, toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import type { MaterialKind } from '@/domain/settings/keys';
import type { BatchInput, TicketHeader } from './types';

// 順算・逆算・判定が共通で使う規則(03 §3-1)。丸めはここでは行わない(丸め位置は各計算が決める)。

/** 練量が使えるバッチ(練量を Decimal にしたもの)。 */
export interface UsableBatch {
  readonly batch: BatchInput;
  readonly volume: Decimal;
}

/** 表面水率を使う材料区分(細骨材 4、粗骨材 5)。 */
const AGGREGATE_KINDS: readonly MaterialKind[] = [4, 5];

/** 数値として読めて、0 より大きいときだけ Decimal を返す。空・0・負・数値でない文字列は null。 */
function parsePositive(text: DecimalText | null): Decimal | null {
  if (text === null) return null;
  let value: Decimal;
  try {
    value = toDecimal(text);
  } catch {
    // 空文字・数値でない文字列は「使えない値」として扱う(仕様: 空欄と同じ)
    return null;
  }
  return value.isFinite() && value.greaterThan(0) ? value : null;
}

/** 順算・逆算で使う容積割増。正の数のときだけ返す(6.5)。 */
export function usableVolumeFactor(header: TicketHeader): Decimal | null {
  return parsePositive(header.volumeFactor);
}

/** 練量が 0 より大きいバッチだけを、入力の並び(バッチ番号の昇順)のまま返す(6.6)。 */
export function usableBatches(batches: readonly BatchInput[]): readonly UsableBatch[] {
  return batches.flatMap((batch) => {
    const volume = parsePositive(batch.volume);
    return volume === null ? [] : [{ batch, volume }];
  });
}

/**
 * 列の表面水率(%)。骨材(4・5)だけに使い、空欄・数値でない値は 0 として扱う。
 * 骨材以外は使わないので null(6.7)。
 */
export function surfaceRateOf(kind: MaterialKind, rate: DecimalText | null): Decimal | null {
  if (!AGGREGATE_KINDS.includes(kind)) return null;
  if (rate === null) return new Decimal(0);
  try {
    const value = toDecimal(rate);
    return value.isFinite() ? value : new Decimal(0);
  } catch {
    // 空文字・数値でない文字列は空欄と同じ 0%
    return new Decimal(0);
  }
}

/** 〔A〕〔B〕の割る数 = 製造量 × 容積割増。どちらかが空または 0 以下なら null(6.3、6.4)。 */
export function divisor(header: TicketHeader): Decimal | null {
  const produced = parsePositive(header.producedQuantity);
  const factor = parsePositive(header.volumeFactor);
  if (produced === null || factor === null) return null;
  return mul(produced, factor);
}

/** 骨材ごとの補正量の合計(水の補正に使う)。null は除いて足し、空なら 0。 */
export function sumCorrections(corrections: readonly (Decimal | null)[]): Decimal {
  return corrections.reduce<Decimal>(
    (sum, value) => (value === null ? sum : add(sum, value)),
    new Decimal(0),
  );
}
