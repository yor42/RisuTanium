// The one notice for a refused meta write, kept apart from `characterMeta.ts` so that module stays free of the alert layer.
import { alertNormal } from './alert'
import { language } from '../lang'

/** Tells the user, once per user action, that the stored memos and thumbnails use a format this build cannot edit. */
export function announceCharMetaUnreadable(): void {
    alertNormal(language.charMetaUnreadable)
}
