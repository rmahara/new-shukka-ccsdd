// マスタ系のサンプルデータ(すべて架空)。現行のサンプル(DbInitSample)の内容を移植している。
// 列名は migrations/202612090001_init_masters.sql のテーブル列に合わせる。
// 小数は文字列で持ち、現行の桁を保つ(例 '3.30')。
import { SETTING_KEYS, hanteiKijunKey } from '@/domain/settings/keys';

export interface SeedSetting {
  readonly setting_key: string;
  readonly setting_value: string;
  readonly remarks: string;
}

export interface SeedBin {
  readonly bin_no: number;
  readonly material_kind: number;
  readonly material_name: string;
  readonly weigh_decimals: number;
  readonly is_active: number;
  readonly bin_symbol: string;
}

export interface SeedContract {
  readonly contract_code: string;
  readonly contractor_name: string;
  readonly site_name: string;
  readonly site_address: string;
  readonly phone: string;
  readonly remarks: string;
}

export interface SeedMix {
  readonly mix_no: string;
  readonly nominal_name: string;
  readonly nominal_strength: number;
  readonly slump_cm: number;
  readonly max_aggregate_mm: number;
  readonly cement_type: string;
  readonly volume_factor: string;
  readonly remarks: string;
  readonly fine_aggregate_ratio: string;
}

export interface SeedMixBinAmount {
  readonly mix_no: string;
  readonly bin_no: number;
  readonly input_amount: string | null;
  readonly unit_amount: string;
  readonly blend_ratio: string | null;
}

const setting = (setting_key: string, setting_value: string, remarks: string): SeedSetting => ({
  setting_key,
  setting_value,
  remarks,
});

/** 設定(9 件)。キーは SETTING_KEYS / hanteiKijunKey を使う。 */
export const SEED_SETTINGS: readonly SeedSetting[] = [
  setting(SETTING_KEYS.companyName, '架空生コンクリート株式会社', '帳票の会社名'),
  setting(SETTING_KEYS.factoryName, '架空工場', '帳票(納入書)の工場名'),
  setting(hanteiKijunKey(1), '1', 'セメントの合否判定基準(±%)'),
  setting(hanteiKijunKey(2), '2', '混和材の合否判定基準(±%)'),
  setting(hanteiKijunKey(3), '1', '水の合否判定基準(±%)'),
  setting(hanteiKijunKey(4), '3', '細骨材の合否判定基準(±%)'),
  setting(hanteiKijunKey(5), '3', '粗骨材の合否判定基準(±%)'),
  setting(hanteiKijunKey(6), '3', '混和剤の合否判定基準(±%)'),
  setting(SETTING_KEYS.gosaDigits, '0', '差(%)の小数桁'),
];

const bin = (
  bin_no: number,
  material_name: string,
  material_kind: number,
  weigh_decimals: number,
  bin_symbol: string,
): SeedBin => ({ bin_no, material_kind, material_name, weigh_decimals, is_active: 1, bin_symbol });

/** ビン(13 件)。材料区分: 1 セメント、2 混和材、3 水、4 細骨材、5 粗骨材、6 混和剤。 */
export const SEED_BINS: readonly SeedBin[] = [
  bin(1, '砕石2005', 5, 0, 'G1'),
  bin(2, '砕石1505', 5, 0, 'G2'),
  bin(3, '砕石4005', 5, 0, 'G3'),
  bin(4, '陸砂', 4, 0, 'S1'),
  bin(5, '砕砂', 4, 0, 'S2'),
  bin(6, '山砂', 4, 0, 'S3'),
  bin(7, '上水道水', 3, 1, 'W1'),
  bin(8, '普通ポルトランド', 1, 0, 'C1'),
  bin(9, 'フライアッシュ', 2, 0, 'F1'),
  bin(10, '高炉スラグ微粉末', 2, 0, 'F2'),
  bin(11, 'AE減水剤', 6, 2, 'AE1'),
  bin(12, 'AE剤', 6, 2, 'AE2'),
  bin(13, '高性能AE減水剤', 6, 2, 'AE3'),
];

const contract = (
  contract_code: string,
  contractor_name: string,
  site_name: string,
  site_address: string,
  phone: string,
  remarks: string,
): SeedContract => ({ contract_code, contractor_name, site_name, site_address, phone, remarks });

/** 契約(6 件)。名称・住所・電話番号はすべて架空(電話は 000 始まり)。 */
export const SEED_CONTRACTS: readonly SeedContract[] = [
  contract(
    'K001',
    '架空開発株式会社',
    '架空中央倉庫新築工事',
    '架空県架空市港町5-6-7',
    '000-777-8888',
    '',
  ),
  contract(
    'K002',
    '見本工務店',
    '見本橋梁補修工事',
    '架空県見本町大字見本45',
    '000-333-4444',
    '午前のみ受入',
  ),
  contract('K003', '試験土木株式会社', '試験川護岸工事', '架空県試験市川端7-8', '000-555-6666', ''),
  contract(
    'K004',
    '架空建設株式会社',
    '架空小学校体育館改築工事',
    '架空県架空市緑町2-3-4',
    '000-222-1111',
    'ポンプ車打設',
  ),
  contract(
    'K005',
    '見本ハウス株式会社',
    '見本町集合住宅新築工事',
    '架空県見本町本郷12-1',
    '000-444-9999',
    '',
  ),
  contract(
    'K006',
    '試験設備工業株式会社',
    '試験市浄水場機械基礎工事',
    '架空県試験市水口3-21',
    '000-666-2222',
    '場内速度10km/h',
  ),
];

