import {
  Decimal,
  add,
  div,
  mul,
  roundTo,
  sub,
  toDecimal,
  type DecimalText,
} from '@/domain/numeric/decimal';
import { toDecimalText } from '@/domain/numeric/decimal-text';
import { err, ok, type FieldErrors, type Result } from '@/domain/result';
import { MATERIAL_KINDS, type MaterialKind } from '@/domain/master/material-kind';
import { masterMessages } from '@/domain/master/messages';

/** 配合反映の入力 1 ビン分。 */
export interface MixApplyBin {
  readonly binNo: number;
  readonly materialKind: MaterialKind;
  /** ビンの小数桁(0〜4)。 */
  readonly weighDecimals: number;
  /** 比率(%)。null は比率なし。 */
  readonly ratio: DecimalText | null;
  /** 入力単位量。 */
  readonly inputAmount: DecimalText | null;
}

/** ビン番号 → 配合表単位量(null は空欄)。 */
export type MixApplyOutput = ReadonlyMap<number, DecimalText | null>;

const RATIO_TOTAL = new Decimal(100);
const PERCENT_BASE = new Decimal(100);
const RATIO_TOTAL_ERROR_KEY_PREFIX = 'ratioTotal.';

type KindResult = Result<ReadonlyMap<number, DecimalText | null>, { key: string; message: string }>;

/** 0 より大きい比率だけを「比率あり」とする。 */
function ratioOf(bin: MixApplyBin): Decimal | null {
  if (bin.ratio === null) return null;
  const ratio = toDecimal(bin.ratio);
  return ratio.greaterThan(0) ? ratio : null;
}

/** 区分内の全ビンの結果を null で埋めた Map を作る。 */
function nullsFor(bins: readonly MixApplyBin[]): Map<number, DecimalText | null> {
  return new Map(bins.map((bin): [number, DecimalText | null] => [bin.binNo, null]));
}

/** 比率あり区分の按分。最後のビンは総量との差で、丸めない。 */
function distribute(bins: readonly MixApplyBin[], total: Decimal): Map<number, DecimalText | null> {
  const results = nullsFor(bins);
  const ratioBins = bins.filter((bin) => ratioOf(bin) !== null);
  let allocated = new Decimal(0);
  ratioBins.forEach((bin, index) => {
    if (index === ratioBins.length - 1) {
      const rest = sub(total, allocated);
      results.set(
        bin.binNo,
        toDecimalText(rest, Math.max(bin.weighDecimals, rest.decimalPlaces())),
      );
      return;
    }
    const share = roundTo(
      div(mul(total, ratioOf(bin) as Decimal), PERCENT_BASE),
      bin.weighDecimals,
    );
    allocated = add(allocated, share as Decimal);
    results.set(bin.binNo, toDecimalText(share as Decimal, bin.weighDecimals));
  });
  return results;
}

/** 1 区分(ビン番号順)の反映。 */
function applyKind(kind: MaterialKind, bins: readonly MixApplyBin[]): KindResult {
  const ratioBins = bins.filter((bin) => ratioOf(bin) !== null);
  if (ratioBins.length === 0) {
    return ok(
      new Map(bins.map((bin): [number, DecimalText | null] => [bin.binNo, bin.inputAmount])),
    );
  }
  const amounts = bins.flatMap((bin) =>
    bin.inputAmount === null ? [] : [toDecimal(bin.inputAmount)],
  );
  if (amounts.length === 0) return ok(nullsFor(bins));

  const ratioTotal = ratioBins.reduce(
    (sum, bin) => add(sum, ratioOf(bin) as Decimal),
    new Decimal(0),
  );
  if (!ratioTotal.equals(RATIO_TOTAL)) {
    return err({
      key: `${RATIO_TOTAL_ERROR_KEY_PREFIX}${String(kind)}`,
      message: masterMessages.ratioTotalInvalid(kind, ratioTotal.toFixed()),
    });
  }
  const total = amounts.reduce((sum, amount) => add(sum, amount), new Decimal(0));
  return ok(distribute(bins, total));
}

/**
 * 配合反映(現行 HaigoHanei)。区分 1〜6 の順に、入力単位量と比率から配合表単位量を求める。
 * 前提: binNo は一意。ok のとき、全 binNo が結果のキーに含まれる。
 */
export function applyMix(bins: readonly MixApplyBin[]): Result<MixApplyOutput> {
  const output = new Map<number, DecimalText | null>();
  const errors: Record<string, string> = {};
  for (const { kind } of MATERIAL_KINDS) {
    const kindBins = bins
      .filter((bin) => bin.materialKind === kind)
      .sort((a, b) => a.binNo - b.binNo);
    const result = applyKind(kind, kindBins);
    if (result.ok) {
      result.value.forEach((value, binNo) => output.set(binNo, value));
    } else {
      errors[result.error.key] = result.error.message;
    }
  }
  if (Object.keys(errors).length > 0) {
    const fieldErrors: FieldErrors = errors;
    return err({ kind: 'validation', fieldErrors });
  }
  return ok(output);
}
