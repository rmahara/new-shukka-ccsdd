import { todayText } from '@/domain/shukka/dates';
import type { RawCondition } from '@/domain/tanniryo/condition';
import type { Db } from '@/server/db/connection';
import { readGosaDigits, readHanteiKijun } from '@/server/db/settings-repo';
import { readShipDateBounds } from '@/server/db/tanniryo-repo';

/**
 * 出力条件の既定値。保存済みの判定基準・差の桁と、実績の出荷日の範囲(なければ今日)から作る。
 * 読み取りのみ。出力条件画面と帳票の準備で共有する。
 */
export function readReportDefaults(db: Db): RawCondition {
  const bounds = readShipDateBounds(db);
  const today = todayText(new Date());
  return {
    shipDateFrom: bounds?.min ?? today,
    shipDateTo: bounds?.max ?? today,
    shipNoFrom: '',
    shipNoTo: '',
    kijun1: readHanteiKijun(db, 1),
    kijun2: readHanteiKijun(db, 2),
    kijun3: readHanteiKijun(db, 3),
    kijun4: readHanteiKijun(db, 4),
    kijun5: readHanteiKijun(db, 5),
    kijun6: readHanteiKijun(db, 6),
    gosaDigits: String(readGosaDigits(db)),
    showKijun: false,
  };
}
