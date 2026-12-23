/** What `PUT /api/settings` and `POST /api/storage-mode` say when they refuse (settingsSchema.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  settings: 'Send the settings as names and values, like {"currency": "EUR"}.',
  currency: 'Use a three-letter currency code, like EUR.',
  currencyLocked: 'The base currency stays {currency} once you have accounts or transactions.',
  locale: 'Use a language tag, like en-US.',
  theme: 'Choose light or dark.',
  onboarding: 'Use completed or skipped.',
  value: 'Send this setting as text, a number, or true or false.',
  retirementPlan: 'Save a retirement plan through PUT /api/retirement/settings, which checks it.',
  carCosts: 'Save cars through PUT /api/calculator/car-costs, which checks them.',
  emailSettings: 'Save email settings through PUT /api/notifications/settings.',
  appOwned: 'The app keeps this setting itself. Leave it out.',
  mode: "Choose 'serverless' (this browser) or 'self-hosted' (the cloud).",
} as const;

export type SettingsMessages = typeof EN;

/** A form shows each under its field; a summary joins them. */
export const SETTINGS_MESSAGES = /* @__PURE__ */ defineCopy('i18n:settings-checks', EN);
