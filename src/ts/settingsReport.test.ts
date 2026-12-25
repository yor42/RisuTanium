/**
 * The allow-list behind "Export settings for bug report" (`settingsReport.ts`).
 *
 * `guard:` the field list is read from the source of `database.svelte.ts`, so a field added there fails here until it has
 * a rule. `sweep:` puts foreign text at every place a rule describes; it fails for any rule that lets a string or an
 * object key through.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import {
    buildSettingsReport, CUSTOM, EMPTY, FILLED, REPORT_RULES, WRONG_TYPE, type ReportRule, type SettingsReportOptions,
} from './settingsReport'

const rules = REPORT_RULES as Readonly<Record<string, ReportRule>>
const options: SettingsReportOptions = { isBuiltInModel: (id) => id === 'built-in', meta: { version: 'test' } }

// Vitest runs from the repository root.
const databasePath = join(process.cwd(), 'src', 'ts', 'storage', 'database.svelte.ts')

function memberNames(typeName: string): string[] {
    const source = ts.createSourceFile(databasePath, readFileSync(databasePath, 'utf8'), ts.ScriptTarget.Latest, true)
    for (const statement of source.statements) {
        let members: ts.NodeArray<ts.TypeElement> | undefined
        if (ts.isInterfaceDeclaration(statement) && statement.name.text === typeName) members = statement.members
        if (ts.isTypeAliasDeclaration(statement) && statement.name.text === typeName && ts.isTypeLiteralNode(statement.type)) {
            members = statement.type.members
        }
        if (members) return members.map((member) => (member.name as ts.Identifier).text)
    }
    throw new Error(`${typeName} was not found`)
}

describe('the rule list', () => {
    test('guard: every field of Database and of the legacy key fields has a rule, and every rule has a field', () => {
        const database = memberNames('Database')
        expect(database.length).toBeGreaterThan(300)
        const fields = new Set([...database, ...memberNames('LegacyKeyFields')])

        expect([...fields].filter((field) => !Object.hasOwn(rules, field)), 'add a rule in settingsReport.ts').toEqual([])
        expect(Object.keys(rules).filter((field) => !fields.has(field))).toEqual([])
    })
})

describe('foreign text', () => {
    const CANARY = 'CANARY-7f3a'
    const variants: Record<string, unknown> = {
        string: CANARY,
        'list of strings': [CANARY, [CANARY]],
        'object with foreign keys and values': { [CANARY]: CANARY, nested: { [CANARY]: [CANARY] } },
        'list of objects': [{ [CANARY]: CANARY }],
    }

    /** `leaf` at every place below `rule`, plus a member no rule names. */
    function filled(rule: ReportRule, leaf: unknown): unknown {
        if (rule.kind !== 'group') return leaf
        const members = Object.entries(rule.members).map(([key, member]) => [key, filled(member, leaf)])
        return { ...Object.fromEntries(members), [`extra-${CANARY}`]: CANARY }
    }

    test.each(Object.keys(variants))('sweep: a %s at every field and nested member is never written', (name) => {
        const leaf = variants[name]
        for (const [key, rule] of [...Object.entries(rules), [`unknown-${CANARY}`, { kind: 'out' }] as [string, ReportRule]]) {
            for (const value of [leaf, filled(rule, leaf)]) {
                const db = { [key]: value }
                expect(JSON.stringify(db)).toContain(CANARY)
                expect(JSON.stringify(buildSettingsReport(db, options)), key).not.toContain(CANARY)
            }
        }
    })
})

describe('what the report keeps', () => {
    test('switches, numbers, known choices and built-in models keep their value', () => {
        const report = buildSettingsReport({
            useStreaming: true, temperature: 80, theme: 'waifu', aiModel: 'built-in', formatingOrder: ['main', 'chats'],
            customFlags: [3, 7], fallbackModels: { model: ['built-in', 'ft:org-name'] }, ltmSettings: { budgetTokens: 1800, shadow: false },
        }, options)
        expect(report).toEqual({
            useStreaming: true, temperature: 80, theme: 'waifu', aiModel: 'built-in', formatingOrder: ['main', 'chats'],
            customFlags: [3, 7], fallbackModels: { model: ['built-in', CUSTOM] }, ltmSettings: { budgetTokens: 1800, shadow: false },
            leftOut: [], unknownFields: 0, meta: { version: 'test' },
        })
    })

    test('text is only filled or empty, lists are only counted, left-out fields are named and unknown ones counted', () => {
        const report = buildSettingsReport({
            mainPrompt: 'x', customCSS: '', aiModel: '', subModel: 'typed', openrouterRequestModel: 'org/typed', proxyRequestModel: 'built-in', characters: [{}, {}], globalChatVariables: { a: 'b' },
            username: 'x', utilityMemory: { v: 1 }, chatDrafts: undefined, promptTemplate: null, temperature: 'x', zoomsize: NaN, other: 1,
        }, options)
        expect(report).toEqual({
            mainPrompt: FILLED, customCSS: EMPTY, aiModel: EMPTY, subModel: CUSTOM, openrouterRequestModel: CUSTOM, proxyRequestModel: 'built-in', characters: '(entries: 2, left out)',
            globalChatVariables: '(entries: 1, left out)', promptTemplate: null, temperature: WRONG_TYPE, zoomsize: WRONG_TYPE,
            leftOut: ['username', 'utilityMemory'], unknownFields: 1, meta: { version: 'test' },
        })
    })

    test('guard: a field named like an object method is unknown, not a rule', () => {
        const report = buildSettingsReport(JSON.parse('{"__proto__": 1, "constructor": 2, "toString": 3}'), options)
        expect(report.unknownFields).toBe(3)
    })
})
