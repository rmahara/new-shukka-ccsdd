import PDFDocument from 'pdfkit';
import {
  uToPt,
  type Align,
  type LineCommand,
  type PageDrawing,
  type RectCommand,
  type TextCommand,
} from '@/domain/report/draw';
import { loadFonts, type FontSet } from './font-files';

export interface PdfInfo {
  readonly title: string;
}

const REGULAR = 'regular';
const BOLD = 'bold';
/** 現行(.NET)の DashPattern {2, 2} = 線幅の 2 倍の線と空き。pdfkit の dash は pt 単位 */
const DASH_RATIO = 2;

function drawText(doc: PDFKit.PDFDocument, command: TextCommand): void {
  doc.font(command.bold ? BOLD : REGULAR).fontSize(command.fontSize);
  // pdfkit は y を行の上端として扱う。行の高さ(ascent + descent。BIZ UDGothic は 1.0em)を
  // 枠の縦中央に置く: 縦位置 = 枠の上端 + (枠の高さ − 行の高さ) / 2
  const frameHeight = uToPt(command.height);
  const top = uToPt(command.y) + (frameHeight - doc.currentLineHeight()) / 2;
  // width を渡すと pdfkit は lineBreak: false でも枠の幅で折り返す(実測)。そのため width は渡さず、
  // 文字列の幅から x を求めて left / center / right を実現する。はみ出してもクリップしない
  const frameWidth = uToPt(command.width);
  const textWidth = doc.widthOfString(command.text);
  const left = uToPt(command.x) + alignOffset(command.align, frameWidth, textWidth);
  doc.text(command.text, left, top, { lineBreak: false });
}

function alignOffset(align: Align, frameWidth: number, textWidth: number): number {
  if (align === 'center') return (frameWidth - textWidth) / 2;
  if (align === 'right') return frameWidth - textWidth;
  return 0;
}

function drawLine(doc: PDFKit.PDFDocument, command: LineCommand): void {
  const widthPt = uToPt(command.lineWidth);
  doc.lineWidth(widthPt);
  if (command.dashed) {
    doc.dash(widthPt * DASH_RATIO, { space: widthPt * DASH_RATIO });
  }
  doc
    .moveTo(uToPt(command.x1), uToPt(command.y1))
    .lineTo(uToPt(command.x2), uToPt(command.y2))
    .stroke();
  if (command.dashed) doc.undash();
}

function drawRect(doc: PDFKit.PDFDocument, command: RectCommand): void {
  doc
    .lineWidth(uToPt(command.lineWidth))
    .rect(uToPt(command.x), uToPt(command.y), uToPt(command.width), uToPt(command.height))
    .stroke();
}

function drawPage(doc: PDFKit.PDFDocument, page: PageDrawing): void {
  doc.addPage({ size: [uToPt(page.widthU), uToPt(page.heightU)], margin: 0 });
  for (const command of page.commands) {
    if (command.kind === 'text') drawText(doc, command);
    else if (command.kind === 'line') drawLine(doc, command);
    else drawRect(doc, command);
  }
}

function collect(doc: PDFKit.PDFDocument, build: () => void): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      build();
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * PageDrawing[] を 1 つの PDF にする。ページの大きさは各 PageDrawing の widthU/heightU を pt に直した値。
 * 失敗(フォントが読めない・描画の例外)は握りつぶさず reject にする。ログは呼び出し側。
 * fonts は差し替え用(省略時は同梱フォントのプロセス内キャッシュ)。
 */
export async function renderPdf(
  pages: readonly PageDrawing[],
  info: PdfInfo,
  fonts: () => FontSet = loadFonts,
): Promise<Buffer> {
  if (pages.length === 0) throw new Error('PDF にするページがありません');
  const fontSet = fonts();
  // font にバッファを渡して、標準フォント(Helvetica)を一切読み込ませない
  const doc = new PDFDocument({
    autoFirstPage: false,
    margin: 0,
    compress: true,
    // 実行時は Buffer を受け付けるが、@types/pdfkit は string のみ。標準フォントを読ませないために渡す
    font: fontSet.regular as unknown as string,
    info: { Title: info.title },
  });
  doc.registerFont(REGULAR, fontSet.regular);
  doc.registerFont(BOLD, fontSet.bold);
  return collect(doc, () => {
    for (const page of pages) drawPage(doc, page);
  });
}
