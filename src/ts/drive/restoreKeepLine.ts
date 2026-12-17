import { language } from 'src/lang'
import { isAndroidTransport } from '../storage/tauriByteTransport'

/** The line under a long restore's title: only on Android, where the copy is driven by the page and stalls when the screen is off or the app is behind. */
export const keepAppInFrontLine = (): string | undefined => (isAndroidTransport() ? language.restoreKeepAppInFront : undefined)
