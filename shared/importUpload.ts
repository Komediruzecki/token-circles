/**
 * A file uploaded on the Import page, read the same way by the Worker and by local-first.
 *
 * `POST /api/import/upload` answers the file's header row, the rows under it as lists of cells,
 * and the workbook's sheets, so the page can go on to the mapping step and switch sheets by
 * uploading again with a `sheetName`. The Worker has answered that since it replaced the Express
 * server; local-first kept the older answer (an upload session, and each row as an object keyed by
 * its column), so the page, which reads `sheetNames`, stopped at the upload step in local-first
 * with "Cannot read properties of undefined (reading '0')" (docs/plans/2026-10-07-form-errors.md,
 * slice 4b). Now both read the file here.
 *
 * SheetJS is passed in rather than imported: the Worker bundles it, local-first loads it only when
 * a file is uploaded.
 */
import { parseImportCsv } from './importCsv';
import { IMPORT_UPLOAD_MESSAGES } from './importUpload.messages';
import type { Checked, FieldErrors } from './refusal';

/** The largest file either runtime reads in memory. */
export const IMPORT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/**
 * What an upload answers. A CSV file is one sheet, called "CSV". Every cell is text, as a pasted
 * CSV's and a Google Sheet's are: the mapping step and the import read text.
 */
export interface UploadedSheet {
  headers: string[];
  rows: string[][];
  selectedSheet: string;
  sheetNames: string[];
}

/** The part of SheetJS this reads with. */
export interface SheetReader {
  read(
    data: Uint8Array,
    options: { type: 'array'; cellDates: true }
  ): {
    SheetNames: string[];
    Sheets: Record<string, unknown>;
  };
  utils: {
    sheet_to_json<T>(sheet: never, options: { header: 1; blankrows: false; defval: string }): T[];
  };
}

/** The file as either runtime holds it once the form is read. */
export interface UploadedFile {
  name: string;
  type: string;
  size: number;
  bytes: Uint8Array;
}

/**
 * Why the file is not read at all, at `file`, with the status to answer: 400 for no file, 413 for
 * one over the size cap, which is checked before anything is parsed. Null when it can be read.
 */
export function uploadRefusal(
  file: { size: number } | null
): { status: 400 | 413; fields: FieldErrors } | null {
  if (!file) return { status: 400, fields: { file: IMPORT_UPLOAD_MESSAGES.file } };
  if (file.size > IMPORT_UPLOAD_MAX_BYTES) {
    return { status: 413, fields: { file: IMPORT_UPLOAD_MESSAGES.tooLarge } };
  }
  return null;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * A workbook cell as text. A number is written out plainly ("-900.5"), not in the cell's display
 * format, which could add a currency sign or thousands separators. A date cell is its calendar
 * day, yyyy-mm-dd: read with `cellDates`, SheetJS puts it at midnight of that day in the local
 * time zone, so the local parts are the day wherever this runs. Read as a number instead, a date
 * was its serial (46082), which neither runtime's import reads as a date.
 */
export function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return '';
    return `${cell.getFullYear()}-${pad2(cell.getMonth() + 1)}-${pad2(cell.getDate())}`;
  }
  const text = String(cell);
  // A number with three digits after the point is written with a fourth, a zero: as "7.534", it
  // reads like 7,534 with a thousands separator, which a number cell cannot have, and the import
  // would ask about it (shared/importNumber.ts). "7.5340" is the same number, and reads as one.
  if (typeof cell === 'number' && /^-?\d+\.\d{3}$/.test(text)) return `${text}0`;
  return text;
}

/**
 * Whether `bytes` are a complete zip, which a workbook saved as .xlsx is: a zip is read from the
 * end-of-central-directory record at its end (22 bytes, then a comment of up to 65535), and one
 * without it is not a whole file. Anything that does not start as a zip passes.
 */
