/**
 * `sweepAllWriteTemps` (`src/ts/storage/tauriAtomicWrite.ts`), the boot sweep of the
 * `risu-write-<id>.tmp` files an atomic or chunked write leaves behind when its page
 * dies: every directory a store key can live in is swept, nested ones included, and
 * so is the AppData root. The file system is the strict in-memory fake and the chunk
 * commands are `tauriDesktopFake.ts`; a pass is not evidence about the real plugin.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const desktop = (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fs)
    const switches = { noOsPlugin: false, rejectSweepCommand: false }
    return { fs, desktop, switches }
})

vi.mock('@tauri-apps/plugin-fs', () => h.fs.module)
vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (h.switches.noOsPlugin) {
            throw new Error('the operating-system plugin is missing')
        }
        return 'windows'
    },
}))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: async (command: string, args?: unknown, options?: unknown) => {
        if (h.switches.rejectSweepCommand && command === 'app_fs_sweep_write_temps') {
            throw 'the sweep task failed'
        }
        return await (h.desktop.invoke as (command: string, args?: unknown, options?: unknown) => Promise<unknown>)(command, args, options)
    },
}))

import { createChunkedWriter } from 'src/ts/storage/tauriByteTransport'
import { sweepAllWriteTemps, WRITE_TEMP_DIRECTORIES } from 'src/ts/storage/tauriAtomicWrite'
import writeTempDirectories from 'src/ts/storage/tests/writeTempDirectories.json'

const TEMP = 'risu-write-0123456789abcdef.tmp'
const BYTES = Uint8Array.from([1, 2, 3])

function temps(): string[] {
    return Array.from(h.fs.files.keys()).filter((key) => /risu-write-[0-9a-f]{16}\.tmp$/.test(key))
}

beforeEach(() => {
    h.fs.reset()
    h.desktop.reset()
    h.switches.noOsPlugin = false
    h.switches.rejectSweepCommand = false
    vi.restoreAllMocks()
})

describe('sweepAllWriteTemps', () => {
    test('removes a temp in every directory a key can live in, at any depth, and in the AppData root', async () => {
        const planted = [
            TEMP,
            `database/${TEMP}`,
            `remotes/${TEMP}`,
            `coldstorage/${TEMP}`,
            `blocks/${TEMP}`,
            `blocks/gen/c/${TEMP}`,
            `assets/${TEMP}`,
            `assets/nested/deeper/${TEMP}`,
            `modeldata/${TEMP}`,
            `store2/${TEMP}`,
            `inlays/${TEMP}`,
            `consent/${TEMP}`,
            `derived/${TEMP}`,
            `derived/chromemory-vectors/0123456789abcdef/${TEMP}`,
        ]
        for (const key of planted) {
            h.fs.plant(key, BYTES)
        }

        await sweepAllWriteTemps()

        expect(temps()).toEqual([])
    })

    // Compatibility guard (passes before and after the interrupted-restore marker, MC-350): `derived/` is swept for write
    // temps only, so the exact marker key stays beside a temp that goes.
    test('keeps the interrupted-restore marker key in derived/ while its temp goes, on the native command and the file plugin route', async () => {
        const marker = 'derived/restore-interrupted/restore.flag'
        for (const noOsPlugin of [false, true]) {
            h.fs.reset()
            h.desktop.reset()
            h.switches.noOsPlugin = noOsPlugin
            h.fs.plant(marker, BYTES)
            h.fs.plant(`derived/restore-interrupted/${TEMP}`, BYTES)

            await sweepAllWriteTemps()

            expect(h.fs.files.has(marker)).toBe(true)
            expect(temps()).toEqual([])
        }
    })
    test('removes the temp an interrupted write of the cached model data file left in modeldata', async () => {
        h.fs.plant(`modeldata/${TEMP}`, BYTES)
        h.fs.plant('modeldata/openrouter.json', BYTES)

        await sweepAllWriteTemps()

        expect(temps()).toEqual([])
        expect(h.fs.files.has('modeldata/openrouter.json')).toBe(true)
    })

    test('removes leftover temps in store2, inlays and consent while keeping live files and native-reply temps', async () => {
        const keep = [
            'store2/m-0123456789abcdef',
            'store2/u-0123456789abcdef',
            'store2-commit',
            'store2-fence',
            'store2/risu-write-0123456789ABCDEF.tmp',
            'inlays/m-0123456789abcdef',
            'inlays/b-0123456789abcdef.0123456789abcdef',
            'consent/mcp-stdio-approvals.json',
            'consent/workspace-tool-grants.json',
            'consent/native-private-network.json',
            `native-reply/r/${TEMP}`,
        ]
        for (const noOsPlugin of [false, true]) {
            h.fs.reset()
            h.desktop.reset()
            h.switches.noOsPlugin = noOsPlugin
            for (const key of keep) {
                h.fs.plant(key, BYTES)
            }
            h.fs.plant(`store2/${TEMP}`, BYTES)
            h.fs.plant(`inlays/${TEMP}`, BYTES)
            h.fs.plant(`consent/${TEMP}`, BYTES)

            await sweepAllWriteTemps()

            expect(h.fs.files.has(`store2/${TEMP}`), `store2 temp (noOsPlugin=${noOsPlugin})`).toBe(false)
            expect(h.fs.files.has(`inlays/${TEMP}`), `inlays temp (noOsPlugin=${noOsPlugin})`).toBe(false)
            expect(h.fs.files.has(`consent/${TEMP}`), `consent temp (noOsPlugin=${noOsPlugin})`).toBe(false)
            for (const key of keep) {
                expect(h.fs.files.has(key), `${key} (noOsPlugin=${noOsPlugin})`).toBe(true)
            }
        }
    })

    test('names the directories the native startup sweep walks, in its order: the shared fixture', () => {
        expect([...WRITE_TEMP_DIRECTORIES]).toEqual(writeTempDirectories)
    })

    test('keeps every file that is not a write temp, including names that merely look like one', async () => {
        const keep = [
            'database/database.bin',
            'database/dbbackup-17909517188.bin',
            'blocks/head',
            'blocks/gen/c/6162',
            'assets/abc.png',
            'assets/nested/abc.png',
            'idle-reload-handoff.json',
            'assets/risu-write-0123.tmp',
            'assets/risu-write-0123456789ABCDEF.tmp',
            'assets/xrisu-write-0123456789abcdef.tmp',
            'assets/risu-write-0123456789abcdef.tmp.bak',
        ]
        for (const key of keep) {
            h.fs.plant(key, BYTES)
        }
        h.fs.plant(`assets/${TEMP}`, BYTES)

        await sweepAllWriteTemps()

        for (const key of keep) {
            expect(h.fs.files.has(key), key).toBe(true)
        }
        expect(h.fs.files.has(`assets/${TEMP}`)).toBe(false)
    })

    test('directories that do not exist yet are skipped without an error and without a failure in the report', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })

        await sweepAllWriteTemps()

        expect(logged).not.toHaveBeenCalled()
        expect(h.desktop.count('app_fs_sweep_write_temps')).toBe(1)
    })

    test('an app-command page lists nothing through the plugin and sends one sweep command naming the nine directories', async () => {
        const writer = createChunkedWriter('assets/nested/old.bin', { durable: true, chunkBytes: 4 })
        await writer.write(new Uint8Array(12))
        const blocks = createChunkedWriter('blocks/gen/c/6162', { durable: true, chunkBytes: 4 })
        await blocks.write(new Uint8Array(12))
        expect(temps()).toHaveLength(2)

        await sweepAllWriteTemps()

        expect(h.fs.calls.filter((call) => call.op === 'readDir').map((call) => call.path)).toEqual([])
        const sent = h.desktop.chunk.callsOf('app_fs_sweep_write_temps')
        expect(sent).toHaveLength(1)
        expect(sent[0].args).toEqual({ directories: [...WRITE_TEMP_DIRECTORIES] })
        expect(temps()).toEqual([])
    })

    test('a rejected sweep command is logged and the sweep resolves', async () => {
        h.switches.rejectSweepCommand = true
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(sweepAllWriteTemps()).resolves.toBeUndefined()

        expect(logged).toHaveBeenCalled()
    })

    test('a failure the command reports is logged and the sweep resolves', async () => {
        h.fs.plant(`assets/${TEMP}`, BYTES)
        h.fs.failRemoves('Access is denied. (os error 5)')
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(sweepAllWriteTemps()).resolves.toBeUndefined()

        expect(logged).toHaveBeenCalledTimes(1)
        expect(String(logged.mock.calls[0][0])).toContain('Access is denied')
    })

    test('a page without the operating-system plugin sweeps through the plugin walk', async () => {
        h.switches.noOsPlugin = true
        h.fs.plant(`assets/nested/${TEMP}`, BYTES)
        h.fs.plant('assets/keep.png', BYTES)

        await sweepAllWriteTemps()

        expect(h.desktop.count('app_fs_sweep_write_temps')).toBe(0)
        expect(h.fs.calls.filter((call) => call.op === 'readDir').length).toBeGreaterThan(0)
        expect(temps()).toEqual([])
        expect(h.fs.files.has('assets/keep.png')).toBe(true)
    })

    test('does not descend into the root: a temp inside an unrelated directory stays', async () => {
        h.fs.plant(`other/${TEMP}`, BYTES)

        await sweepAllWriteTemps()

        expect(h.fs.files.has(`other/${TEMP}`)).toBe(true)
    })

    test('a temp that cannot be removed is logged, the others are still removed, and the sweep resolves', async () => {
        h.fs.plant(`assets/${TEMP}`, BYTES)
        h.fs.plant(`blocks/gen/${TEMP}`, BYTES)
        h.fs.failRemoves('Access is denied. (os error 5)', (path) => path.startsWith('assets/'))
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })

        await expect(sweepAllWriteTemps()).resolves.toBeUndefined()

        expect(h.fs.files.has(`blocks/gen/${TEMP}`)).toBe(false)
        expect(h.fs.files.has(`assets/${TEMP}`)).toBe(true)
        expect(logged).toHaveBeenCalled()
    })
})

describe('the temp of an abandoned chunked write', () => {
    test('left under a nested asset directory by a page that died after chunk 0, it is removed at the next boot and the key is untouched', async () => {
        h.fs.plant('assets/nested/old.bin', Uint8Array.from([9, 9]))
        const writer = createChunkedWriter('assets/nested/old.bin', { durable: true, chunkBytes: 4 })
        await writer.write(new Uint8Array(12))
        // The page dies here: no finish, no abort.
        expect(temps()).toHaveLength(1)
        expect(temps()[0].startsWith('assets/nested/')).toBe(true)

        await sweepAllWriteTemps()

        expect(temps()).toEqual([])
        expect(Array.from(h.fs.files.get('assets/nested/old.bin') ?? [])).toEqual([9, 9])
    })

    test('the temp of an abandoned durable write under blocks and an abandoned atomic write at the root are removed too', async () => {
        const blocks = createChunkedWriter('blocks/gen/c/6162', { durable: true, chunkBytes: 4 })
        await blocks.write(new Uint8Array(12))
        const root = createChunkedWriter('idle-reload-handoff.json', { durable: false, chunkBytes: 4 })
        await root.write(new Uint8Array(12))
        expect(temps()).toHaveLength(2)

        await sweepAllWriteTemps()

        expect(temps()).toEqual([])
    })

    test('the temps of abandoned chunked writes under store2, inlays and consent are removed at boot without touching existing targets', async () => {
        const sentinel = Uint8Array.from([9, 9])
        const targets = [
            'store2/m-0123456789abcdef',
            'inlays/m-0123456789abcdef',
            'consent/workspace-tool-grants.json',
        ]
        for (const key of targets) {
            h.fs.plant(key, sentinel)
        }
        const store2 = createChunkedWriter('store2/u-0123456789abcdef', { durable: true, chunkBytes: 4 })
        await store2.write(new Uint8Array(12))
        const inlay = createChunkedWriter('inlays/b-0123456789abcdef.0123456789abcdef', { durable: false, chunkBytes: 4 })
        await inlay.write(new Uint8Array(12))
        const consent = createChunkedWriter('consent/workspace-tool-grants.json', { durable: false, chunkBytes: 4 })
        await consent.write(new Uint8Array(12))
        expect(temps()).toHaveLength(3)
        expect(temps().some((key) => key.startsWith('store2/'))).toBe(true)
        expect(temps().some((key) => key.startsWith('inlays/'))).toBe(true)
        expect(temps().some((key) => key.startsWith('consent/'))).toBe(true)

        await sweepAllWriteTemps()

        expect(temps()).toEqual([])
        for (const key of targets) {
            expect(Array.from(h.fs.files.get(key) ?? []), key).toEqual([9, 9])
        }
    })
})
