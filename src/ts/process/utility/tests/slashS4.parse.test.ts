/**
 * S4 (#1400): the pure side of the Utility slash commands: the argument cut S5 reuses, the line parser, the R20 skill
 * matching and the `/?` text. (Gn) = guard on new code, backed by mutant M4.5.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { cutFirstSlashArg, cutSlashArgs } from '../../commandRegistry'
import type { RunSkill } from '../library/runSkills'
import { matchSkill, parseUtilityLine, skillSuggestValues, splitSkillArg, utilityHelpText } from '../slashUtility'

function skill(name: string, src: 'bundled' | 'user' = 'user', label = name): RunSkill {
    return { label, src, id: `id-${name}`, name, description: '' }
}

describe('cutSlashArgs (T4.8)', () => {
    test('(Gn) splits on spaces and drops empty tokens', () => {
        expect(cutSlashArgs('a b')).toEqual(['a', 'b'])
        expect(cutSlashArgs('  a    b  ')).toEqual(['a', 'b'])
        expect(cutSlashArgs('')).toEqual([])
        expect(cutSlashArgs('   ')).toEqual([])
    })

    test('(Gn) a quoted token keeps its spaces and loses its quotes', () => {
        expect(cutSlashArgs('"my skill" do this')).toEqual(['my skill', 'do', 'this'])
        expect(cutSlashArgs('x "a  b" y')).toEqual(['x', 'a  b', 'y'])
    })

    test('(Gn) an unclosed quote runs to the end; an empty quoted token is dropped; a quote inside a word is plain', () => {
        expect(cutSlashArgs('"my skill')).toEqual(['my skill'])
        expect(cutSlashArgs('"" a')).toEqual(['a'])
        expect(cutSlashArgs('a"b c')).toEqual(['a"b', 'c'])
    })

    test('(Gn) cutFirstSlashArg hands back the rest untouched, so a command can take it as text', () => {
        expect(cutFirstSlashArg('"my skill" do  this')).toEqual({ token: 'my skill', rest: ' do  this' })
        expect(cutFirstSlashArg('  name rest of it')).toEqual({ token: 'name', rest: ' rest of it' })
        expect(cutFirstSlashArg('   ')).toBeNull()
    })
})

describe('parseUtilityLine (T4.6, T4.7)', () => {
    test('(Gn) the three Utility commands, slashed, with their raw argument', () => {
        expect(parseUtilityLine('/skill review the diff')).toEqual({ kind: 'skill', rawArg: 'review the diff' })
        expect(parseUtilityLine('/compact')).toEqual({ kind: 'compact', rawArg: '' })
        expect(parseUtilityLine('/?')).toEqual({ kind: 'help', rawArg: '' })
        expect(parseUtilityLine('  /skill   x ')).toEqual({ kind: 'skill', rawArg: 'x' })
    })

    test('(G) any other line, including an unknown /x, is a message that is sent as it is', () => {
        for (const line of ['/foo', '/foo bar', 'skill x', 'compact', '?', '/Skill x', '/skillx', '/send hi', 'hello /compact', '']) {
            expect(parseUtilityLine(line)).toEqual({ kind: 'message' })
        }
    })

    test('(Gn) the name ends at any whitespace, a line break included', () => {
        expect(parseUtilityLine('/skill\nname')).toEqual({ kind: 'skill', rawArg: 'name' })
    })
})

describe('splitSkillArg (T4.8)', () => {
    test('(Gn) the name is the first token; the text is the rest of the argument', () => {
        expect(splitSkillArg('review do this now')).toEqual({ name: 'review', text: 'do this now' })
        expect(splitSkillArg('review')).toEqual({ name: 'review', text: '' })
    })

    test('(Gn) a quoted name may hold spaces', () => {
        expect(splitSkillArg('"my skill" do this')).toEqual({ name: 'my skill', text: 'do this' })
        expect(splitSkillArg('"my skill"')).toEqual({ name: 'my skill', text: '' })
    })

    test('(Gn) the text may continue on the next line', () => {
        expect(splitSkillArg('review\nsecond line')).toEqual({ name: 'review', text: 'second line' })
    })

    test('(G) no name gives null', () => {
        expect(splitSkillArg('')).toBeNull()
        expect(splitSkillArg('   ')).toBeNull()
        expect(splitSkillArg('""')).toBeNull()
    })
})

describe('matchSkill (R20, T4.3)', () => {
    const skills = [skill('review'), skill('reviewer-lite'), skill('deploy'), skill('redeploy-all')]

    test('(Gn) an exact name wins over a longer name it prefixes', () => {
        expect(matchSkill(skills, 'review')).toEqual({ skill: skills[0] })
    })

    test('(Gn) a unique prefix, then a unique substring', () => {
        expect(matchSkill(skills, 'dep')).toEqual({ skill: skills[2] })
        expect(matchSkill(skills, 'lite')).toEqual({ skill: skills[1] })
    })

    test('(Gn) the prefix tier is tried before the substring tier', () => {
        // "dep" starts "deploy" and sits inside "redeploy-all": the prefix hit stands alone.
        expect(matchSkill(skills, 'dep')).toEqual({ skill: skills[2] })
    })

    test('(Gn) several hits are ambiguous and listed, at most five', () => {
        const many = ['aa1', 'aa2', 'aa3', 'aa4', 'aa5', 'aa6', 'aa7'].map((name) => skill(name))
        expect(matchSkill(many, 'aa')).toEqual({ error: 'ambiguous', candidates: ['aa1', 'aa2', 'aa3', 'aa4', 'aa5'] })
        expect(matchSkill(skills, 're')).toEqual({ error: 'ambiguous', candidates: ['review', 'reviewer-lite', 'redeploy-all'] })
    })

    test('(Gn) nothing matches: not found; the name is never guessed', () => {
        expect(matchSkill(skills, 'zzz')).toEqual({ error: 'not-found' })
        expect(matchSkill([], 'review')).toEqual({ error: 'not-found' })
    })

    test('(Gn) case is ignored after the exact tier', () => {
        expect(matchSkill(skills, 'REVIEW')).toEqual({ skill: skills[0] })
    })

    test('(Gn) two sources with one name are ambiguous until qualified', () => {
        const pair = [skill('same', 'bundled', 'bundled:same'), skill('same', 'user', 'user:same')]
        expect(matchSkill(pair, 'same')).toEqual({ error: 'ambiguous', candidates: ['bundled:same', 'user:same'] })
        expect(matchSkill(pair, 'user:same')).toEqual({ skill: pair[1] })
    })
})

describe('autocomplete values and /? text (T4.7)', () => {
    test('(Gn) a label with a space is offered quoted, so accepting it keeps it one argument', () => {
        const values = skillSuggestValues([skill('plain'), skill('my skill')])
        expect(values).toEqual(['plain', '"my skill"'])
        expect(cutSlashArgs(values[1])).toEqual(['my skill'])
    })

    test('(Gn) /? names the Utility commands and the enabled skills', () => {
        const text = utilityHelpText([skill('review'), skill('deploy')])
        expect(text).toContain('/skill')
        expect(text).toContain('/compact')
        expect(text).toContain('/?')
        expect(text).toContain('review, deploy')
    })

    test('(Gn) /? with no skills says so', () => {
        expect(utilityHelpText([])).toContain(language.utility.slash.helpNoSkills)
    })
})
