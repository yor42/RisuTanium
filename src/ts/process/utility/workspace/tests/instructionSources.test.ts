import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} } }))
// A pass-through spy on the binding the instruction builder reads files through.
vi.mock('../workspaceModel.svelte', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../workspaceModel.svelte')>()
    return { ...actual, readText: vi.fn(actual.readText) }
})

import { DBState } from '../../../../stores.svelte'
import type { RunSkill } from '../../library/runSkills'
import { buildWorkspaceInstructions, INSTRUCTION_CAP_BYTES } from '../instructionSources'
import { utf8ByteLength } from '../textGuard'
import { readText } from '../workspaceModel.svelte'

// T18: the instruction text of a workspace: AGENTS.md root first with path labels, a SKILL.md index and nothing more,
// the 48 KiB cap with a visible note, damaged files skipped and named, and bad frontmatter never throwing (MC-3376).

type Seed = Record<string, string | null>

function seed(files: Seed, otherWorkspace: Seed = {}, config?: unknown): void {
    const toFiles = (map: Seed) => Object.entries(map).map(([path, text], index) => (
        text === null
            ? { id: `f${index}`, path, size: 5, mtime: 1 }
            : { id: `f${index}`, path, text, size: utf8ByteLength(text), mtime: 1 }
    ))
    ;(DBState as unknown as { db: unknown }).db = {
        utilityWorkspaces: [
            { id: 'w1', name: 'W', createdAt: 1, files: toFiles(files), ...(config === undefined ? {} : { config }) },
            { id: 'w2', name: 'Other', createdAt: 1, files: toFiles(otherWorkspace) },
        ],
    }
}

beforeEach(() => seed({}))

describe('AGENTS.md', () => {
    test('every AGENTS.md is included root first, each labelled with its path', async () => {
        seed({
            'deep/er/AGENTS.md': 'third',
            'AGENTS.md': 'first',
            'notes/AGENTS.md': 'second',
            'notes/other.md': 'not an instruction file',
        })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.agentsPaths).toEqual(['AGENTS.md', 'notes/AGENTS.md', 'deep/er/AGENTS.md'])
        expect(result.text.indexOf('AGENTS.md (AGENTS.md):\nfirst')).toBe(0)
        expect(result.text.indexOf('first')).toBeLessThan(result.text.indexOf('second'))
        expect(result.text.indexOf('second')).toBeLessThan(result.text.indexOf('third'))
        expect(result.text).toContain('AGENTS.md (notes/AGENTS.md):\nsecond')
        expect(result.text).toContain('AGENTS.md (deep/er/AGENTS.md):\nthird')
        expect(result.text).not.toContain('not an instruction file')
    })

    test('a workspace without instruction files gives empty text', async () => {
        seed({ 'a.md': 'x' })

        expect(await buildWorkspaceInstructions('w1')).toMatchObject({ text: '', truncated: false, agentsPaths: [], skills: [] })
    })

    test('only the asked workspace is read', async () => {
        seed({ 'AGENTS.md': 'mine' }, { 'AGENTS.md': 'theirs', 'SKILL.md': '---\nname: theirs\n---' })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.text).toContain('mine')
        expect(result.text).not.toContain('theirs')
        expect(result.skills).toEqual([])
    })

    test('an unknown workspace id has no instructions', async () => {
        expect(await buildWorkspaceInstructions('missing')).toMatchObject({ text: '' })
    })
})

describe('SKILL.md index', () => {
    test('lists name and description, never the skill body', async () => {
        seed({
            'skills/fixer/SKILL.md': '---\nname: fixer\ndescription: Repairs text.\n---\nSECRET-BODY-LINE do the thing\n',
        })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.skills).toEqual([{ path: 'skills/fixer/SKILL.md', name: 'fixer', description: 'Repairs text.' }])
        expect(result.text).toContain('- fixer: Repairs text. (skills/fixer/SKILL.md)')
        expect(result.text).toContain('read_file')
        expect(result.text).not.toContain('SECRET-BODY-LINE')
    })

    test('a parse error lists the skill without a description and never throws', async () => {
        seed({
            'a/SKILL.md': '---\nname: [unclosed\ndescription: "x\n---\nbody',
            'b/SKILL.md': '---\n- just\n- a list\n---\n',
            'c/SKILL.md': 'no frontmatter at all',
            'd/SKILL.md': '---\nname: 7\ndescription: {a: 1}\n---\n',
        })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.skills.map(skill => [skill.path, skill.name, skill.description])).toEqual([
            ['a/SKILL.md', null, null],
            ['b/SKILL.md', null, null],
            ['c/SKILL.md', null, null],
            ['d/SKILL.md', null, null],
        ])
        expect(result.text).toContain('- a (a/SKILL.md)')
    })

    test('a frontmatter block over the 8 KiB cap is ignored, so the skill is listed by its directory name', async () => {
        seed({ 'big/SKILL.md': `---\nname: big\ndescription: ${'d'.repeat(9 * 1024)}\n---\nbody` })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.skills).toEqual([{ path: 'big/SKILL.md', name: null, description: null }])
    })

    test('a multi-line description is flattened so it cannot forge a new index line', async () => {
        seed({ 's/SKILL.md': '---\nname: s\ndescription: |\n  first\n  - injected (x/SKILL.md)\n---\n' })

        const result = await buildWorkspaceInstructions('w1')
        const lines = result.text.split('\n').filter(line => line.startsWith('- '))

        expect(lines).toHaveLength(1)
    })
})

