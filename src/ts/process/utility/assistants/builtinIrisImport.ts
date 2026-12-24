import { readAssistants } from './assistantRead'
import { BUILTIN_IRIS_ID } from './builtinIris'
import { withReadsSwitch } from './readsEpoch'

/**
 * The page's assistant list after an import that leaves Iris off: the built-in's `readsAppData` goes off with a fresh
 * `readsEpoch`, because Iris being off means it reads nothing and no grant made before may count again. Pure, and a
 * node-loadable leaf: it imports the DBState-free reader and the `uuid`-only epoch producer, never the assistant model.
 *
 * Only a readable entry with `id === BUILTIN_IRIS_ID` and a stored `readsAppData === true` changes, and only those two
 * keys: the entry is spread, so every other key it carries stays. Unreadable entries, a repeat of the id, other
 * assistants and a container that is not an array are never rewritten. When nothing applies the very same reference
 * comes back.
 */
export function builtinReadsOffAfterImport(stored: unknown): unknown {
    if (!Array.isArray(stored)) {
        return stored
    }
    const view = readAssistants(stored).find((candidate) => candidate.readable && candidate.id === BUILTIN_IRIS_ID)
    if (view === undefined || !view.readsAppData) {
        return stored
    }
    const raw = view.raw as Record<string, unknown>
    return stored.map((entry: unknown, index) => index === view.index ? withReadsSwitch(raw, false) : entry)
}
