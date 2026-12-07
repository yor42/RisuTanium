// @vitest-environment node
import { parse } from 'yaml'
import { describe, expect, test } from 'vitest'
import { composeSkillFile, splitSkillText, type SkillFrontmatterResult } from '../frontmatter'
import { bundledFor } from '../registry'
import cbsBasics from '../bundled/cbs-basics/SKILL.md?raw'
import cbsCommon from '../bundled/cbs-common/SKILL.md?raw'
import cbsFunctions from '../bundled/cbs-functions/SKILL.md?raw'
import triggersAndScripts from '../bundled/triggers-and-scripts/SKILL.md?raw'
import regexScripts from '../bundled/regex-scripts/SKILL.md?raw'
import lorebook from '../bundled/lorebook/SKILL.md?raw'
import luaApi from '../bundled/lua-api/SKILL.md?raw'
import botPatterns from '../bundled/bot-patterns/SKILL.md?raw'
import modules from '../bundled/modules/SKILL.md?raw'
import appHowto from '../bundled/app-howto/SKILL.md?raw'

const file = (header: string, body = 'Body.\n'): string => `---\n${header}\n---\n${body}`
const refusal = (text: string): string | null => {
    const result = splitSkillText(text)
    return 'reason' in result ? result.reason : null
}
const okOf = (result: SkillFrontmatterResult): Extract<SkillFrontmatterResult, { ok: true }> => {
    if ('reason' in result) {
        throw new Error(`refused: ${result.reason}`)
    }
    return result
}

