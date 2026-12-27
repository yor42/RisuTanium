/**
 * The canonical text of a call's arguments, the one snapshot an automatic approval is bound to; null unless the arguments are
 * plain data (strings, finite numbers, booleans, null, arrays and plain objects with enumerable own data properties
 * only). An object with a getter, a non-enumerable key, a `toJSON` or another prototype can read differently each time, so
 * equal text would not mean equal arguments; such a call is never approved automatically. Synchronous: it reads the arguments once.
 */
export function snapshotArgs(args: unknown): string | null {
    try {
        return plainText(args, 0)
    } catch {
        return null
    }
}

function plainText(value: unknown, depth: number): string | null {
    if(depth > 32) {
        return null
    }
    if(value === null || typeof value === 'boolean' || typeof value === 'string') {
        return JSON.stringify(value)
    }
    if(typeof value === 'number') {
        return Number.isFinite(value) ? JSON.stringify(value) : null
    }
    if(typeof value !== 'object') {
        return null
    }
    if(Array.isArray(value)) {
        const items: string[] = []
        for(let index = 0; index < value.length; index++) {
            const descriptor = Object.getOwnPropertyDescriptor(value, index)
            if(!descriptor || !('value' in descriptor)) {
                return null
            }
            const item = plainText(descriptor.value, depth + 1)
            if(item === null) {
                return null
            }
            items.push(item)
        }
        return Object.getOwnPropertyNames(value).length === value.length + 1 && Object.getOwnPropertySymbols(value).length === 0 ? `[${items.join(',')}]` : null
    }
    const proto = Object.getPrototypeOf(value)
    if(proto !== Object.prototype && proto !== null) {
        return null
    }
    if(Object.getOwnPropertySymbols(value).length > 0) {
        return null
    }
    const entries: string[] = []
    for(const key of Object.getOwnPropertyNames(value).sort()) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key)
        if(!descriptor || !('value' in descriptor) || descriptor.enumerable !== true) {
            return null
        }
        const item = plainText(descriptor.value, depth + 1)
        if(item === null) {
            return null
        }
        entries.push(`${JSON.stringify(key)}:${item}`)
    }
    return `{${entries.join(',')}}`
}
