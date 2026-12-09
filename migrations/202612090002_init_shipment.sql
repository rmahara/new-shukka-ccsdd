-- 初回マイグレーション(2/2): 出荷系テーブル
-- 全テーブル STRICT。小数は TEXT で保存する(例 '3.30')。数値の比較・並べ替えは CAST(col AS NUMERIC) を使う。
-- 日付は yyyy-MM-dd(実在する月日まで date() で検査)、時刻は HH:mm(00:00〜23:59 の時分の範囲まで)を CHECK で守る。
-- 予定の契約・配合の必須はアプリ検証が担う(UNIQUE は NULL を弾かない)。
-- 親の削除は外部キーで制限する(ON DELETE を指定しない。カスケードしない)。
-- 現行(T_YOTEI / T_YOTEI_SHIJI / T_JISSEKI / T_DOKAJU)に合わせ、NOT NULL は主キーの列のみ。

-- 出荷予定(T_YOTEI)。同日・同契約・同配合は 1 件だけ。
CREATE TABLE shipment_plans (
  ship_date        TEXT    NOT NULL CHECK (ship_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(ship_date) IS ship_date),
  ship_no          INTEGER NOT NULL,
  branch_no        INTEGER NOT NULL,
  contract_code    TEXT REFERENCES contracts (contract_code),
  mix_no           TEXT REFERENCES mixes (mix_no),
  planned_quantity TEXT,
  start_time       TEXT CHECK (start_time IS NULL OR start_time GLOB '[01][0-9]:[0-5][0-9]' OR start_time GLOB '2[0-3]:[0-5][0-9]'),
  remarks          TEXT,
  PRIMARY KEY (ship_date, ship_no, branch_no),
  UNIQUE (ship_date, contract_code, mix_no)
) STRICT;

-- 出荷指示配合値(T_YOTEI_SHIJI)
CREATE TABLE plan_instructed_amounts (
  ship_date         TEXT    NOT NULL CHECK (ship_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(ship_date) IS ship_date),
  ship_no           INTEGER NOT NULL,
  branch_no         INTEGER NOT NULL,
  bin_no            INTEGER NOT NULL REFERENCES bins (bin_no),
  instructed_amount TEXT,
  PRIMARY KEY (ship_date, ship_no, branch_no, bin_no),
  FOREIGN KEY (ship_date, ship_no, branch_no)
    REFERENCES shipment_plans (ship_date, ship_no, branch_no)
) STRICT;

-- 出荷実績=伝票(T_JISSEKI)
CREATE TABLE shipment_tickets (
  ship_date         TEXT    NOT NULL CHECK (ship_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(ship_date) IS ship_date),
  ship_no           INTEGER NOT NULL,
  branch_no         INTEGER NOT NULL,
  ticket_seq        INTEGER NOT NULL,
  contract_code     TEXT REFERENCES contracts (contract_code),
  mix_no            TEXT REFERENCES mixes (mix_no),
  vehicle_no        TEXT,
  produced_quantity TEXT,
  departure_time    TEXT CHECK (departure_time IS NULL OR departure_time GLOB '[01][0-9]:[0-5][0-9]' OR departure_time GLOB '2[0-3]:[0-5][0-9]'),
  daily_ticket_seq  INTEGER,
  PRIMARY KEY (ship_date, ship_no, branch_no, ticket_seq),
  FOREIGN KEY (ship_date, ship_no, branch_no)
    REFERENCES shipment_plans (ship_date, ship_no, branch_no)
) STRICT;

-- 動荷重(T_DOKAJU)。1 バッチ x 1 ビン = 1 行。
CREATE TABLE batch_records (
  ship_date          TEXT    NOT NULL CHECK (ship_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(ship_date) IS ship_date),
  ship_no            INTEGER NOT NULL,
  branch_no          INTEGER NOT NULL,
  ticket_seq         INTEGER NOT NULL,
  batch_no           INTEGER NOT NULL,
  bin_no             INTEGER NOT NULL REFERENCES bins (bin_no),
  daily_batch_seq    INTEGER,
  weigh_time         TEXT CHECK (weigh_time IS NULL OR weigh_time GLOB '[01][0-9]:[0-5][0-9]' OR weigh_time GLOB '2[0-3]:[0-5][0-9]'),
  batch_volume       TEXT,
  set_value          TEXT,
  measured_value     TEXT,
  surface_water_rate TEXT,
  PRIMARY KEY (ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no),
  FOREIGN KEY (ship_date, ship_no, branch_no, ticket_seq)
    REFERENCES shipment_tickets (ship_date, ship_no, branch_no, ticket_seq)
) STRICT;
