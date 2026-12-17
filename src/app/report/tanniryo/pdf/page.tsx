import { reportMessages } from '@/domain/report/messages';
import type { ConditionErrors, SearchParamsInput } from '@/domain/tanniryo/condition';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { CONDITION_FIELD_KEYS } from '@/domain/tanniryo/types';
import { getDb } from '@/server/db/connection';
import {
  prepareTanniryoReport,
  type PrepareTanniryoOutcome,
  type SkippedTicket,
} from '@/server/report/tanniryo-report';
import { PdfPreview } from '@/ui/report/PdfPreview';

// DB を読むため、ビルド時に静的化しない。読み取りのみ(画面を開いてもデータは変わらない)。
export const dynamic = 'force-dynamic';

interface TanniryoPdfPageProps {
  readonly searchParams: Promise<SearchParamsInput>;
}

const SHOW_KIJUN_PARAM = 'showKijun';
// 条件として引き継ぐキー。download など、これ以外のキーは引き継がない
const CONDITION_KEYS: readonly string[] = [...CONDITION_FIELD_KEYS, SHOW_KIJUN_PARAM];

const CONDITION_PATH = '/report/tanniryo';
const PDF_API_PATH = '/api/report/tanniryo';
const DOWNLOAD_PARAM = 'download';
const DOWNLOAD_ON = '1';

/** 同名キーが重複しているときは最初の要素(parseCondition と同じ)。 */
function firstValue(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === 'string' || value === undefined ? value : value[0];
}

/** 条件のキーだけを、受け取った値のまま取り出す(エンコードは URLSearchParams が行う)。 */
function conditionQuery(params: SearchParamsInput): URLSearchParams {
  const query = new URLSearchParams();
  for (const key of CONDITION_KEYS) {
    const value = firstValue(params[key]);
    if (value !== undefined) query.set(key, value);
  }
  return query;
}

function withQuery(path: string, query: URLSearchParams): string {
  const text = query.toString();
  return text === '' ? path : `${path}?${text}`;
}

function Page({ children }: { readonly children: React.ReactNode }) {
  return (
    <main>
      <h1>単位量計量印字記録</h1>
      {children}
    </main>
  );
}

function BackLink({ href }: { readonly href: string }) {
  return <a href={href}>{reportMessages.backToCondition}</a>;
}

function ErrorList({ errors }: { readonly errors: ConditionErrors }) {
  return (
    <ul aria-label={reportMessages.invalidCondition}>
      {Object.entries(errors).map(([key, message]) => (
        <li key={key}>{message}</li>
      ))}
    </ul>
  );
}

function SkippedReasons({ skipped }: { readonly skipped: readonly SkippedTicket[] }) {
  return (
    <ul>
      {skipped.map((item, position) => (
        <li key={position}>
          <span>{item.label}</span> <span>{item.reason}</span>
        </li>
      ))}
    </ul>
  );
}

function Message({
  outcome,
  backHref,
}: {
  readonly outcome: Exclude<PrepareTanniryoOutcome, { kind: 'ok' }>;
  readonly backHref: string;
}) {
  return (
    <>
      {outcome.kind === 'invalid' ? (
        <>
          <p>{reportMessages.invalidCondition}</p>
          <ErrorList errors={outcome.errors} />
        </>
      ) : null}
      {outcome.kind === 'empty' ? <p>{tanniryoMessages.noTickets}</p> : null}
      {outcome.kind === 'noPrintable' ? (
        <>
          <p>{reportMessages.noPrintable}</p>
          <SkippedReasons skipped={outcome.skipped} />
        </>
      ) : null}
      <BackLink href={backHref} />
    </>
  );
}

/**
 * 単位量計量印字記録のプレビュー画面(要件 1.1、1.2、1.4〜1.8、1.10)。
 * 条件の検証と準備は prepareTanniryoReport に任せ、結果に応じて表示を分ける。
 */
export default async function TanniryoPdfPage({ searchParams }: TanniryoPdfPageProps) {
  const params = await searchParams;
  const query = conditionQuery(params);
  const backHref = withQuery(CONDITION_PATH, query);
  const outcome = prepareTanniryoReport(getDb(), params);

  if (outcome.kind !== 'ok') {
    return (
      <Page>
        <Message outcome={outcome} backHref={backHref} />
      </Page>
    );
  }

  const downloadQuery = new URLSearchParams(query);
  downloadQuery.set(DOWNLOAD_PARAM, DOWNLOAD_ON);
  return (
    <Page>
      <PdfPreview
        pdfSrc={withQuery(PDF_API_PATH, query)}
        downloadHref={withQuery(PDF_API_PATH, downloadQuery)}
        fileName={outcome.fileName}
        skipped={outcome.skipped}
        warnings={outcome.warnings}
        backHref={backHref}
        backLabel={reportMessages.backToCondition}
      />
    </Page>
  );
}