export function isCompleteUpload(bytes: Uint8Array): boolean {
  const startsAsZip =
    bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2]! < 9 && bytes[3]! < 9;
  if (!startsAsZip) return true;
  const last = bytes.length - 22;
  for (let at = last; at >= 0 && at >= last - 0xffff; at--) {
    if (
      bytes[at] === 0x50 &&
      bytes[at + 1] === 0x4b &&
      bytes[at + 2] === 5 &&
      bytes[at + 3] === 6
    ) {
      return true;
    }
  }
  return false;
}

/** Whether the file is read as CSV text rather than as a workbook. */
export function isCsvUpload(file: { name: string; type: string }): boolean {
  return /\.csv$/i.test(file.name) || file.type === 'text/csv';
}

/** Why a file, or the sheet asked for, could not be read: the name of its sentence. */
export type NotRead = 'noSheets' | 'unreadable' | 'empty' | 'emptySheet';

/** What reading a file answers, before anything is said of it. */
export type SheetRead = { ok: true; value: UploadedSheet } | { ok: false; why: NotRead };

const refused = (why: NotRead): SheetRead => ({ ok: false, why });

/** Whether a header row has a column name in it. */
const hasHeader = (headers: string[]): boolean => headers.some((cell) => cell.trim() !== '');

/**
 * The sheet `requested` names, as its header row and the rows under it; with none named, the
 * first sheet that has a header row. A blank row is left out. Refused at `file` when the file is
 * not a complete one, a workbook has no sheets or is not a workbook at all, or the file or the
 * sheet asked for has no header row: the reason goes by its name, as the browser reads a file on a
 * thread that does not know the page's language (frontend/src/workers/uploadReader.ts).
 */
export function readSheet(xlsx: SheetReader, file: UploadedFile, requested?: string): SheetRead {
  if (isCsvUpload(file)) {
    const { headers, rows } = parseImportCsv(new TextDecoder().decode(file.bytes));
    if (!hasHeader(headers)) return refused('empty');
    return { ok: true, value: { headers, rows, selectedSheet: 'CSV', sheetNames: ['CSV'] } };
  }
  if (!isCompleteUpload(file.bytes)) return refused('unreadable');
  let workbook: ReturnType<SheetReader['read']>;
  try {
    workbook = xlsx.read(file.bytes, { type: 'array', cellDates: true });
  } catch {
    return refused('unreadable');
  }
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) return refused('noSheets');
  const sheet = (name: string): { headers: string[]; rows: string[][] } => {
    const matrix = xlsx.utils.sheet_to_json<unknown[]>(workbook.Sheets[name] as never, {
      header: 1,
      blankrows: false,
      defval: '',
    });
    const headers = (matrix[0] ?? []).map(cellText);
    const rows = matrix
      .slice(1)
      .filter((row) => Array.isArray(row) && row.some((cell) => cell !== '' && cell != null))
      .map((row) => row.map(cellText));
    return { headers, rows };
  };
  if (requested && sheetNames.includes(requested)) {
    const { headers, rows } = sheet(requested);
    if (!hasHeader(headers)) return refused('emptySheet');
    return { ok: true, value: { headers, rows, selectedSheet: requested, sheetNames } };
  }
  for (const name of sheetNames) {
    const { headers, rows } = sheet(name);
    if (hasHeader(headers)) {
      return { ok: true, value: { headers, rows, selectedSheet: name, sheetNames } };
    }
  }
  return refused('empty');
}

/** The same with its reason in words, at `file`, in the language of the moment. */
export const saidOfSheet = (read: SheetRead): Checked<UploadedSheet> =>
  read.ok ? read : { ok: false, fields: { file: IMPORT_UPLOAD_MESSAGES[read.why] } };

/** Reads the file, and says why it cannot. */
export const readUploadedSheet = (
  xlsx: SheetReader,
  file: UploadedFile,
  requested?: string
): Checked<UploadedSheet> => saidOfSheet(readSheet(xlsx, file, requested));
