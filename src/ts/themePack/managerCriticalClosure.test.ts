// @vitest-environment node
// The Presets screen's critical closure (H-7.6): no element of the Manager tree is marked critical, so a pack may restyle every manager part within the
// reach and safe bounds of registries/manager.ts. The census reads the real Manager components, so a `data-part-critical` marker added later fails here
// until the area's registry names it. Compatibility guard: it passes before and after the area joined.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { censusOfFiles, svelteFilesUnder } from './fixtures/criticalClosure'

const root = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const files = svelteFilesUnder(path.join(root, 'src/lib/Manager')).filter((file) => !/\.test\.|Harness|Stub|testHost/.test(file))

describe('H-7.6 the manager critical closure', () => {
    const census = censusOfFiles(files)

    it('the census follows every construct under a marked root', () => {
        expect(files.length).toBeGreaterThan(0)
        expect(census.problems).toEqual([])
    })

    it('no element of the Manager tree is a marked root, so the closure adds no critical part', () => {
        expect(census.roots).toEqual([])
        expect(census.names).toEqual([])
    })
})