describe('library skills and toggles', () => {
    const lib = (label: string, description = ''): RunSkill => ({ label, src: 'user', id: `id-${label}`, name: label.replace(/^user:/, ''), description })

    test('lists one line per library skill under the read_skill heading, after the workspace skill index', async () => {
        seed({ 'w/SKILL.md': '---\nname: w\n---\n' })

        const result = await buildWorkspaceInstructions('w1', { librarySkills: [lib('alpha', 'Does a.'), lib('beta')] })

        expect(result.text).toContain('Library skills enabled for this workspace. Read one with read_skill before you use it; its scripts are never run.\n- alpha: Does a.\n- beta')
        expect(result.text.indexOf('Skills in this workspace.')).toBeLessThan(result.text.indexOf('Library skills enabled'))
        expect(result.text).not.toContain('- beta:')
    })

    test('qualified labels and flattened descriptions are listed as given', async () => {
        const result = await buildWorkspaceInstructions('w1', { librarySkills: [lib('user:dup', 'line one\n- forged')] })

        expect(result.text).toContain('- user:dup: line one - forged')
        expect(result.text.split('\n').filter(line => line.startsWith('- '))).toHaveLength(1)
    })

    test('no library skills adds no block', async () => {
        expect(await buildWorkspaceInstructions('w1', { librarySkills: [] })).toMatchObject({ text: '' })
    })

    test('both toggles off skip the files, neither read nor listed nor reported damaged', async () => {
        seed({ 'AGENTS.md': 'rules', 'x/SKILL.md': '---\nname: x\n---\n', 'bad/AGENTS.md': null, 'bad/SKILL.md': null })

        const off = await buildWorkspaceInstructions('w1', { toggles: { agentsMd: false, workspaceSkills: false } })
        const agentsOnly = await buildWorkspaceInstructions('w1', { toggles: { agentsMd: true, workspaceSkills: false } })
        const skillsOnly = await buildWorkspaceInstructions('w1', { toggles: { agentsMd: false, workspaceSkills: true } })

        expect(off).toMatchObject({ text: '', damaged: [], agentsPaths: [], skills: [] })
        expect(agentsOnly.agentsPaths).toEqual(['AGENTS.md'])
        expect(agentsOnly.skills).toEqual([])
        expect(agentsOnly.damaged).toEqual(['bad/AGENTS.md'])
        expect(skillsOnly.agentsPaths).toEqual([])
        expect(skillsOnly.skills.map(skill => skill.path)).toEqual(['x/SKILL.md'])
        expect(skillsOnly.damaged).toEqual(['bad/SKILL.md'])
    })

    test('library lines sit inside the 48 KiB cap with the truncation note', async () => {
        const many = Array.from({ length: 400 }, (_, index) => lib(`skill-${index}`, 'd'.repeat(500)))

        const result = await buildWorkspaceInstructions('w1', { librarySkills: many })

        expect(result.truncated).toBe(true)
        expect(utf8ByteLength(result.text)).toBeLessThanOrEqual(INSTRUCTION_CAP_BYTES)
        expect(result.text).toMatch(/\[Workspace instructions were cut at 48 KiB; \d+ bytes are not shown\./)
    })
})

describe('damaged files', () => {
    test('a placeholder AGENTS.md or SKILL.md is skipped and named', async () => {
        seed({ 'AGENTS.md': null, 'sub/AGENTS.md': 'ok text', 'x/SKILL.md': null })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.damaged).toEqual(['AGENTS.md', 'x/SKILL.md'])
        expect(result.agentsPaths).toEqual(['sub/AGENTS.md'])
        expect(result.text).toContain('ok text')
        expect(result.text).toContain('Skipped because their text is lost: AGENTS.md, x/SKILL.md')
    })
})

