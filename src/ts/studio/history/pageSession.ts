// Leaf: the Studio visit and history page session id, so the screen state does not load the history model.

// 16 random bytes, hex. crypto.randomUUID is secure-context only, getRandomValues is not.
export function createPageSession(getRandomValues: (bytes: Uint8Array) => Uint8Array): string {
    const bytes = getRandomValues(new Uint8Array(16))
    let out = ''
    for (const byte of bytes) {
        out += byte.toString(16).padStart(2, '0')
    }
    return out
}
