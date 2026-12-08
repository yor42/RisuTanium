// @vitest-environment node
/**
 * The CBS function reference skill is generated from the app's CBS function table. The checked-in file must equal what
 * the generator makes from the live table, so adding, renaming or rewording a CBS function without regenerating fails here.
 * Regenerate with `IRIS_WRITE_CBS_REFERENCE=1 node node_modules/vitest/vitest.mjs run src/ts/iris/tests/irisCbsReference.test.ts`.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

vi.mock(import('src/ts/stores.svelte'), () => ({
    CurrentTriggerIdStore: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))

import { COMMON_CBS_FUNCTIONS, missingCommonCbsFunctions, renderCbsReference, renderCommonCbsReference } from '../cbsReference'
import { composeSkillFile, splitSkillText } from '../../skills/frontmatter'
import { bundledFor } from '../../skills/registry'
import { collectMacroEntries } from '../../studio/longText/macroRegistry'
import type { MacroEntry } from '../../studio/longText/macroIndex'

const GENERATED_SKILLS: { name: string, render: (entries: readonly MacroEntry[]) => string }[] = [
    { name: 'cbs-functions', render: renderCbsReference },
    { name: 'cbs-common', render: renderCommonCbsReference },
]
const fileOf = (name: string): string => path.join(process.cwd(), `src/ts/skills/bundled/${name}/SKILL.md`)

const entryOf = (name: string): MacroEntry => ({ name, aliases: [], summary: 'Synthetic.', usage: `{{${name}}}`, docOnly: false, internalOnly: false, blockSyntax: false, deprecated: null })

describe('generated CBS skills', () => {
    const entries = collectMacroEntries()

    test.each(GENERATED_SKILLS)('T-G1 the checked-in $name file equals the generator output for the live table', ({ name, render }) => {
        const generated = render(entries)
        if (process.env.IRIS_WRITE_CBS_REFERENCE === '1') {
            const description = bundledFor('iris').find((skill) => skill.name === name)?.description ?? ''
            writeFileSync(fileOf(name), composeSkillFile(name, description, generated))
        }
        const split = splitSkillText(readFileSync(fileOf(name), 'utf-8'))
        expect(split.ok).toBe(true)
        expect(split.ok ? split.body : null).toBe(generated)
    })

    test('T-G2 every public function of the table appears, and no internal one does', () => {
        const text = renderCbsReference(entries)
        const publicEntries = entries.filter((entry) => !entry.internalOnly)
        expect(publicEntries.length).toBeGreaterThan(100)
        for (const entry of publicEntries) {
            expect(text, entry.name).toContain(`{{${entry.name}}}`)
        }
        for (const entry of entries.filter((candidate) => candidate.internalOnly)) {
            expect(text, entry.name).not.toContain(`{{${entry.name}}}`)
        }
    })

    test('T-G3 the output is deterministic and independent of registration order', () => {
        expect(renderCbsReference(entries)).toBe(renderCbsReference(entries.slice().reverse()))
        expect(renderCbsReference(entries)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    })

    test('T-G4 a table that gains or loses a function changes the output (the guard bites)', () => {
        const extra: MacroEntry = { name: 'zzextra', aliases: ['zz2'], summary: 'Added.', usage: '{{zzextra}}', docOnly: false, internalOnly: false, blockSyntax: false, deprecated: null }
        const base = renderCbsReference(entries)
        expect(renderCbsReference([...entries, extra])).not.toBe(base)
        expect(renderCbsReference(entries.slice(1))).not.toBe(base)
        expect(renderCbsReference([...entries, extra])).toContain('`{{zzextra}}` (also `zz2`): Added. Usage: `{{zzextra}}`')
    })

    test('T-G6 the parser-handled call, arg, #func and #code are listed as documentation-only entries with a usage', () => {
        const text = renderCbsReference(entries)
        for (const name of ['call', 'arg', '#func', '#code']) {
            const live = entries.filter((entry) => entry.name === name && !entry.internalOnly)
            expect(live.length, name).toBe(1)
            expect(live[0].docOnly, name).toBe(true)
            expect(live[0].usage, name).toBeTruthy()
            expect(text, name).toContain('`{{' + name + '}}`: ')
        }
        expect(text).not.toContain('not listed here')
    })

    test('T-G5 every name of the common list is one public function of the live table, and none repeats', () => {
        expect(new Set(COMMON_CBS_FUNCTIONS).size).toBe(COMMON_CBS_FUNCTIONS.length)
        expect(missingCommonCbsFunctions(entries)).toEqual([])
        for (const name of COMMON_CBS_FUNCTIONS) {
            const live = entries.filter((entry) => entry.name === name && !entry.internalOnly)
            expect(live.length, name).toBe(1)
        }
    })

    test('T-G5 the common text holds exactly the listed functions', () => {
        const text = renderCommonCbsReference(entries)
        for (const name of COMMON_CBS_FUNCTIONS) {
            expect(text, name).toContain(`{{${name}}}`)
        }
        const listed = text.split('\n').filter((line) => line.startsWith('- '))
        expect(listed).toHaveLength(COMMON_CBS_FUNCTIONS.length)
    })

    test('T-G3b the common output is deterministic, independent of registration order and carries no date', () => {
        expect(renderCommonCbsReference(entries)).toBe(renderCommonCbsReference(entries.slice().reverse()))
        expect(renderCommonCbsReference(entries)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    })

    test('T-G6 a table that loses or gains a function changes the common output and is reported by name (the guard bites)', () => {
        const base = renderCommonCbsReference(entries)
        expect(renderCommonCbsReference(entries.filter((entry) => entry.name !== 'char'))).not.toBe(base)
        expect(missingCommonCbsFunctions(entries.filter((entry) => entry.name !== 'char'))).toEqual(['char'])
        const changed = entries.map((entry) => entry.name === 'char' ? { ...entry, summary: `${entry.summary} Changed.` } : entry)
        expect(renderCommonCbsReference(changed)).not.toBe(base)
        expect(renderCommonCbsReference([...entries, entryOf('zzextra')])).toBe(base)
    })

    test('T-G6 an internal entry named like a listed function is neither listed nor counted as live', () => {
        const withoutChar = entries.filter((entry) => entry.name !== 'char')
        const internal: MacroEntry = { ...entryOf('char'), internalOnly: true }
        const text = renderCommonCbsReference([...withoutChar, internal])
        expect(text).not.toContain('{{char}}')
        expect(missingCommonCbsFunctions([...withoutChar, internal])).toEqual(['char'])
    })
})
