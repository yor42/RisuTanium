import { isAndroidTransport } from './storage/tauriByteTransport'

/** The app's own formats for which Android has no file type. */
const UNTYPED_ON_ANDROID: ReadonlySet<string> = new Set(['rtb', 'risum', 'risup', 'risutl', 'charx'])

/**
 * The `extensions` of a save dialog filter. The dialog plugin drops an extension Android has no type for, and a save
 * screen asking for no type at all ignores the folder used last, so on Android such a format is asked for as a plain
 * byte stream (the plugin takes an entry with a `/` as the type itself). That type leaves the suggested file name, its
 * extension included, as it is. Elsewhere an entry is only ever an extension, so nothing is changed there.
 */
export function saveDialogExtensions(extensions: string[]): string[] {
    if (!isAndroidTransport()) {
        return extensions
    }
    return extensions.map((ext) => UNTYPED_ON_ANDROID.has(ext.toLowerCase()) ? 'application/octet-stream' : ext)
}
