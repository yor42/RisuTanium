import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const mainSource = readFileSync(resolve(root, 'src/main.ts'), 'utf8')
const listSource = readFileSync(resolve(root, 'src/ts/corejsTargeted.ts'), 'utf8')
const listed = [...listSource.matchAll(/^import "core-js\/modules\/([^"]+)\.js"$/gm)].map(m => m[1])

describe('targeted core-js polyfill list (D9)', () => {
    it('main.ts loads the targeted list and not the whole core-js/actual entry', () => {
        expect(mainSource).toMatch(/import ["']\.\/ts\/corejsTargeted["']/)
        expect(mainSource).not.toMatch(/import ["']core-js\/(actual|stable|full)/)
    })

    it('every listed module exists in the installed core-js and none is listed twice', () => {
        expect(listed.length).toBeGreaterThan(100)
        expect(new Set(listed).size).toBe(listed.length)
        for (const name of listed) {
            expect(existsSync(resolve(root, 'node_modules/core-js/modules', `${name}.js`)), name).toBe(true)
        }
    })

    it('the file holds only core-js module imports', () => {
        const codeLines = listSource.split('\n').filter(l => l.trim() !== '' && !l.startsWith('//'))
        expect(codeLines.length).toBe(listed.length)
    })

    // Features newer than the minimum engines (Chrome/Edge 111, Safari 16.4, Firefox 111) that app code may rely on:
    // dropping their modules from the list would break those engines silently, since Node and the dev browser have them.
    it.each([
        'es.promise.with-resolvers',
        'es.object.group-by',
        'es.map.group-by',
        'es.array.to-sorted',
        'es.array.to-reversed',
        'es.array.with',
        'es.set.union.v2',
        'es.set.difference.v2',
        'es.iterator.map',
        'es.iterator.to-array',
        'es.string.is-well-formed',
        'es.array.from-async',
        'es.promise.try',
        'es.uint8-array.to-base64',
        'es.uint8-array.from-base64',
        'web.url.can-parse',
        'web.structured-clone',
    ])('keeps %s', (name) => {
        expect(listed).toContain(name)
    })
})
