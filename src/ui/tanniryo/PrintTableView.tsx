import type {
  PrintBlock,
  PrintBlockKind,
  PrintCell,
  PrintHeader,
  PrintRow,
  PrintTable,
} from '@/domain/tanniryo/types';
import styles from './PrintTableView.module.css';

export interface PrintTableViewProps {
  /** 1 伝票ぶんの印字行の表。警告・全体の合否は ResultView が出すので、ここでは使わない。 */
  readonly table: PrintTable;
}

const BLOCK_TITLES: Readonly<Record<PrintBlockKind, string>> = {
  forward: '順算',
  judge: '判定',
  backward: '逆算',
};

/** 行の左 2 列(項目・単位)。 */
const LEADING_COLUMNS = 2;

const FAILED_ATTRIBUTE = { 'data-failed': 'true' } as const;

/** ヘッダの項目名と値の組(バッチごとの計量時刻を除く)。 */
function headerItems(header: PrintHeader): readonly (readonly [string, string])[] {
  return [
    ['出荷日付', header.shipDate],
    ['出荷No-枝番', header.shipNoBranch],
    ['伝票No', header.ticketNo],
    ['施工者名', header.contractorName],
    ['現場名', header.siteName],
    ['呼び方', header.callName],
    ['車番', header.vehicleNo],
    ['製造量', header.producedQuantity],
    ['容積割増', header.volumeFactor],
    ['配合番号', header.mixNo],
    ['発時刻', header.departureTime],
    ...header.batchTimes.map((b) => [`計量時刻 バッチ${b.batchNo}`, b.weighTime] as const),
  ];
}

function HeaderView({ header }: { readonly header: PrintHeader }) {
  return (
    <dl className={styles.header}>
      {headerItems(header).map(([label, value]) => (
        <div key={label} className={styles.headerItem}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 材料名とビン記号の 2 段の列見出し。左の 2 列は 2 段にまたがる。 */
function ColumnHeadings({ columns }: Pick<PrintTable, 'columns'>) {
  return (
    <thead>
      <tr>
        <th scope="col" rowSpan={2}>
          項目
        </th>
        <th scope="col" rowSpan={2}>
          単位
        </th>
        {columns.map((c) => (
          <th key={c.index} scope="col" className={styles.columnHeading}>
            {c.heading}
          </th>
        ))}
      </tr>
      <tr>
        {columns.map((c) => (
          <th key={c.index} scope="col" className={styles.columnHeading}>
            {c.symbol}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** 行の見出し。バッチごとの行はバッチ番号を含める。 */
const rowTitle = (row: PrintRow): string =>
  row.batchNo === null ? row.title : `${row.title} バッチ${row.batchNo}`;

/** 結合された側(covered)は出さない。不合格は文字と枠線で示す。 */
function ValueCell({ cell }: { readonly cell: PrintCell }) {
  if (cell.covered) return null;
  return (
    <td
      colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
      className={cell.failed ? `${styles.value} ${styles.failed}` : styles.value}
      {...(cell.failed ? FAILED_ATTRIBUTE : {})}
    >
      {cell.text}
    </td>
  );
}

function RowView({ row }: { readonly row: PrintRow }) {
  return (
    <tr>
      <th scope="row" className={styles.rowTitle}>
        {rowTitle(row)}
      </th>
      <td className={styles.unit}>{row.unit}</td>
      {row.cells.map((cell, position) => (
        <ValueCell key={position} cell={cell} />
      ))}
    </tr>
  );
}

function BlockView({ block, columnCount }: { readonly block: PrintBlock; columnCount: number }) {
  return (
    <tbody data-block={block.kind}>
      <tr>
        <th scope="rowgroup" colSpan={LEADING_COLUMNS + columnCount} className={styles.blockTitle}>
          {BLOCK_TITLES[block.kind]}
        </th>
      </tr>
      {block.rows.map((row) => (
        <RowView key={`${row.id}-${row.batchNo ?? '-'}`} row={row} />
      ))}
    </tbody>
  );
}

/**
 * 1 伝票ぶんの印字行の表(10.8、11.1、11.3)。状態を持たない Server Component。
 * 結合セルは colSpan、結合された側は出さない。不合格のセルは「不合格」の文字と枠線で示す。
 * 横に長いので、表はキーボードでもスクロールできる領域に入れる。
 */
export function PrintTableView({ table }: PrintTableViewProps) {
  const { header, columns, blocks } = table;
  return (
    <div>
      <HeaderView header={header} />
      <div
        className={styles.scroll}
        role="region"
        tabIndex={0}
        aria-label="印字行の表(横にスクロールできます)"
      >
        <table className={styles.table}>
          <caption className={styles.caption}>
            単位量計量印字記録 出荷No-枝番 {header.shipNoBranch} 伝票No {header.ticketNo}
          </caption>
          <ColumnHeadings columns={columns} />
          {blocks.map((block) => (
            <BlockView key={block.kind} block={block} columnCount={columns.length} />
          ))}
        </table>
      </div>
    </div>
  );
}
