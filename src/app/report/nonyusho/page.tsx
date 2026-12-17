import { reportMessages } from '@/domain/report/messages';
import { getDb } from '@/server/db/connection';
import { prepareNonyusho } from '@/server/report/nonyusho-report';
import { PdfPreview } from '@/ui/report/PdfPreview';

// DB を読むため、ビルド時に静的化しない。読み取りのみ(画面を開いてもデータは変わらない)。
export const dynamic = 'force-dynamic';

interface NonyushoPageProps {
  readonly searchParams: Promise<{ ticket?: string | string[] }>;
}

const TICKETS_PATH = '/shukka/tickets';
const PDF_API_PATH = '/api/report/nonyusho';

function Page({ children }: { readonly children: React.ReactNode }) {
  return (
    <main>
      <h1>納入書</h1>
      {children}
    </main>
  );
}

function Message({ text }: { readonly text: string }) {
  return (
    <>
      <p>{text}</p>
      <a href={TICKETS_PATH}>{reportMessages.backToTickets}</a>
    </>
  );
}

/**
 * 納入書のプレビュー画面(要件 2.2、2.4)。
 * ticket は検証(prepareNonyusho)を通ったものだけを URL に使い、ほかのクエリは引き継がない。
 */
export default async function NonyushoPage({ searchParams }: NonyushoPageProps) {
  const { ticket: rawTicket } = await searchParams;
  const ticket =
    typeof rawTicket === 'string' || rawTicket === undefined ? rawTicket : rawTicket[0];
  const outcome = prepareNonyusho(getDb(), ticket);

  if (outcome.kind === 'invalidKey') {
    return (
      <Page>
        <Message text={reportMessages.invalidTicketKey} />
      </Page>
    );
  }
  if (outcome.kind === 'notFound') {
    return (
      <Page>
        <Message text={reportMessages.nonyushoNotFound} />
      </Page>
    );
  }

  // ok のときは ticket が文字列であることが検証済み
  const pdfSrc = `${PDF_API_PATH}?ticket=${encodeURIComponent(ticket ?? '')}`;
  return (
    <Page>
      <PdfPreview
        pdfSrc={pdfSrc}
        downloadHref={`${pdfSrc}&download=1`}
        fileName={outcome.fileName}
        skipped={[]}
        warnings={[]}
        backHref={TICKETS_PATH}
        backLabel={reportMessages.backToTickets}
      />
    </Page>
  );
}
