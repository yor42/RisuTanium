// The default shape of a prompt template item per type, shared by classic's item editor and Studio's. Both write the same
// values, so a template edited in either editor keeps one stored shape.

import type { PromptItem, PromptRole } from './prompt'

export type PromptItemDefaults = Record<string, string | number>

const PLAIN_LIKE: readonly string[] = ['plain', 'jailbreak', 'cot']

// A new item of `type`: the stored shape complete (Studio's add and type change).
export function promptItemDefaults(type: PromptItem['type']): PromptItemDefaults {
    if (PLAIN_LIKE.includes(type)) {
        return { type, type2: 'normal', text: '', role: 'system' }
    }
    switch (type) {
        case 'chatML':
            return { type, text: '' }
        case 'cache':
            return { type, name: '', depth: 1, role: 'all' }
        case 'chat':
            return { type, rangeStart: -1000, rangeEnd: 'end' }
        case 'persona':
        case 'description':
        case 'memory':
        case 'authornote':
            return { type, role2: 'system' }
        default:
            return { type }
    }
}

function isPromptRole(role: unknown): role is PromptRole {
    return role === 'user' || role === 'bot' || role === 'system' || role === 'assistant'
}

// Classic's type change: rewrites the fields the new type needs on the same object and leaves every other key, `type2`
// included, where it was. Only the type-dependent defaults are assigned.
export function applyClassicTypeChange(item: PromptItem): void {
    if (item.type === 'plain' || item.type === 'jailbreak' || item.type === 'cot') {
        item.text = ''
        item.role = 'system'
    }
    if (item.type === 'cache') {
        item.depth = 1
        item.role = 'all'
    }
    if (item.type === 'chat') {
        item.rangeStart = -1000
        item.rangeEnd = 'end'
    }
    if ((item.type === 'persona' || item.type === 'description' || item.type === 'authornote' || item.type === 'memory') && !isPromptRole(item.role2)) {
        item.role2 = 'system'
    }
}
