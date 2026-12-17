import { reportMessages } from '@/domain/report/messages';
import styles from './PdfPreview.module.css';

/** 載せなかった伝票。位置の文言と理由。 */
export interface PdfPreviewSkipped {
  readonly label: string;
  readonly reason: string;
}

/** 警告のある伝票。位置の文言と警告の文言(ビンが分かる形)。 */
export interface PdfPreviewWarning {
  readonly label: string;
  readonly lines: readonly string[];
}

export interface PdfPreviewProps {
  /** iframe に表示する PDF の URL(inline)。 */
  readonly pdfSrc: string;
  /** ダウンロードの URL(attachment)。 */
  readonly downloadHref: string;
  /** PDF のファイル名。iframe の title に使う。 */
  readonly fileName: string;
  readonly skipped: readonly PdfPreviewSkipped[];
  readonly warnings: readonly PdfPreviewWarning[];
  readonly backHref: string;
  readonly backLabel: string;
}

function SkippedList({ skipped }: { readonly skipped: readonly PdfPreviewSkipped[] }) {
  if (skipped.length === 0) return null;
  return (
    <section className={styles.notice}>
      <h2 className={styles.noticeHeading}>{reportMessages.skippedHeading}</h2>
      <ul className={styles.skipped}>
        {skipped.map((item, position) => (
          <li key={position}>
            <span className={styles.label}>{item.label}</span>
            <span className={styles.reason}>{item.reason}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WarningList({ warnings }: { readonly warnings: readonly PdfPreviewWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <section className={styles.notice}>
      <h2 className={styles.noticeHeading}>{reportMessages.warningHeading}</h2>
      <ul className={styles.warnings} aria-label={reportMessages.warningHeading}>
        {warnings.map((item, position) => (
          <li key={position}>
            <span className={styles.label}>{item.label}</span>
            <ul className={styles.lines}>
              {item.lines.map((line, linePosition) => (
                <li key={linePosition}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * PDF の表示部品(要件 1.7、1.8、1.10、3.9)。状態を持たない Server Component。
 * 印刷はブラウザ内蔵のビューアに任せ、印刷の操作は持たない。
 * 呼び出し側のページに h1 がある前提で、見出しは h2 から始める。
 */
export function PdfPreview({
  pdfSrc,
  downloadHref,
  fileName,
  skipped,
  warnings,
  backHref,
  backLabel,
}: PdfPreviewProps) {
  return (
    <div className={styles.preview}>
      <div className={styles.actions}>
        <a href={downloadHref} className={styles.link}>
          {reportMessages.downloadLink}
        </a>
        <a href={backHref} className={styles.link}>
          {backLabel}
        </a>
      </div>
      <SkippedList skipped={skipped} />
      <WarningList warnings={warnings} />
      <iframe src={pdfSrc} title={fileName} className={styles.frame} />
    </div>
  );
}
