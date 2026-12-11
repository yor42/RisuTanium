// @vitest-environment node
/**
 * Importing the bundled skills registry builds nothing: the ten frontmatter parses and SHA-256 runs happen on the first
 * `bundledFor` call and run once. The built registry keeps its order and its content hashes.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'

const BUNDLED_DIR = join(__dirname, '..', 'bundled')
const ORDER = ['cbs-basics', 'cbs-common', 'cbs-functions', 'triggers-and-scripts', 'regex-scripts', 'lorebook', 'lua-api', 'bot-patterns', 'modules', 'app-howto']

async function loadWithSplitSpy() {
    vi.resetModules()
    const split = vi.fn()
    vi.doMock('../frontmatter', async () => {
        const actual = await vi.importActual<typeof import('../frontmatter')>('../frontmatter')
        return { ...actual, splitSkillText: (text: string) => { split(); return actual.splitSkillText(text) } }
    })
    const registry = await import('../registry')
    return { registry, split }
}

afterEach(() => {
    vi.doUnmock('../frontmatter')
})

describe('lazy bundled skills registry', () => {
    test('importing the registry parses no frontmatter', async () => {
        const { split } = await loadWithSplitSpy()
        expect(split).not.toHaveBeenCalled()
    })

    test('the first bundledFor call parses each skill once and later calls reuse the result', async () => {
        const { registry, split } = await loadWithSplitSpy()
        const first = registry.bundledFor('iris')
        expect(split).toHaveBeenCalledTimes(ORDER.length)
        expect(registry.bundledFor('iris')[0]).toBe(first[0])
        registry.bundledFor('workspace')
        expect(split).toHaveBeenCalledTimes(ORDER.length)
    })

    test('importing irisSkills parses nothing until a skill is requested', async () => {
        const { split } = await loadWithSplitSpy()
        const iris = await import('../../iris/irisSkills')
        expect(split).not.toHaveBeenCalled()
        expect(iris.irisSkills().map((skill) => skill.name)).toEqual(ORDER)
        expect(split).toHaveBeenCalledTimes(ORDER.length)
    })

    test('the listing order and every content hash match the files on disk', async () => {
        const { registry } = await loadWithSplitSpy()
        const skills = registry.bundledFor('iris')
        expect(skills.map((skill) => skill.name)).toEqual(ORDER)
        for (const skill of skills) {
            const text = readFileSync(join(BUNDLED_DIR, skill.name, 'SKILL.md'), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n')
            expect(skill.hash, skill.name).toBe(createHash('sha256').update(`SKILL.md\0${text}\0`, 'utf8').digest('hex'))
        }
    })
})
