/**
 * U1 (D1-3a, invariant 14): undo-mode handles have one door. Only `openUndoRun` sends `undo` to `folder_run_open`, only the
 * undo UI module may import it, and only `folderGrants.ts` names the command. The guard reads source text, so aliasing (a
 * re-export, a wrapper that calls `openUndoRun`) evades it; the behaviour test `open_folder_run_never_sends_undo` carries
 * the other half.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const SRC_DIR = resolve(__dirname, '..', '..', '..', '..', '..')
const GRANTS_PATH = resolve(SRC_DIR, 'ts', 'process', 'mcp', 'folder', 'folderGrants.ts')
const UNDO_UI = 'lib/Utility/folderUndoRun.svelte.ts'

function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(dir, entry.name)
        if (entry.isDirectory()) {
            return entry.name === 'tests' || entry.name === 'node_modules' ? [] : sources(path)
        }
        return /\.(ts|svelte)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
    })
}

const relative = (path: string): string => path.slice(SRC_DIR.length + 1).replaceAll('\\', '/')

/** The brace-matched body of `export function openUndoRun(`, or null. */
function undoBody(source: string): { start: number, end: number } | null {
    const at = source.indexOf('export function openUndoRun(')
    if (at === -1) {
        return null
    }
    const open = source.indexOf('{', source.indexOf(')', at))
    let depth = 0
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') {
            depth++
        } else if (source[i] === '}') {
            depth--
            if (depth === 0) {
                return { start: at, end: i }
            }
        }
    }
    return null
}

describe('U1: the undo run door is single', () => {
    const files = sources(SRC_DIR).map((path) => ({ path, text: stripComments(readFileSync(path, 'utf8')) }))

    test('(a) no module but the undo UI imports openUndoRun', () => {
        const importers = files.filter((file) => file.path !== GRANTS_PATH && /\bopenUndoRun\b/.test(file.text)).map((file) => relative(file.path))

        expect(importers.filter((path) => path !== UNDO_UI)).toEqual([])
    })

    test('(b) only folderGrants.ts names folder_run_open', () => {
        expect(files.filter((file) => file.text.includes('folder_run_open')).map((file) => relative(file.path))).toEqual(['ts/process/mcp/folder/folderGrants.ts'])
    })

    test('(c) every undo key of folderGrants.ts lies inside openUndoRun', () => {
        const source = files.find((file) => file.path === GRANTS_PATH)?.text ?? ''
        const body = undoBody(source)

        expect(body, 'openUndoRun is missing').not.toBeNull()
        if (body === null) {
            return
        }
        const keys = [...source.matchAll(/\bundo\s*[:=]/g)].map((match) => match.index ?? -1)
        expect(keys.length).toBeGreaterThan(0)
        expect(keys.filter((index) => index < body.start || index > body.end)).toEqual([])
    })
})
