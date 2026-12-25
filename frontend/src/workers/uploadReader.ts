/**
 * Upload reader: reads a file uploaded on the Import page off the page's thread, so the page
 * stays usable while a large workbook is read (core/storage/handlers/uploadRead.ts). It reads the
 * file as the Worker does (shared/importUpload.ts). Why it cannot goes back by name: this thread does
 * not know the page's language, so the page says it.
 */
/* eslint-disable no-restricted-globals */
import * as XLSX from 'xlsx'
import { readSheet } from '../../../shared/importUpload'
import type { UploadRequest } from '../core/storage/handlers/uploadRead'

self.onmessage = (event: MessageEvent<UploadRequest>) => {
  const { file, requested } = event.data
  self.postMessage(readSheet(XLSX, file, requested))
}