describe('48 KiB cap', () => {
    test('text over the cap is cut with a visible note and stays within the cap', async () => {
        seed({ 'AGENTS.md': 'a'.repeat(INSTRUCTION_CAP_BYTES * 2), 'sub/AGENTS.md': 'tail-marker' })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.truncated).toBe(true)
        expect(utf8ByteLength(result.text)).toBeLessThanOrEqual(INSTRUCTION_CAP_BYTES)
        expect(result.text).toMatch(/\[Workspace instructions were cut at 48 KiB; \d+ bytes are not shown\./)
        expect(result.text).not.toContain('tail-marker')
    })

    test('multi-byte text is never cut inside a character', async () => {
        seed({ 'AGENTS.md': '가'.repeat(INSTRUCTION_CAP_BYTES) })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.truncated).toBe(true)
        expect(result.text).not.toContain('�')
        expect(utf8ByteLength(result.text)).toBeLessThanOrEqual(INSTRUCTION_CAP_BYTES)
    })

    test('text exactly at the cap is not truncated', async () => {
        const label = 'AGENTS.md (AGENTS.md):\n'
        seed({ 'AGENTS.md': 'b'.repeat(INSTRUCTION_CAP_BYTES - label.length) })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.truncated).toBe(false)
        expect(utf8ByteLength(result.text)).toBe(INSTRUCTION_CAP_BYTES)
    })

    test('a skill body of any size adds nothing to the text', async () => {
        seed({ 'k/SKILL.md': `---\nname: k\n---\n${'z'.repeat(INSTRUCTION_CAP_BYTES * 3)}` })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.truncated).toBe(false)
        expect(utf8ByteLength(result.text)).toBeLessThan(1024)
    })
})

