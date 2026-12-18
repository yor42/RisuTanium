/**
 * S0 (D2-0, MC-9281): the run owner sets the tool loop's `advertised` and `folder` (and, later, `grants`) in one place,
 * `applyTurnScope`, called in the same synchronous step as `buildTurnScope` and before any workspace text is read. A
 * second writer, or an await between building and applying, would let a call see one field without the other or let
 * workspace text change what the run may call.
 *
 * Scoped to `utilityConversation.svelte.ts` and `turnScope.ts`; Iris has its own run owner and loop and is not covered.
 * The guard reads source text, so aliasing (bracket access, `Object.assign`) evades it; the request checks of the
 * Utility suites (`expectScopedRequests`) carry the behaviour. This file imports nothing from `turnScope.ts`, so a
 * missing seam fails an assertion, not the import.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const UTILITY_DIR = resolve(__dirname, '..')
const OWNER_PATH = resolve(UTILITY_DIR, 'utilityConversation.svelte.ts')
const SCOPE_PATH = resolve(UTILITY_DIR, 'turnScope.ts')

/** Block comments, and `//` comments that start a line, so a doc comment naming a writer neither trips nor satisfies a rule. */
function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** An assignment to `advertised`, `folder` or `grants` on any receiver, including the logical assignment forms. */
const WRITER = /\.\s*(advertised|folder|grants)\s*(?:=(?![=>])|\?\?=|\|\|=|&&=)/g

function writers(source: string): Array<{ text: string, index: number }> {
    return [...source.matchAll(WRITER)].map((match) => ({ text: match[0], index: match.index ?? -1 }))
}

/** The brace-matched body of `export function applyTurnScope(`, with its start and end offsets, or null. */
function applyBody(source: string): { start: number, end: number, header: string, body: string } | null {
    const at = source.indexOf('export function applyTurnScope(')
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
                const lineStart = source.lastIndexOf('\n', at) + 1
                return { start: open, end: i, header: source.slice(lineStart, open), body: source.slice(open, i + 1) }
            }
        }
    }
    return null
}

describe('S0: the turn scope has one writer', () => {
    test('the run owner assigns no advertised, folder or grants field itself', () => {
        const owner = stripComments(readFileSync(OWNER_PATH, 'utf8'))

        expect(writers(owner).map((writer) => writer.text)).toEqual([])
    })

    test('in turnScope.ts every such assignment is inside a synchronous applyTurnScope', () => {
        expect(existsSync(SCOPE_PATH), 'the turnScope seam is missing').toBe(true)
        const scope = stripComments(readFileSync(SCOPE_PATH, 'utf8'))
        const body = applyBody(scope)

        expect(body, 'applyTurnScope is missing').not.toBeNull()
        if (body === null) {
            return
        }
        expect(body.header).not.toMatch(/\basync\b/)
        expect(body.header).toMatch(/\):\s*void\s*$/)
        expect(body.body).not.toMatch(/\bawait\b/)
        const found = writers(scope)
        expect(found.length).toBeGreaterThan(0)
        expect(found.filter((writer) => writer.index < body.start || writer.index > body.end).map((writer) => writer.text)).toEqual([])
    })

    test('the run owner applies each scope it builds with no await between, before any workspace text is read', () => {
        const owner = stripComments(readFileSync(OWNER_PATH, 'utf8'))
        const builds = [...owner.matchAll(/\bbuildTurnScope\(/g)].map((match) => match.index ?? -1)

        expect(builds.length, 'no buildTurnScope call').toBeGreaterThan(0)
        expect(owner).not.toMatch(/\bawait\s+buildTurnScope\b/)
        for (const build of builds) {
            const apply = owner.indexOf('applyTurnScope(', build)
            expect(apply, 'no applyTurnScope call after buildTurnScope').toBeGreaterThan(build)
            expect(owner.slice(build, apply)).not.toMatch(/\bawait\b/)
        }
        const firstApply = owner.indexOf('applyTurnScope(')
        for (const reader of ['await buildWorkspaceInstructions(', 'await readPinnedSkill(']) {
            const at = owner.indexOf(reader)
            expect(at, `${reader} not found`).toBeGreaterThan(-1)
            expect(firstApply).toBeLessThan(at)
        }
    })

    test('the main request takes its tools and its streaming value from the scope', () => {
        const owner = stripComments(readFileSync(OWNER_PATH, 'utf8'))

        expect(owner).toMatch(/\btools: scope\.tools\b/)
        expect(owner).toMatch(/\buseStreaming: scope\.useStreaming\b/)
        expect(owner).not.toMatch(/tools\.length === 0/)
    })
})
