import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { err, ok, type FieldErrors, type Result } from '@/domain/result';
import { applyMix, type MixApplyBin } from '@/domain/master/mix-apply';
import { masterMessages } from '@/domain/master/messages';
import type { MixBinInfo, MixRowStored, ValidMixRow } from '@/domain/master/mix-rows';

const REFLECT_ERROR_KEY = 'reflect';

/** 数値として等しいか。null 同士は等しく、null と値は等しくない。 */
function isSameAmount(a: DecimalText | null, b: DecimalText | null): boolean {
  if (a === null || b === null) return a === b;
  return toDecimal(a).equals(toDecimal(b));
}

/** 1 ビン分(binNo 以外の 3 項目)が数値として等しいか。 */
function isSameRow(a: MixRowStored | ValidMixRow, b: MixRowStored | ValidMixRow): boolean {
  return (
    isSameAmount(a.inputAmount, b.inputAmount) &&
    isSameAmount(a.ratio, b.ratio) &&
    isSameAmount(a.unitAmount, b.unitAmount)
  );
}

/**
 * 行の集合が保存済みと同一か(9.6)。ビン番号の集合と、各ビンの入力単位量・比率・配合表単位量が
 * 数値として全て等しければ true。保存済みにあって rows にない行、その逆は不一致。
 * 空の保存済みと空の rows は同一(新規でも一致確認の結果は全空欄で通るので変わらない)。
 */
export function isUnchangedFromStored(
  stored: readonly MixRowStored[],
  rows: readonly ValidMixRow[],
): boolean {
  if (stored.length !== rows.length) return false;
  const storedByNo = new Map(stored.map((row) => [row.binNo, row]));
  if (storedByNo.size !== stored.length) return false;
  return rows.every((row) => {
    const storedRow = storedByNo.get(row.binNo);
    return storedRow !== undefined && isSameRow(storedRow, row);
  });
}

/** 使用中のビンだけを対象に、applyMix の入力を組む。行がないビンは比率・入力とも null。 */
function toApplyBins(bins: readonly MixBinInfo[], rows: readonly ValidMixRow[]): MixApplyBin[] {
  const rowByNo = new Map(rows.map((row) => [row.binNo, row]));
  return bins
    .filter((bin) => bin.isActive)
    .map((bin) => ({
      binNo: bin.binNo,
      materialKind: bin.materialKind,
      weighDecimals: bin.weighDecimals,
      ratio: rowByNo.get(bin.binNo)?.ratio ?? null,
      inputAmount: rowByNo.get(bin.binNo)?.inputAmount ?? null,
    }));
}

/**
 * 登録時に「配合表単位量に反映済みか」を確認する(9.4〜9.6)。
 * - 保存済みから変わっていなければ確認を省いて ok(9.6)。
 * - 変わっていれば applyMix を再計算し、使用中の全ビンで送られた配合表単位量と数値として一致するか確認する。
 * - applyMix のエラー(比率合計)はそのまま返す。不一致は `reflect` キーの validation エラー。
 */
export function checkReflected(
  bins: readonly MixBinInfo[],
  stored: readonly MixRowStored[],
  rows: readonly ValidMixRow[],
): Result<null> {
  if (isUnchangedFromStored(stored, rows)) return ok(null);

  const applied = applyMix(toApplyBins(bins, rows));
  if (!applied.ok) return applied;

  const unitByNo = new Map(rows.map((row) => [row.binNo, row.unitAmount]));
  const isReflected = [...applied.value].every(([binNo, applyResult]) =>
    isSameAmount(applyResult, unitByNo.get(binNo) ?? null),
  );
  if (isReflected) return ok(null);

  const fieldErrors: FieldErrors = { [REFLECT_ERROR_KEY]: masterMessages.reflectRequired };
  return err({ kind: 'validation', fieldErrors });
}