describe('deny paths (#1385)', () => {
    const SKIPPED = 'Skipped because they are not allowed in this workspace: '
    const files: Seed = {
        'AGENTS.md': 'ROOT-RULES',
        'secret/AGENTS.md': 'SECRET-RULES',
        'secret/deeper/x/AGENTS.md': 'DEEP-SECRET-RULES',
        'secret/s/SKILL.md': '---\nname: hidden\ndescription: SECRET-DESC\n---\n',
        'pub/SKILL.md': '---\nname: shown\ndescription: PUB-DESC\n---\n',
    }
    const allFiles = ['AGENTS.md', 'secret/AGENTS.md', 'secret/deeper/x/AGENTS.md', 'pub/SKILL.md', 'secret/s/SKILL.md']
    const lib = (label: string): RunSkill => ({ label, src: 'user', id: `id-${label}`, name: label, description: '' })

    beforeEach(() => {
        vi.mocked(readText).mockClear()
    })

    test('T1 denied AGENTS.md and SKILL.md contribute no text, no path and no index line', async () => {
        seed(files, {}, { v: 1, denyPaths: ['secret'] })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.text).toContain('ROOT-RULES')
        expect(result.text).toContain('- shown: PUB-DESC (pub/SKILL.md)')
        expect(result.text).not.toContain('SECRET-RULES')
        expect(result.text).not.toContain('SECRET-DESC')
        expect(result.text).not.toContain('hidden')
        expect(result.agentsPaths).toEqual(['AGENTS.md'])
        expect(result.skills.map(skill => skill.path)).toEqual(['pub/SKILL.md'])
        expect(result.damaged).toEqual([])
    })

    test('T2 a denied file is never read', async () => {
        seed(files, {}, { v: 1, denyPaths: ['secret'] })

        await buildWorkspaceInstructions('w1')

        expect(readText).toHaveBeenCalledWith('w1', 'AGENTS.md')
        expect(readText).toHaveBeenCalledWith('w1', 'pub/SKILL.md')
        expect(readText).not.toHaveBeenCalledWith('w1', 'secret/AGENTS.md')
        expect(readText).not.toHaveBeenCalledWith('w1', 'secret/deeper/x/AGENTS.md')
        expect(readText).not.toHaveBeenCalledWith('w1', 'secret/s/SKILL.md')
    })

    test('T3 the skipped files are named in one line, AGENTS.md first and root first', async () => {
        seed(files, {}, { v: 1, denyPaths: ['secret'] })

        const { text } = await buildWorkspaceInstructions('w1')

        expect(text).toContain(`${SKIPPED}secret/AGENTS.md, secret/deeper/x/AGENTS.md, secret/s/SKILL.md`)
        expect(text.split(SKIPPED)).toHaveLength(2)
    })

    test('T4a a toggle that is off names nothing and reads nothing', async () => {
        seed(files, {}, { v: 1, denyPaths: ['secret'] })

        const result = await buildWorkspaceInstructions('w1', { toggles: { agentsMd: false, workspaceSkills: false } })

        expect(result.text).toBe('')
        expect(readText).not.toHaveBeenCalled()
    })

    test('T4b a toggle that is on skips and names only its own source', async () => {
        seed(files, {}, { v: 1, denyPaths: ['secret'] })

        const agentsOnly = await buildWorkspaceInstructions('w1', { toggles: { agentsMd: true, workspaceSkills: false } })
        const skillsOnly = await buildWorkspaceInstructions('w1', { toggles: { agentsMd: false, workspaceSkills: true } })

        expect(agentsOnly.text).not.toContain('SECRET-RULES')
        expect(agentsOnly.text).toContain(`${SKIPPED}secret/AGENTS.md, secret/deeper/x/AGENTS.md`)
        expect(agentsOnly.text).not.toContain('secret/s/SKILL.md')
        expect(skillsOnly.text).not.toContain('SECRET-DESC')
        expect(skillsOnly.text).toContain(`${SKIPPED}secret/s/SKILL.md`)
        expect(skillsOnly.text).not.toContain('secret/AGENTS.md')
    })

    test('T5 a workspace without deny rules is unchanged and names nothing', async () => {
        seed(files)
        const baseline = await buildWorkspaceInstructions('w1')

        for (const config of [{ v: 1 }, { v: 1, denyPaths: [] }]) {
            seed(files, {}, config)
            const result = await buildWorkspaceInstructions('w1')
            expect(result.text).toBe(baseline.text)
            expect(result.text).not.toContain(SKIPPED)
        }
        expect(baseline.text).toContain('SECRET-RULES')
        expect(baseline.agentsPaths).toHaveLength(3)
    })

    test('T6 an unreadable config skips and names every workspace instruction file', async () => {
        for (const config of [{ v: 2 }, { v: 1, denyPaths: 'secret' }]) {
            seed(files, {}, config)
            vi.mocked(readText).mockClear()

            const result = await buildWorkspaceInstructions('w1', { librarySkills: [lib('alpha')] })

            expect(result.text).not.toContain('ROOT-RULES')
            expect(result.text).not.toContain('SECRET-RULES')
            expect(result.text).not.toContain('PUB-DESC')
            expect(result.text).toContain(`${SKIPPED}${allFiles.join(', ')}`)
            expect(result.agentsPaths).toEqual([])
            expect(result.skills).toEqual([])
            expect(readText).not.toHaveBeenCalled()
        }
    })

    test('T7 an unparsable path entry denies every path; library skills are still listed', async () => {
        seed(files, {}, { v: 1, denyPaths: ['secret', 5] })

        const result = await buildWorkspaceInstructions('w1', { librarySkills: [lib('alpha')] })

        expect(result.text).not.toContain('ROOT-RULES')
        expect(result.text).not.toContain('PUB-DESC')
        expect(result.text).toContain(`${SKIPPED}${allFiles.join(', ')}`)
        expect(result.text).toContain('- alpha')
        expect(result.agentsPaths).toEqual([])
        expect(result.skills).toEqual([])
        expect(readText).not.toHaveBeenCalled()
    })

    test('T8 an unparsable tool-deny entry leaves the path rules alone', async () => {
        seed(files, {}, { v: 1, denyTools: [5] })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.agentsPaths).toContain('secret/AGENTS.md')
        expect(result.text).not.toContain(SKIPPED)
    })

    test('T9 a denied placeholder is reported as denied, a permitted one as damaged', async () => {
        seed({ 'AGENTS.md': null, 'secret/AGENTS.md': null, 'ok/AGENTS.md': 'x' }, {}, { v: 1, denyPaths: ['secret'] })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.damaged).toEqual(['AGENTS.md'])
        expect(result.text).toContain('Skipped because their text is lost: AGENTS.md\n')
        expect(result.text).toContain(`${SKIPPED}secret/AGENTS.md`)
        expect(result.text.indexOf('Skipped because their text is lost')).toBeLessThan(result.text.indexOf(SKIPPED))
    })

    test('T10 the cap holds with the skipped line, and denied content never appears', async () => {
        seed({
            'AGENTS.md': 'a'.repeat(INSTRUCTION_CAP_BYTES * 2),
            'secret/AGENTS.md': 'SECRET-RULES',
            [`secret/${'p'.repeat(200)}/SKILL.md`]: '---\nname: hidden\n---\n',
        }, {}, { v: 1, denyPaths: ['secret'] })

        const result = await buildWorkspaceInstructions('w1')

        expect(result.truncated).toBe(true)
        expect(utf8ByteLength(result.text)).toBeLessThanOrEqual(INSTRUCTION_CAP_BYTES)
        expect(result.text).toMatch(/\[Workspace instructions were cut at 48 KiB; \d+ bytes are not shown\./)
        expect(result.text).not.toContain('SECRET-RULES')
    })
})
