/**
 * Connected Sources' "Add a sheet" form: a Google Sheet's link and, if the person wants one, a name.
 *
 * The link and the name are checked with the rules both runtimes run
 * (shared/importSourceSchema.ts) before anything is sent. Saving reads the sheet once, to remember
 * its columns by name, then saves the source. A sheet an import has brought in before is saved
 * with the columns and types that import chose (shared/importChoices.ts). A sheet that cannot be
 * read, and a source either runtime refuses, are marked under the field they are about. Both used
 * to end in a toast ("Could not fetch that sheet", "Could not save the source") with the link
 * still in the field and no word at it.
 */
import { freshImportTypes } from '../../../../shared/importCategoryTypes'
import { rememberedImport } from '../../../../shared/importChoices'
import { checkImportSourceCreate } from '../../../../shared/importSourceSchema'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { createForm } from '../../components/form'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { ApiError } from '../../core/apiError'
import { autoDetectMapping, mappingToHeaderNames } from '../../core/importMapping'
import { createImportSource } from '../../core/importSources'
import { addToast } from '../../core/toastStore'
import { SOURCES } from './connectedSources.messages'
import type { FieldErrors } from '../../../../shared/refusal'
import type { Form } from '../../components/form'
import type { ImportSource } from '../../core/importSources'
import type { ImportFlow } from './importFlow'

export interface SheetSourceValues {
  url: string
  label: string
}

/** A source's fields as this form shows them: the link is the source's `config.url`. */
function asFormFields(fields: FieldErrors): FieldErrors {
  const { 'config.url': url, ...rest } = fields
  return url === undefined ? rest : { ...rest, url }
}

/** The body this form saves for a sheet. */
function sourceBody(values: SheetSourceValues, extra: Record<string, unknown> = {}) {
  return {
    kind: 'google_sheet' as const,
    label: values.label,
    config: { url: values.url, sheetName: '' },
    schedule: 'manual' as const,
    ...extra,
  }
}

/**
 * `flow` is the hidden import flow Connected Sources drives; `onSaved` puts the new source in the
 * list and closes the form.
 */
export function createSheetSourceForm(options: {
  flow: ImportFlow
  onSaved: (source: ImportSource) => void
}): Form<SheetSourceValues> {
  const { flow } = options
  return createForm<SheetSourceValues, ImportSource | null>({
    initial: { url: '', label: '' },
    check: (values) => asFormFields(fieldErrorsOf(checkImportSourceCreate(sourceBody(values)))),
    // Read and saved for the profile it was added on, also when another one opens in between.
    send: (values) =>
      flow.forThisProfile(async (profileId) => {
        // Read the sheet once, to remember its columns by header name: they survive the sheet's
        // owner reordering them.
        flow.resetForm()
        flow.setActiveImportTab('google-sheets')
        flow.setSheetUrl(values.url)
        flow.setSelectedSheet('')
        await flow.fetchGoogleSheet({ navigate: false, rethrow: true })
        const headers = flow.currentHeaders()
        const sheetName = flow.selectedSheet()
        // The columns and types the last import of this sheet chose, read with it, or what a fresh
        // import finds: the types it gives its values, as the card's Save sheet keeps the import's.
        // With saved types the daily sync types the rows as Sync does, where a sheet saved with
        // none keeps its amounts' signs (worker/src/import-sync.ts).
        const remembered = flow.rememberedChoices()
        const start = remembered
          ? rememberedImport(remembered, headers, flow.currentRows(), flow.typeHints())
          : null
        const mapping = start?.mapping ?? autoDetectMapping(headers)
        const categoryTypes = start
          ? start.categoryTypes
          : freshImportTypes(flow.currentRows(), mapping, flow.typeHints())
        try {
          const created = await createImportSource(
            sourceBody(
              { url: values.url.trim(), label: values.label.trim() || sheetName || 'Google Sheet' },
              {
                config: sheetName
                  ? { url: values.url.trim(), sheetName }
                  : { url: values.url.trim() },
                mapping: mappingToHeaderNames(mapping, headers),
                category_types: categoryTypes,
              }
            ),
            profileId
          )
          // Saved with its answer lost and not found again (core/importSources.ts): said, not shown.
          if (created === null) {
            addToast(flow.headed(SAVED_NOT_SHOWN.sheet), 'warning')
            return null
          }
          const says = flow.leftBehind() === null ? SOURCES.saved : SOURCES.savedElsewhere
          addToast(flow.headed(says({ name: created.label })), 'success')
          return created
        } catch (error) {
          if (error instanceof ApiError) {
            throw new ApiError(error.status, error.says, asFormFields(error.fields))
          }
          throw error
        }
      }),
    saved: (created) => {
      if (created !== null) options.onSaved(created)
    },
    failure: () => SOURCES.notSaved,
  })
}
