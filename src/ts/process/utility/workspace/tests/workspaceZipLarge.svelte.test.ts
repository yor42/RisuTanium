/**
 * A full workspace exports and imports again, and the archive bounds follow the workspace limits. The database is a
 * `$state` object, as the page holds it, and every archive is built by fflate `zipSync`.
 */
import { zipSync } from 'fflate'
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

import { DBState } from '../../../../stores.svelte'
import { readWorkspaceFiles, WORKSPACE_LIMITS, type WorkspaceLimits } from '../workspaceModel.svelte'
import { exportWorkspaceZip, importZipIntoWorkspace } from '../workspaceZip'

const MIB = 1024 * 1024
const HIGHEST: WorkspaceLimits = { fileBytes: 16 * MIB, workspaceBytes: 1000 * MIB, workspaceFiles: 10_000, totalBytes: 1000 * MIB }
const replace = async () => 'replace' as const

function seed(files: UtilityWorkspace['files']): void {
    DBState.db = {
        utilityWorkspaces: [
            { id: 'from', name: 'From', createdAt: 1, files },
            { id: 'to', name: 'To', createdAt: 1, files: [] },
        ],
    } as unknown as Database
}

const contents = (id: string) => readWorkspaceFiles(id).map(file => [file.path, file.text])

beforeEach(() => seed([]))

describe('10,000 files', () => {
    test('export and import again with equal paths and texts', { timeout: 120_000 }, async () => {
        seed(Array.from({ length: 10_000 }, (_, index) => {
            const text = `file ${index}`
            return { id: `f${index}`, path: `dir${index % 50}/f${index}.md`, text, size: text.length, mtime: 1 }
        }))
        const exported = exportWorkspaceZip('from')
        if (exported.ok === false) {
            throw new Error(exported.reason)
        }
        const result = await importZipIntoWorkspace('to', exported.bytes, replace, undefined, HIGHEST)
        expect(result).toMatchObject({ ok: true, refused: [] })
        expect(contents('to')).toEqual(contents('from'))
    })

    test('an archive that also lists 500 directories is accepted under a 10,000-file limit and refused under the starting one', { timeout: 120_000 }, async () => {
        const entries: Record<string, Uint8Array> = {}
        for (let dir = 0; dir < 500; dir++) {
            entries[`d${dir}/`] = new Uint8Array(0)
        }
        for (let index = 0; index < 10_000; index++) {
            entries[`d${index % 500}/f${index}.md`] = new Uint8Array([120])
        }
        const zip = zipSync(entries)
        expect(await importZipIntoWorkspace('to', zip, replace)).toMatchObject({ ok: false, reason: 'archive', archive: 'too-many-entries' })
        const result = await importZipIntoWorkspace('to', zip, replace, undefined, HIGHEST)
        expect(result).toMatchObject({ ok: true, refused: [] })
        expect(readWorkspaceFiles('to')).toHaveLength(10_000)
    })
})

describe('more than 100 MiB unpacked', () => {
    test('is accepted under a higher workspace limit and refused under the starting one', { timeout: 180_000 }, async () => {
        const one = new Uint8Array(MIB).fill(97)
        const zip = zipSync(Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`f${index}.md`, one])))
        expect(await importZipIntoWorkspace('to', zip, replace, undefined, WORKSPACE_LIMITS)).toMatchObject({ ok: false, reason: 'archive', archive: 'unpacked-too-large' })
        const result = await importZipIntoWorkspace('to', zip, replace, undefined, HIGHEST)
        expect(result).toMatchObject({ ok: true, refused: [] })
        expect(readWorkspaceFiles('to')).toHaveLength(101)
    })
})
