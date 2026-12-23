/**
 * Whose something kept on this device is: a profile on this device, or one of an account. Both
 * count their ids from one, so without the word a person with no account would read what was kept
 * for the account signed out before.
 */
import { activeProfileId } from './apiProfileScope'
import { getStorageMode } from './storage/storageFactory'

export const deviceOwner = (): string =>
  `${getStorageMode() === 'serverless' ? 'local' : 'account'}:${activeProfileId()}`
