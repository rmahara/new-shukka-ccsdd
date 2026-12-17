import { MATERIAL_KINDS } from '@/domain/master/material-kind';
import { formatPlanNo } from '@/domain/shukka/keys';
import { conditionToSearchParams } from '@/domain/tanniryo/condition';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { warningLines } from '@/domain/tanniryo/print-table';
import type {
  BuildResult,
  TanniryoCondition,
  TicketHeader,
  TicketResultEntry,
  TicketVerdict,
} from '@/domain/tanniryo/types';
import { PrintTableView } from './PrintTableView';
import styles from './ResultView.module.css';

export interface ResultViewProps {
  /** 結果の計算に使った条件(要約の表示用)。 */
  readonly condition: TanniryoCondition;
  readonly result: BuildResult;
}

const VERDICT_TEXT: Readonly<Record<TicketVerdict, string>> = {
  fail: '不合格あり',
  pass: 'すべて合格',
  none: '判定なし',
};

const UNSPECIFIED = '指定なし';

const PDF_LINK_TEXT = 'PDF を出力';
const PDF_PREVIEW_PATH = '/report/tanniryo/pdf';

/** 結果の計算に使った条件と同じ条件で、PDF のプレビュー画面を開くリンク(要件 1.1)。 */
function PdfLink({ condition }: { readonly condition: TanniryoCondition }) {
  const href = `${PDF_PREVIEW_PATH}?${conditionToSearchParams(condition).toString()}`;
  return (
    <a href={href} className={styles.pdfLink}>
      {PDF_LINK_TEXT}
    </a>
  );
}

/** 「開始 〜 終了」の表示。両方空なら「指定なし」。 */
function rangeText(from: string, to: string): string {
  return from === '' && to === '' ? UNSPECIFIED : `${from} 〜 ${to}`.trim();
}

function summaryItems(condition: TanniryoCondition): readonly (readonly [string, string])[] {
  return [
    ['出荷日', rangeText(condition.shipDateFrom, condition.shipDateTo)],
    ['出荷No', rangeText(condition.shipNoFrom, condition.shipNoTo)],
    ...MATERIAL_KINDS.map(
      (m) => [`判定基準(${m.label})`, `${condition.kijunByKind[m.kind]} %`] as const,
    ),
    ['差の桁', `${condition.gosaDigits} 桁`],
    ['基準の印字', condition.showKijun ? '印字する' : '印字しない'],
  ];
}

/** 使った条件の要約(11.6)。 */
function ConditionSummary({ condition }: { readonly condition: TanniryoCondition }) {
  return (
    <dl className={styles.summary} aria-label="使った条件">
      {summaryItems(condition).map(([label, value]) => (
        <div key={label} className={styles.summaryItem}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 伝票の見出しの文字。出荷日・出荷No-枝番・伝票No・現場名。 */
function headingText(header: TicketHeader): string {
  const ticketNo = String(header.ticketSeq).padStart(2, '0');
  return `${header.shipDate.replaceAll('-', '/')} 出荷No-枝番 ${formatPlanNo(header)} 伝票No ${ticketNo} ${header.siteName}`.trim();
}

/** 伝票全体の合否。色だけに頼らず文字で示す。不合格は強調する。 */
function VerdictText({ verdict }: { readonly verdict: TicketVerdict }) {
  const className = verdict === 'fail' ? styles.verdictFail : styles.verdict;
  return <span className={className}>{VERDICT_TEXT[verdict]}</span>;
}

function TicketSection({ entry }: { readonly entry: TicketResultEntry }) {
  const { outcome, table } = entry;
  const verdict = table?.verdict ?? (outcome.kind === 'calculated' ? outcome.result.verdict : null);
  return (
    <section className={styles.ticket}>
      <h3 className={styles.ticketHeading}>
        <span>{headingText(outcome.header)}</span>
        {verdict === null ? null : <VerdictText verdict={verdict} />}
      </h3>
      {outcome.kind === 'failed' ? <p className={styles.failedReason}>{outcome.reason}</p> : null}
      {table !== null && table.warnings.length > 0 ? (
        <ul className={styles.warnings} aria-label="警告">
          {warningLines(table).map((line, position) => (
            <li key={position}>{line}</li>
          ))}
        </ul>
      ) : null}
      {table === null ? null : <PrintTableView table={table} />}
    </section>
  );
}

/**
 * 単位量計算の結果の確認表示(3.4、3.5、11.1、11.2、11.4〜11.6)。状態を持たない Server Component。
 * 該当なしのときは文言だけを出す。計算できない伝票は理由を出し、他の伝票は続けて表示する。
 */
export function ResultView({ condition, result }: ResultViewProps) {
  if (result.kind === 'empty') {
    return <p className={styles.empty}>{tanniryoMessages.noTickets}</p>;
  }
  return (
    <div className={styles.result}>
      <h2>結果</h2>
      <PdfLink condition={condition} />
      <ConditionSummary condition={condition} />
      <p className={styles.count}>対象の伝票数: {result.tickets.length} 件</p>
      {result.tickets.map((entry) => (
        <TicketSection
          key={`${entry.outcome.header.shipDate}-${formatPlanNo(entry.outcome.header)}-${entry.outcome.header.ticketSeq}`}
          entry={entry}
        />
      ))}
    </div>
  );
}
