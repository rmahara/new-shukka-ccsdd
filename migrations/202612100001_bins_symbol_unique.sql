-- ビン記号の大文字小文字を区別しない一意制約(master-data 要件 3.4)
-- NULL のビン記号は対象外(複数登録できる)。既存のテーブル・列は変更しない。
CREATE UNIQUE INDEX ux_bins_bin_symbol_nocase ON bins (lower(bin_symbol)) WHERE bin_symbol IS NOT NULL;
