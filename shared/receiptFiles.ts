/**
 * What a receipt file may be, and how one is answered and shown, in both runtimes: the Worker's
 * receipt routes and restore (worker/src/routes/receipts.ts, worker/src/backup.ts), and
 * local-first's handlers and restore (frontend/src/core/storage).
 *
 * A receipt is a photo or a PDF: the five types upload takes. A file of any other type is answered
 * as a download (application/octet-stream, attachment) and never shown, and every answer carries
 * nosniff and a sandbox policy, so no receipt file runs as a page of the app's origin, whatever its
 * bytes or the type a backup gave it.
 */

export const RECEIPT_ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
] as const;

export type ReceiptType = (typeof RECEIPT_ALLOWED_TYPES)[number];

/** The type a receipt file of no allowed type is answered and kept as. */
export const RECEIPT_DOWNLOAD_TYPE = 'application/octet-stream';

/** The longest file name kept, in characters. */
export const RECEIPT_NAME_MAX = 120;

const ALLOWED = new Set<string>(RECEIPT_ALLOWED_TYPES);

/** `value` as one of the allowed types, its case and parameters aside; else null. */
export function allowedReceiptType(value: unknown): ReceiptType | null {
  if (typeof value !== 'string') return null;
  const type = value.split(';')[0]!.trim().toLowerCase();
  return ALLOWED.has(type) ? (type as ReceiptType) : null;
}

const startsWith = (bytes: Uint8Array, at: number, signature: readonly number[]) =>
  bytes.length >= at + signature.length && signature.every((byte, i) => bytes[at + i] === byte);
const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
const PDF_MARK = ascii('%PDF-');
/** A PDF reader finds the header within the file's first 1024 bytes. */
const PDF_HEADER_WINDOW = 1024;

/** The allowed type `bytes` are, read from their first bytes; null when they are none of them. */
export function receiptTypeOfBytes(bytes: Uint8Array): ReceiptType | null {
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, 0, ascii('GIF87a')) || startsWith(bytes, 0, ascii('GIF89a'))) {
    return 'image/gif';
  }
  if (startsWith(bytes, 0, ascii('RIFF')) && startsWith(bytes, 8, ascii('WEBP'))) {
    return 'image/webp';
  }
  const window = Math.min(bytes.length, PDF_HEADER_WINDOW);
  for (let at = 0; at + PDF_MARK.length <= window; at++) {
    if (startsWith(bytes, at, PDF_MARK)) return 'application/pdf';
  }
  return null;
}

/** The extension a stored file of `type` is named with. */
export function receiptExtension(type: ReceiptType | null): string {
  switch (type) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    case 'application/pdf':
      return 'pdf';
    default:
      return 'bin';
  }
}

/** How a receipt is shown: a photo, a PDF, or offered as a download. */
export type ReceiptPreview = 'image' | 'pdf' | 'download';

export function receiptPreview(type: unknown): ReceiptPreview {
  const allowed = allowedReceiptType(type);
  if (allowed === 'application/pdf') return 'pdf';
  return allowed === null ? 'download' : 'image';
}

/**
 * Control characters, the line and paragraph separators, and the marks that reverse text, which
 * can make "receipt<U+202E>fdp.exe" read as "receiptexe.pdf".
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069"]/g;

/**
 * A receipt's file name as it is kept, answered and shown: its last path segment, with no control
 * or text-reversing characters, no double quotes, no leading dots, at most RECEIPT_NAME_MAX
 * characters. `fallback` when nothing is left.
 */
export function safeReceiptName(value: unknown, fallback = 'receipt'): string {
  if (typeof value !== 'string') return fallback;
  const segment = value.split(/[/\\]/).pop() ?? '';
  const cleaned = segment.replace(UNSAFE_CHARS, '').trim().replace(/^\.+/, '').trim();
  const name = Array.from(cleaned).slice(0, RECEIPT_NAME_MAX).join('').trim();
  return name === '' ? fallback : name;
}

/** RFC 5987's attr-char: what encodeURIComponent leaves alone, less ' ( ) and *. */
const rfc5987 = (value: string) =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );

/**
 * A Content-Disposition naming `name` (RFC 6266): `filename` with an ASCII stand-in for clients
 * that read only that, and `filename*` with the name itself, UTF-8 and percent-encoded.
 */
export function receiptContentDisposition(
  disposition: 'inline' | 'attachment',
  name: unknown
): string {
  const safe = safeReceiptName(name);
  // Printable ASCII but the quote, the backslash and %, which some clients percent-decode.
  const standIn = safe.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  return `${disposition}; filename="${standIn}"; filename*=UTF-8''${rfc5987(safe)}`;
}

/** The headers every answer of a receipt's file carries, for a file kept as `type`. */
export function receiptFileHeaders(type: unknown, name: unknown): Record<string, string> {
  const allowed = allowedReceiptType(type);
  return {
    'Content-Type': allowed ?? RECEIPT_DOWNLOAD_TYPE,
    'Content-Disposition': receiptContentDisposition(allowed ? 'inline' : 'attachment', name),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
  };
}
