import { describe, expect, test } from 'vitest'
import fixture from '../../../../../../src-tauri/tests/fixtures/folder-runnable-cases.json'
import type { FolderBinding } from '../folderApproval'
import { folderRunnable, RUNNABLE_EXTENSIONS } from '../folderTier'

function nameBinding(rel: string): FolderBinding {
    return {
        tool: 'folder_write', op: 'create', rels: [rel], rootKey: 'a'.repeat(64), alias: null, handle: null, argsJson: '{}',
        preHash: 'absent', preImage: null, preSize: null, preMode: null, afterBytes: new Uint8Array(0), undo: 'keep', inPlaceRoot: false, replacements: null,
    }
}

describe('the runnable-name twin shared with the native side', () => {
    test('E4 the extension table equals the shared fixture list', () => {
        expect(fixture.v).toBe(1)
        expect([...RUNNABLE_EXTENSIONS].sort()).toEqual([...fixture.extensions].sort())
    })

    test('E4 every shared fixture name gets the same verdict as the native twin', () => {
        expect(fixture.cases.length).toBeGreaterThan(60)
        for (const row of fixture.cases) {
            expect(folderRunnable(nameBinding(row.name)), JSON.stringify(row.name)).toBe(row.runnable)
        }
    })
})
