/**
 * A category made of nothing but its name, from the list of categories another form offers ("New"): in the
 * colour a new one starts with, and with the icon its name suggests. What more there is to a category is
 * set on the Categories page.
 *
 * Its refusals are words for the name's own field: the check both runtimes run (shared/categorySchema.ts),
 * and the server's when the name is taken.
 */
import { checkCategoryCreate, DEFAULT_CATEGORY_COLOR } from '../../../shared/categorySchema'
import { fieldErrorsOf } from '../../../shared/refusal'
import { apiPost } from '../core/api'
import { ApiError, plainMessage } from '../core/apiError'
import { CATEGORY } from './newCategory.messages'

export async function makeCategory(
  name: string,
  type: 'expense' | 'income',
  /** The profile it goes to: the one that owns what is being filled in. The active one without it. */
  profileId?: number | null
): Promise<{ value: string } | { refused: string }> {
  const body = { name: name.trim(), type, color: DEFAULT_CATEGORY_COLOR, icon: null }
  const [wrong] = Object.values(fieldErrorsOf(checkCategoryCreate(body)))
  if (wrong !== undefined) return { refused: wrong }
  try {
    const made = await (profileId === undefined || profileId === null
      ? apiPost<{ id: number }>('/api/categories', body)
      : apiPost<{ id: number }>('/api/categories', body, { profileId }))
    return { value: String(made.id) }
  } catch (err) {
    const [said] = err instanceof ApiError ? Object.values(err.fields ?? {}) : []
    return { refused: said ?? plainMessage(err, CATEGORY.notMade) }
  }
}
