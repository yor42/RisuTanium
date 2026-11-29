// @vitest-environment node
// Home's critical closure (H-7.6): the only marked root of the Home tree is the drawer Settings entry, which is an escape route
// protected by name. The census reads the real Home components, so a second `data-part-critical` marker, or a dynamic part under
// the marked root, fails here rather than slipping past a pack. Compatibility guard: it passes before and after the readiness flip.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { censusOfFiles, svelteFilesUnder } from './fixtures/criticalClosure'
import { judgeAreaSheet } from './index'
import { ESCAPE_ROUTE_PARTS } from './engine'

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const files = svelteFilesUnder(path.join(root, 'src/lib/UI/Home')).filter((file) => !/\.test\.|Harness|Stub|testHost/.test(file))

describe('H-7.6 the Home critical closure', () => {
    const census = censusOfFiles(files)

    it('the census follows every construct under the marked root', () => {
        expect(files.length).toBeGreaterThan(0)
        expect(census.problems).toEqual([])
    })

    it('the drawer Settings entry is the only marked root of the Home tree, and it is an escape route protected by name', () => {
        expect(census.roots).toEqual(['home-drawer-settings'])
        for (const name of census.roots) expect(ESCAPE_ROUTE_PARTS, name).toContain(name)
    })

    it('every part at or under the marked root is the root itself, so the closure adds no unprotected part', () => {
        expect(census.names).toEqual(['home-drawer-settings'])
    })

    it('a pack cannot name any part of the closure: the sheet is refused', () => {
        for (const name of census.names) {
            const verdict = judgeAreaSheet('home', `[data-part="${name}"]{background-color:#000}`)
            expect(verdict.result.ok, name).toBe(false)
        }
    })
})
