/**
 * Why a tag is refused, or the tags put on a transaction, in both runtimes (tagSchema.ts): a form shows it
 * under the field, a summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the tag a name.',
  // TAG_NAME_MAX.
  nameLength: 'Keep the name to 50 characters or fewer.',
  color: "That color can't be used. Pick another one.",
  tagIds: "Choose tags from this profile's list.",
  notFound: 'Tag not found',
  taken: 'You already have a tag called "{name}". Choose another name.',
} as const;

export type TagSchemaMessages = typeof EN;
export const TAG_MESSAGES = /* @__PURE__ */ defineCopy('i18n:tag-schema', EN);
