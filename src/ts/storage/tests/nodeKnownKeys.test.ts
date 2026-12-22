// @vitest-environment node
/**
 * The shared known-keys writer (`server/node/knownKeys.cjs`) over the recording
 * fs: load keeps today's startup semantics, and `replace` is temp, fsync,
 * rename with the memory changed only after the rename. Every row is a new rule
 * proven by its mutant: the base has no shared writer, so there is no pre-fix
 * reproducer.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { cleanupTempDirs, createRandom, createRecordingFs, listDir, makeTempDir } from './scheduleTestHarness'

interface KnownKeysApi {
    load(): void
    includes(hash: string): boolean
    list(): string[]
    replace(next: unknown): void
}

interface KnownKeysModule {
    KEYS_NAME: string
    createKnownKeys(options: Record<string, unknown>): KnownKeysApi
}

const requireModule = createRequire(import.meta.url)
const moduleDir = process.env.RISU_SCHEDULE_MODULE_DIR
const knownKeysModule = requireModule(
    join(moduleDir !== undefined && moduleDir !== '' ? moduleDir : resolve(import.meta.dirname, '../../../../server/node'), 'knownKeys.cjs'),
) as KnownKeysModule

afterEach(() => {
    cleanupTempDirs()
})

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)

function rigOf() {
    const dir = makeTempDir()
    const rec = createRecordingFs(dir)
    const logs: string[] = []
    const keys = knownKeysModule.createKnownKeys({ fs: rec.fs, saveDir: dir, randomBytes: createRandom(7), log: (message: string) => logs.push(message) })
    return { dir, rec, keys, logs, file: join(dir, knownKeysModule.KEYS_NAME) }
}

describe('KK load keeps the startup semantics', () => {
    test('a missing file is an empty list and nothing is written', () => {
        const { keys, rec, dir } = rigOf()
        keys.load()
        expect(keys.list()).toEqual([])
        expect(listDir(dir)).toEqual([])
        expect(rec.ops().every((op) => !op.startsWith('openSync'))).toBe(true)
    })

    test('a stored array is read, duplicates included', () => {
        const { keys, file } = rigOf()
        writeFileSync(file, JSON.stringify([A, B, A]), 'utf-8')
        keys.load()
        expect(keys.list()).toEqual([A, B, A])
        expect(keys.includes(B)).toBe(true)
        expect(keys.includes(C)).toBe(false)
    })

    test('a file that is not JSON, or not an array, throws so the server does not start on it', () => {
        const bad = rigOf()
        writeFileSync(bad.file, '{not json', 'utf-8')
        expect(() => bad.keys.load()).toThrow()
        const notArray = rigOf()
        writeFileSync(notArray.file, '{"a":1}', 'utf-8')
        expect(() => notArray.keys.load()).toThrow()
    })
})

describe('KK replace writes the file first and the memory second', () => {
    test('order: temp wx 0600, write, fsync, close, rename; the file holds the JSON array bytes of login today', () => {
        const { keys, rec, file, dir } = rigOf()
        keys.replace([A, B])
        expect(rec.ops()).toEqual([
            'openSync keys-tmp',
            'writeSync keys-tmp',
            'fsyncSync keys-tmp',
            'closeSync keys-tmp',
            'renameSync keys-tmp>keys',
        ])
        expect(rec.log[0]).toMatchObject({ flags: 'wx', mode: 0o600 })
        expect(readFileSync(file, 'utf-8')).toBe(JSON.stringify([A, B]))
        expect(keys.list()).toEqual([A, B])
        expect(listDir(dir)).toEqual([knownKeysModule.KEYS_NAME])
    })

    test('a rename fault throws, leaves the file and the memory unchanged and removes the temp', () => {
        const { keys, rec, file, dir } = rigOf()
        keys.replace([A])
        rec.fail('renameSync', 'keys-tmp>keys', { code: 'EIO' })
        expect(() => keys.replace([A, B])).toThrow()
        expect(readFileSync(file, 'utf-8')).toBe(JSON.stringify([A]))
        expect(keys.list()).toEqual([A])
        expect(keys.includes(B)).toBe(false)
        expect(listDir(dir)).toEqual([knownKeysModule.KEYS_NAME])
    })

    test('a write fault throws, leaves the memory unchanged and removes the temp', () => {
        const { keys, rec, dir } = rigOf()
        rec.fail('fsyncSync', 'keys-tmp', { code: 'EIO' })
        expect(() => keys.replace([A])).toThrow()
        expect(keys.list()).toEqual([])
        expect(existsSync(join(dir, knownKeysModule.KEYS_NAME))).toBe(false)
        expect(listDir(dir)).toEqual([])
    })

    test('a list that is not an array of strings throws before any fs call', () => {
        const { keys, rec } = rigOf()
        expect(() => keys.replace('x')).toThrow()
        expect(() => keys.replace([A, 5])).toThrow()
        expect(rec.log).toEqual([])
    })

    test('the list handed out is a copy', () => {
        const { keys } = rigOf()
        keys.replace([A])
        keys.list().push(B)
        expect(keys.list()).toEqual([A])
    })
})