/** 容積割増の初期値(全配合)。 */
const VOLUME_FACTOR_DEFAULT = '1.015';

const mix = (
  mix_no: string,
  nominal_name: string,
  nominal_strength: number,
  slump_cm: number,
  max_aggregate_mm: number,
  cement_type: string,
  fine_aggregate_ratio: string,
): SeedMix => ({
  mix_no,
  nominal_name,
  nominal_strength,
  slump_cm,
  max_aggregate_mm,
  cement_type,
  volume_factor: VOLUME_FACTOR_DEFAULT,
  remarks: '',
  fine_aggregate_ratio,
});

/** 配合(5 件)。 */
export const SEED_MIXES: readonly SeedMix[] = [
  mix('A04163', '普通 21-15-20 N', 21, 15, 20, '普通ポルトランドセメント', '47.0'),
  mix('A05301', '普通 30-15-20 N', 30, 15, 20, '普通ポルトランドセメント', '44.5'),
  mix('B02418', '早強 24-12-20 H', 24, 12, 20, '早強ポルトランドセメント', '46.0'),
  mix('A02418', '普通 24-18-20 N', 24, 18, 20, '普通ポルトランドセメント', '47.5'),
  mix('A01808', '普通 18-8-20 N', 18, 8, 20, '普通ポルトランドセメント', '46.5'),
];

const amount = (
  mix_no: string,
  bin_no: number,
  input_amount: string | null,
  unit_amount: string,
  blend_ratio: string | null,
): SeedMixBinAmount => ({ mix_no, bin_no, input_amount, unit_amount, blend_ratio });

/**
 * 配合表単位量(39 行)。比率のある区分は先頭ビンに材料の合計(input_amount)を入れ、比率で分けた結果が unit_amount。
 * 比率のない区分は、ビンごとの単位量をそのまま写している。
 */
export const SEED_MIX_BIN_AMOUNTS: readonly SeedMixBinAmount[] = [
  // A04163: 細骨材 S1・S2・S3(比率 40・35・25)、粗骨材 G1・G2(比率 55・45)
  amount('A04163', 8, '302', '302', null),
  amount('A04163', 7, '172.0', '172.0', null),
  amount('A04163', 4, '843', '337', '40'),
  amount('A04163', 5, null, '295', '35'),
  amount('A04163', 6, null, '211', '25'),
  amount('A04163', 1, '984', '541', '55'),
  amount('A04163', 2, null, '443', '45'),
  amount('A04163', 11, '3.02', '3.02', null),
  amount('A04163', 12, '1.51', '1.51', null),

  // A05301: 細骨材 S1・S3(比率 60・40)、粗骨材 G1 だけ(比率なし)
  amount('A05301', 8, '360', '360', null),
  amount('A05301', 7, '171.5', '171.5', null),
  amount('A05301', 4, '840', '504', '60'),
  amount('A05301', 6, null, '336', '40'),
  amount('A05301', 1, '940', '940', null),
  amount('A05301', 11, '3.24', '3.24', null),
  amount('A05301', 12, '2.16', '2.16', null),

  // B02418: 細骨材 S1・S2(比率 55・45)、粗骨材 G2 だけ(比率なし)、混和材 F1
  amount('B02418', 8, '380', '380', null),
  amount('B02418', 9, '30', '30', null),
  amount('B02418', 7, '175.0', '175.0', null),
  amount('B02418', 4, '780', '429', '55'),
  amount('B02418', 5, null, '351', '45'),
  amount('B02418', 2, '960', '960', null),
  amount('B02418', 11, '3.80', '3.80', null),

  // A02418: 細骨材 S1・S2・S3、粗骨材 G1・G3(どちらも比率なし。ビンごとに手入力)
  amount('A02418', 8, '330', '330', null),
  amount('A02418', 7, '180.5', '180.5', null),
  amount('A02418', 4, '330', '330', null),
  amount('A02418', 5, '290', '290', null),
  amount('A02418', 6, '200', '200', null),
  amount('A02418', 1, '600', '600', null),
  amount('A02418', 3, '320', '320', null),
  amount('A02418', 11, '3.30', '3.30', null),
  amount('A02418', 12, '1.65', '1.65', null),

  // A01808: 細骨材 S2・S3(比率なし。手入力)、粗骨材 G2・G3(比率 60・40)
  amount('A01808', 8, '270', '270', null),
  amount('A01808', 7, '165.0', '165.0', null),
  amount('A01808', 5, '500', '500', null),
  amount('A01808', 6, '380', '380', null),
  amount('A01808', 2, '1010', '606', '60'),
  amount('A01808', 3, null, '404', '40'),
  amount('A01808', 11, '2.70', '2.70', null),
];
