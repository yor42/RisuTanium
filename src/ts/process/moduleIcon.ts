import type { RisuModule } from './modules'

/**
 * The key `/none.webp` is stored under. The CharX export gives a module without an icon this stand-in picture, because
 * a card must have one, and the import stores it as the module's icon. The file is WebP, which no export re-encodes, so
 * its bytes and this content hash survive the trip through upstream too. A test holds it to the shipped file.
 */
export const STAND_IN_ICON_KEY = 'assets/b949bb4af9b39db09a0d3b3c0b6f67e62c5d55c72381ce474af19b205dc87b8e.png'

const LOCAL_ASSET_KEY = /^assets\/[^/\\]+$/

/**
 * The icon to draw for a module, or null when it has none: no icon, the stand-in picture, or a value that is not a key
 * of this app's asset store. A module file from outside may name anything here, so a URL is never handed to an image.
 */
export function shownModuleIcon(module: Pick<RisuModule, 'icon'>): string | null {
    const icon: unknown = module.icon
    if (typeof icon !== 'string' || icon === STAND_IN_ICON_KEY || !LOCAL_ASSET_KEY.test(icon)) {
        return null
    }
    return icon
}
