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

import { renderCbsReference } from '../cbsReference'
import { composeSkillFile, splitSkillText } from '../../skills/frontmatter'
import { bundledFor } from '../../skills/registry'
import { collectMacroEntries } from '../../studio/longText/macroRegistry'
import type { MacroEntry } from '../../studio/longText/macroIndex'

const FILE = path.join(process.cwd(), 'src/ts/skills/bundled/cbs-functions/SKILL.md')
const NAME = 'cbs-functions'

describe('cbs-functions skill', () => {
    const entries = collectMacroEntries()

    test('T-G1 the checked-in file equals the generator output for the live table', () => {
        const generated = renderCbsReference(entries)
        if (process.env.IRIS_WRITE_CBS_REFERENCE === '1') {
            const description = bundledFor('iris').find((skill) => skill.name === NAME)?.description ?? ''
            writeFileSync(FILE, composeSkillFile(NAME, description, generated))
        }
        const split = splitSkillText(readFileSync(FILE, 'utf-8'))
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
})
