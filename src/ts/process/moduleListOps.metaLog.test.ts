// @vitest-environment happy-dom
/**
 * `convertModuleRow` and the change log: a converted character gets one `new` row on its own `chaId`, and a Cancel or an MCP
 * refusal writes none. The real helpers, `characterMetaLog.ts` and the T2 writer run over a plain database object (the mocks
 * of `moduleListOps.test.ts`). All rows are new-rule tests with no pre-fix base; each is accepted by the named mutant it fails.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { RisuModule } from 'src/ts/process/modules'
import { language } from 'src/lang'
import { residentModule, stubModule } from 'src/ts/studio/studioFixtures.test-helpers'

const h = vi.hoisted(() => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(),
    acquire: vi.fn(),
    release: vi.fn(),
    checkCharOrder: vi.fn(),
    db: { current: null as unknown },
}))

vi.mock('uuid', () => ({ v4: () => 'new-id' }))
vi.mock('src/ts/alert', () => ({ alertError: h.alertError, alertConfirm: h.alertConfirm }))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { get db() { return h.db.current } },
}))
vi.mock('src/ts/storage/store2/moduleAcquire', () => ({ acquireModule: h.acquire }))
vi.mock('src/ts/process/modules', () => ({
    exportModule: vi.fn(),
    exportModuleLegacy: vi.fn(),
    refreshModules: vi.fn(),
}))
vi.mock('src/ts/globalApi.svelte', () => ({ checkCharOrder: h.checkCharOrder }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db.current, getCurrentChat: () => null, getCurrentCharacter: () => null }))
vi.mock('src/ts/util', () => ({ checkPersonaBinded: () => null }))
vi.mock('src/ts/interchangeability', async () => {
    const { language: lang } = await import('src/lang')
    return {
        convertModuleToCharacter: (m: RisuModule) => {
            if (m.mcp) throw new Error(lang.errors.mcpModuleConversionUnsupported)
            return { chaId: 'made-' + m.id, name: m.name }
        },
    }
})

import { convertModuleRow } from 'src/ts/process/moduleListOps'

interface Db { modules: RisuModule[], enabledModules: string[], moduleIntergration: string, characters: { chaId: string }[], risutaniumCharMeta: { v: 1, entries: { chaId: string, log?: unknown[] }[] } }

function installDb(modules: RisuModule[]): Db {
    const db: Db = { modules, enabledModules: [], moduleIntergration: '', characters: [{ chaId: 'existing' }], risutaniumCharMeta: { v: 1, entries: [] } }
    h.db.current = db
    return db
}

const mod = (id: string, over: Partial<RisuModule> = {}): RisuModule => residentModule(id, over)

beforeEach(() => {
    for (const fn of [h.alertError, h.alertConfirm, h.acquire, h.release, h.checkCharOrder]) fn.mockReset()
})

describe('convertModuleRow change log', () => {
    test('T3-N1c: a converted module writes one new row on the made character and none on another', async () => {
        const row = mod('a', { name: 'Alpha' })
        const db = installDb([row])

        const made = await convertModuleRow(row)

        expect(made?.chaId).toBe('made-a')
        expect(db.characters.map((c) => c.chaId)).toEqual(['existing', 'made-a'])
        expect(db.risutaniumCharMeta.entries).toEqual([{ chaId: 'made-a', log: [[expect.any(Number), 'new']] }])
    })

    test('T3-N1c: a converted stub also writes exactly one new row', async () => {
        const stub = stubModule('S1')
        const db = installDb([stub])
        h.acquire.mockResolvedValue({ module: mod('S1', { name: 'Loaded' }), release: h.release })

        await convertModuleRow(stub)

        expect(db.risutaniumCharMeta.entries).toEqual([{ chaId: 'made-S1', log: [[expect.any(Number), 'new']] }])
    })

    test('T3-N1c: Cancel of the low-level ask and an MCP refusal write no row', async () => {
        const low = mod('low', { lowLevelAccess: true })
        const mcp = { ...mod('mcp'), mcp: { url: 'internal:dice' } } as RisuModule
        const db = installDb([low, mcp])
        h.alertConfirm.mockResolvedValue(false)

        expect(await convertModuleRow(low)).toBeNull()
        expect(await convertModuleRow(mcp)).toBeNull()

        expect(h.alertError).toHaveBeenCalledWith(language.errors.mcpModuleConversionUnsupported)
        expect(db.characters.map((c) => c.chaId)).toEqual(['existing'])
        expect(db.risutaniumCharMeta.entries).toEqual([])
    })
})
