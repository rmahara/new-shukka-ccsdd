-- 初回マイグレーション(1/2): マスタ系テーブル
-- 全テーブル STRICT。小数は TEXT で保存する(例 '3.30')。数値の比較・並べ替えは CAST(col AS NUMERIC) を使う。
-- 親の削除は外部キーで制限する(ON DELETE を指定しない。カスケードしない)。
-- 現行(M_KEIYAKU / M_HAIGO / M_BIN / M_HAIGO_TANNI / M_SETTEI)の NOT NULL / 既定値に合わせる。

-- 契約マスタ(M_KEIYAKU)
CREATE TABLE contracts (
  contract_code   TEXT NOT NULL PRIMARY KEY,
  contractor_name TEXT,
  site_name       TEXT,
  site_address    TEXT,
  phone           TEXT,
  remarks         TEXT
) STRICT;

-- 配合マスタ(M_HAIGO)
CREATE TABLE mixes (
  mix_no               TEXT NOT NULL PRIMARY KEY,
  nominal_name         TEXT,
  nominal_strength     INTEGER,
  slump_cm             INTEGER,
  max_aggregate_mm     INTEGER,
  cement_type          TEXT,
  volume_factor        TEXT,
  remarks              TEXT,
  fine_aggregate_ratio TEXT
) STRICT;

-- 計量ビン(M_BIN)
CREATE TABLE bins (
  bin_no         INTEGER NOT NULL PRIMARY KEY,
  material_kind  INTEGER NOT NULL,
  material_name  TEXT,
  weigh_decimals INTEGER NOT NULL DEFAULT 0,
  is_active      INTEGER NOT NULL DEFAULT 1,
  bin_symbol     TEXT
) STRICT;

-- 配合表単位量(M_HAIGO_TANNI)
CREATE TABLE mix_bin_amounts (
  mix_no       TEXT    NOT NULL REFERENCES mixes (mix_no),
  bin_no       INTEGER NOT NULL REFERENCES bins (bin_no),
  input_amount TEXT,
  unit_amount  TEXT,
  blend_ratio  TEXT,
  PRIMARY KEY (mix_no, bin_no)
) STRICT;

-- 設定(M_SETTEI)
CREATE TABLE settings (
  setting_key   TEXT NOT NULL PRIMARY KEY,
  setting_value TEXT,
  remarks       TEXT
) STRICT;
