import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * The Utility scopes reach the model through one function, so every send carries the preset's pin and samplers the same
 * way. A second caller would send a preset's task to the global destination. The emotion pick is no preset's task: it goes
 * to the emotion model slot, so it is the one other caller, and only in that mode.
 */

const root = join(__dirname, '..', '..')

function sources(dir: string): string[] {
    const files: string[] = []
    for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
            if (name !== 'tests') {
                files.push(...sources(path))
            }
        }
        else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name)) {
            files.push(path)
        }
    }
    return files
}

const scoped = [...sources(join(root, 'utility')), ...sources(join(root, 'mcp'))]
const norm = (path: string): string => path.split(String.fromCharCode(92)).join('/')
const read = (path: string) => readFileSync(path, 'utf8')

describe('T2.27: one request function in the Utility scopes', () => {
    test('the only requestChatDataMain calls are inside requestWithPreset and the emotion pick', () => {
        const calls = scoped.flatMap((path) => (read(path).match(/requestChatDataMain\(/g) ?? []).map(() => path))
        expect(calls.map((path) => norm(path).split('/process/')[1])).toEqual([
            'utility/assistants/assistantEmotionPick.ts',
            'utility/utilityConversation.svelte.ts',
        ])
        const text = read(join(root, 'utility', 'utilityConversation.svelte.ts'))
        const start = text.indexOf('function requestWithPreset')
        const end = text.indexOf('\n}', start)
        expect(start).toBeGreaterThan(-1)
        expect(text.slice(start, end)).toContain('requestChatDataMain(')
    })

    test('the emotion pick asks the emotion slot and names no preset', () => {
        const text = read(join(root, 'utility', 'assistants', 'assistantEmotionPick.ts'))
        const start = text.indexOf('requestChatDataMain({')
        expect(start).toBeGreaterThan(-1)
        expect(text.slice(start)).toMatch(/^requestChatDataMain\(\{[^]*?\n {4}\}, 'emotion', signal\)/)
        expect(text).not.toMatch(/staticModel|connectionPin|parameterOverrides|thinkingOverrides|requestWithPreset/)
    })

    test('requestWithPreset writes the preset keys after the caller rest, so a caller cannot override them', () => {
        const text = read(join(root, 'utility', 'utilityConversation.svelte.ts'))
        const start = text.indexOf('function requestWithPreset')
        const body = text.slice(start, text.indexOf('\n}', start))
        expect(body.indexOf('...rest')).toBeGreaterThan(-1)
        for (const key of ['staticModel', 'connectionPin', 'parameterOverrides', 'thinkingOverrides']) {
            expect(body.indexOf(`${key}:`), key).toBeGreaterThan(body.indexOf('...rest'))
        }
    })

    test('no other file builds a connectionPin value (presetConnection only types it)', () => {
        const others = scoped.filter((path) => !['utility/utilityConversation.svelte.ts', 'utility/presetConnection.ts'].some((own) => norm(path).endsWith(own)))
        for (const path of others) {
            expect(read(path), path).not.toMatch(/connectionPin\s*:/)
        }
    })
})
