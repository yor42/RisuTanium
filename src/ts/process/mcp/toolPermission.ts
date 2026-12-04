import { baseCapability } from './toolCapability'

export { classifiedInternalUrls, isToolClassified } from './toolCapability'

/**
 * How the app treats a model-driven tool call. `read` and `free` dispatch without a prompt; `mutating` and
 * `third-party` need the user's decision.
 */
export type ToolClass = 'read' | 'free' | 'mutating' | 'third-party'

/**
 * The four-value view of `baseCapability`: reads and free tools dispatch, a server outside the built-ins is
 * `third-party`, and every other class (including `unknown` and an unlisted name) is `mutating`.
 */
export function classifyTool(url: string, name: string): ToolClass {
    if(!url.startsWith('internal:')) {
        return 'third-party'
    }
    const cls = baseCapability(url, name)
    if(cls === 'read' || cls === 'folder-read') {
        return 'read'
    }
    if(cls === 'free') {
        return 'free'
    }
    return 'mutating'
}