describe('splitSkillText', () => {
    test('T26 CRLF and LF give the same fields and body', () => {
        const lf = file('name: demo\ndescription: A demo.', 'Line one.\nLine two.\n')
        const crlf = lf.replace(/\n/g, '\r\n')
        expect(okOf(splitSkillText(crlf))).toEqual(okOf(splitSkillText(lf)))
        expect(okOf(splitSkillText(crlf)).body).toBe('Line one.\nLine two.\n')
    })

    test('T26 exactly one newline is consumed after the fence, so a leading blank line of the body stays', () => {
        expect(okOf(splitSkillText(file('name: demo\ndescription: d', '\nAfter blank.\n'))).body).toBe('\nAfter blank.\n')
        expect(okOf(splitSkillText(file('name: demo\ndescription: d', '\n\n'))).body).toBe('\n\n')
        expect(okOf(splitSkillText('---\nname: demo\ndescription: d\n---')).body).toBe('')
    })

    test('T26 a byte order mark is stripped, and text without an opening fence is refused', () => {
        expect(okOf(splitSkillText(`﻿${file('name: demo\ndescription: d')}`)).name).toBe('demo')
        expect(refusal('name: demo\ndescription: d\n')).toBe('no-frontmatter')
        expect(refusal(' ---\nname: demo\n---\n')).toBe('no-frontmatter')
    })

    test('T26 a block with no closing fence is refused, and a longer dash line does not close it', () => {
        expect(refusal('---\nname: demo\ndescription: d\n')).toBe('no-closing-fence')
        expect(refusal('---\nname: demo\ndescription: d\n----\nBody\n')).toBe('no-closing-fence')
    })

    test('T26 a header over 64 KiB is refused', () => {
        expect(refusal(file(`name: demo\ndescription: d\nfiller: ${'x'.repeat(64 * 1024)}`))).toBe('frontmatter-too-large')
        expect(refusal(file(`name: demo\ndescription: d\nfiller: ${'x'.repeat(60 * 1024)}`))).toBeNull()
        // The cap counts UTF-8 bytes: 40000 two-byte characters are 80000 bytes but only 40000 units.
        expect(refusal(file(`name: demo\ndescription: d\nfiller: ${'é'.repeat(40000)}`))).toBe('frontmatter-too-large')
    })

    test('T26+ quoted, doubled-quote, folded and trailing-newline descriptions parse', () => {
        expect(okOf(splitSkillText(file('name: demo\ndescription: "Use it: always."'))).description).toBe('Use it: always.')
        expect(okOf(splitSkillText(file("name: demo\ndescription: 'It''s fine.'"))).description).toBe("It's fine.")
        expect(okOf(splitSkillText(file('name: demo\ndescription: >-\n  folded\n  text'))).description).toBe('folded text')
        expect(okOf(splitSkillText(file('name: demo\ndescription: >\n  folded\n  text'))).description).toBe('folded text')
    })

    test('T26+ a multi-line literal description is refused as bad-description', () => {
        expect(refusal(file('name: demo\ndescription: |\n  one\n  two'))).toBe('bad-description')
    })

    test('T26+ a duplicate key, a plain colon-space scalar and invalid YAML are refused as frontmatter-invalid', () => {
        expect(refusal(file('name: demo\ndescription: a\ndescription: b'))).toBe('frontmatter-invalid')
        expect(refusal(file('name: demo\ndescription: Use it: always'))).toBe('frontmatter-invalid')
        expect(refusal(file('name: [demo\ndescription: d'))).toBe('frontmatter-invalid')
    })

    test('T26+ a field of the wrong type is refused as frontmatter-field-type', () => {
        expect(refusal(file('name: 123\ndescription: d'))).toBe('frontmatter-field-type')
        expect(refusal(file('name: demo\ndescription: [a]'))).toBe('frontmatter-field-type')
        expect(refusal(file('description: d'))).toBe('frontmatter-field-type')
        expect(refusal(file('name: demo'))).toBe('frontmatter-field-type')
    })

    test('T26+ an alias bomb beyond the alias limit is refused as frontmatter-invalid, a small use is fine', () => {
        const aliases = Array.from({ length: 150 }, () => '*a').join(', ')
        expect(refusal(file(`name: demo\ndescription: d\nbase: &a [1, 2]\nmany: [${aliases}]`))).toBe('frontmatter-invalid')
        expect(refusal(file('name: demo\ndescription: d\nbase: &a [1, 2]\nfew: [*a, *a]'))).toBeNull()
    })

    test('T26+ a header that is not a map is refused as frontmatter-not-map', () => {
        expect(refusal(file('- name\n- description'))).toBe('frontmatter-not-map')
        expect(refusal(file('just a scalar'))).toBe('frontmatter-not-map')
        expect(refusal('---\n---\nBody\n')).toBe('frontmatter-not-map')
    })

    test('T26+ name and description rules', () => {
        expect(refusal(file('name: Demo\ndescription: d'))).toBe('bad-name')
        expect(refusal(file('name: demo--x\ndescription: d'))).toBe('bad-name')
        expect(refusal(file(`name: ${'a'.repeat(41)}\ndescription: d`))).toBe('bad-name')
        expect(refusal(file(`name: ${'a'.repeat(40)}\ndescription: d`))).toBeNull()
        expect(refusal(file(`name: demo\ndescription: ${'d'.repeat(501)}`))).toBe('bad-description')
        expect(refusal(file(`name: demo\ndescription: ${'d'.repeat(500)}`))).toBeNull()
        expect(refusal(file('name: demo\ndescription: "tab\\there"'))).toBe('bad-description')
        expect(refusal(file('name: demo\ndescription: "bell\\u0007"'))).toBe('bad-description')
        expect(refusal(file('name: demo\ndescription: "   "'))).toBe('bad-description')
        expect(okOf(splitSkillText(file('name: demo\ndescription: "  padded  "'))).description).toBe('padded')
    })

    test('T26+ version is used only when it is a short string; audience and allowed-tools are never interpreted', () => {
        expect(okOf(splitSkillText(file('name: demo\ndescription: d\nversion: "1.2"'))).version).toBe('1.2')
        expect(okOf(splitSkillText(file('name: demo\ndescription: d\nversion: 3'))).version).toBeUndefined()
        expect(okOf(splitSkillText(file(`name: demo\ndescription: d\nversion: ${'v'.repeat(41)}`))).version).toBeUndefined()
        const result = okOf(splitSkillText(file('name: demo\ndescription: d\naudience: [workspace]\nallowed-tools: [write_file]')))
        expect(Object.keys(result).sort()).toEqual(['body', 'description', 'name', 'ok'])
    })

    test('T26+ no bundled skill takes its audience from frontmatter', () => {
        for (const skill of bundledFor('iris')) {
            expect(skill.audience).toEqual(['iris'])
        }
    })

    test('T27 diagnostic: the registry fields equal what the yaml package reads from every bundled header', () => {
        const sources: Record<string, string> = {
            'cbs-basics': cbsBasics,
            'cbs-common': cbsCommon,
            'cbs-functions': cbsFunctions,
            'triggers-and-scripts': triggersAndScripts,
            'regex-scripts': regexScripts,
            lorebook,
            'lua-api': luaApi,
            'bot-patterns': botPatterns,
            modules,
            'app-howto': appHowto,
        }
        const skills = bundledFor('iris')
        expect(skills.map((skill) => skill.name).sort()).toEqual(Object.keys(sources).sort())
        for (const skill of skills) {
            const text = sources[skill.name].replace(/\r\n/g, '\n')
            const block = text.slice(4, text.indexOf('\n---\n'))
            const header = parse(block, { schema: 'core' }) as { name: string, description: string }
            expect(header.name).toBe(skill.name)
            expect(header.description).toBe(skill.description)
        }
    })

    test('T28 the writer seam composes LF frontmatter, doubles quotes and parses back', () => {
        const body = '\nBody with \'quotes\' and "double".\nSecond line.\n'
        const text = composeSkillFile('demo-skill', "It's a test: with a colon.", body)
        expect(text).toBe(`---\nname: demo-skill\ndescription: 'It''s a test: with a colon.'\n---\n${body}`)
        expect(text).not.toContain('\r')
        const back = okOf(splitSkillText(text))
        expect(back.name).toBe('demo-skill')
        expect(back.description).toBe("It's a test: with a colon.")
        expect(back.body).toBe(body)
    })
})
