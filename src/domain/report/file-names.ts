const REPLACEMENT = '_';
const INVALID_FILE_NAME_CHARS = new Set(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);
const DEL_CODE = 0x7f;
const LAST_CONTROL_CODE = 0x1f;
const PDF_EXTENSION = '.pdf';
const PDF_EXTENSION_PATTERN = /\.pdf$/i;

function isControlCode(code: number): boolean {
  return code <= LAST_CONTROL_CODE || code === DEL_CODE;
}

/** ファイル名に使えない文字(\ / : * ? " < > | と制御文字)を '_' に置き換える。 */
export function sanitizeFileNamePart(value: string): string {
  let result = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    result += INVALID_FILE_NAME_CHARS.has(char) || isControlCode(code) ? REPLACEMENT : char;
  }
  return result;
}

/** 拡張子 .pdf を常に付ける(すでに .pdf で終わるものは重ねない)。 */
export function withPdfExtension(name: string): string {
  return PDF_EXTENSION_PATTERN.test(name) ? name : `${name}${PDF_EXTENSION}`;
}

function joinParts(parts: readonly string[]): string {
  return withPdfExtension(parts.map(sanitizeFileNamePart).join('_'));
}

export function tanniryoFileName(shipDateFrom: string, shipDateTo: string): string {
  return joinParts(['単位量計量印字記録', shipDateFrom, shipDateTo]);
}

export function nonyushoFileName(shipDate: string, shipNoText: string, ticketSeq: number): string {
  return joinParts(['納入書', shipDate, shipNoText, String(ticketSeq)]);
}

/** ASCII 以外(U+0080 以上。対になっていないサロゲートも含む)を '_' にする。 */
function toAsciiFallback(fileName: string): string {
  return sanitizeFileNamePart(fileName).replace(/[\u{80}-\u{10FFFF}]/gu, REPLACEMENT);
}

/** RFC 5987 の属性文字以外をパーセントエンコードする。 */
function encodeRfc5987(value: string): string {
  // 対になっていないサロゲートは encodeURIComponent が例外にするため U+FFFD にする
  const wellFormed = value.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    '�',
  );
  return encodeURIComponent(wellFormed).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** filename="ASCII 代替" と filename*=UTF-8''… を併記する。disposition は inline | attachment。 */
export function contentDisposition(fileName: string, disposition: 'inline' | 'attachment'): string {
  return `${disposition}; filename="${toAsciiFallback(fileName)}"; filename*=UTF-8''${encodeRfc5987(fileName)}`;
}
