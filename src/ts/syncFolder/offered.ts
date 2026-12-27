/**
 * Whether the app offers the sync folder at all: only a development build. A release build shows no row and no search hit,
 * and nothing else starts a Sync (`tests/callers.test.ts`).
 */
export function syncFolderOffered(): boolean {
    return import.meta.env.DEV
}
