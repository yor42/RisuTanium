import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown } }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))

import {
    classifyConfig, denyPathMatches, filterDeniedPaths, getWorkspacePolicyView, parseDenyPath, parseDenyTool, policyViewOf, readDenyList, type WorkspacePolicyView,
} from '../workspacePolicy'

// T41-T44 and T48: the deny grammar, the fail-closed policy view and the path matcher (MC-7222).

function view(config: unknown): WorkspacePolicyView {
    return policyViewOf('w', { id: 'w', name: 'W', createdAt: 1, files: [], config })
}

function paths(...entries: unknown[]): WorkspacePolicyView {
    return view({ v: 1, denyPaths: entries })
}

describe('T41 tool entries and the read ceiling', () => {
    test('a non-string, a bad character, 129 characters and 1,025 entries each deny the tool list, entries verbatim', () => {
        for (const bad of [5, null, { x: 1 }, 'has space', 'a:b', 'a'.repeat(129), '']) {
            const read = readDenyList(['read_file', bad], 'tools')
            expect(read.denyAll).toBe(true)
            expect(read.entries).toEqual(['read_file'])
            expect(read.unparsable).toEqual([{ list: 'tools', index: 1, entry: bad }])
            const v = view({ v: 1, denyTools: ['read_file', bad] })
            expect(v.denyAllTools).toBe(true)
            expect(v.denyAllPaths).toBe(false)
            expect(v.unparsable).toHaveLength(1)
        }
        const many = Array.from({ length: 1025 }, (_, i) => `tool${i}`)
        expect(view({ v: 1, denyTools: many }).denyAllTools).toBe(true)
        expect(view({ v: 1, denyTools: many.slice(0, 1024) }).denyAllTools).toBe(false)
        expect(view({ v: 1, denyTools: many.slice(0, 1024) }).denyTools).toHaveLength(1024)
    })

    test('a good list is read as written', () => {
        const v = view({ v: 1, denyTools: ['read_file', 'Write.Class-1/x'] })
        expect(v.denyTools).toEqual(['read_file', 'Write.Class-1/x'])
        expect(v.denyAllTools).toBe(false)
        expect(parseDenyTool('a'.repeat(128))).toBe('a'.repeat(128))
    })
})

describe('T42 path grammar', () => {
    test('accepts secrets, **/*.env, *.key and **', () => {
        for (const ok of ['secrets', '**/*.env', '*.key', '**', 'a/b/c', '.env', 'dir/*']) {
            expect(parseDenyPath(ok)).toBe(ok)
        }
    })

    test('refuses each bad form', () => {
        const bad = ['/a', './a', 'a/', 'a//b', '..', 'a/../b', 'a\\b', 'a?b', '***', 'a**', '**a', 'a/b**', 'con', 'a/aux.txt',
            'a\u0001b', 'a\ud800b', 'a'.repeat(257), '', 'a./b', 'a /b', 'a:b', Array.from({ length: 33 }, () => 'a').join('/')]
        for (const entry of bad) {
            expect(parseDenyPath(entry), JSON.stringify(entry)).toBeNull()
        }
        expect(parseDenyPath(Array.from({ length: 32 }, () => 'a').join('/'))).not.toBeNull()
        expect(parseDenyPath(5)).toBeNull()
    })

    test('a path entry that is not NFC is out of grammar on read', () => {
        expect(parseDenyPath('é')).toBeNull()
        expect(parseDenyPath('é')).toBe('é')
    })

    test('a bad path entry denies the path list only', () => {
        const v = paths('ok', '/bad')
        expect(v.denyAllPaths).toBe(true)
        expect(v.denyAllTools).toBe(false)
        expect(v.denyPaths).toEqual(['ok'])
    })
})

describe('T43 the matcher', () => {
    test('secrets matches Secrets/A.txt and the folder itself, not secretsx', () => {
        const v = paths('secrets')
        expect(denyPathMatches(v, 'Secrets/A.txt')).toBe(true)
        expect(denyPathMatches(v, 'secrets')).toBe(true)
        expect(denyPathMatches(v, 'a/secrets/x')).toBe(false)
        expect(denyPathMatches(v, 'secretsx')).toBe(false)
        expect(denyPathMatches(v, 'secretsx/a.txt')).toBe(false)
    })

    test('case folding is on both sides', () => {
        expect(denyPathMatches(paths('SECRETS/*.KEY'), 'secrets/a.key')).toBe(true)
    })

    test('* stays inside one segment and ** spans zero or more', () => {
        expect(denyPathMatches(paths('*.key'), 'a.key')).toBe(true)
        expect(denyPathMatches(paths('*.key'), 'a/x.key')).toBe(false)
        expect(denyPathMatches(paths('**/*.env'), '.env')).toBe(true)
        expect(denyPathMatches(paths('**/*.env'), 'a/b/c/prod.env')).toBe(true)
        expect(denyPathMatches(paths('**/*.env'), 'a/b/prod.envx')).toBe(false)
        expect(denyPathMatches(paths('a/**/z'), 'a/z')).toBe(true)
        expect(denyPathMatches(paths('a/**/z'), 'a/b/c/z/q.txt')).toBe(true)
        expect(denyPathMatches(paths('a/**/z'), 'a/b/c')).toBe(false)
        expect(denyPathMatches(paths('a/*/z'), 'a/z')).toBe(false)
        expect(denyPathMatches(paths('a/*/z'), 'a/b/z')).toBe(true)
        expect(denyPathMatches(paths('a/*/z'), 'a/b/c/z')).toBe(false)
        expect(denyPathMatches(paths('**'), 'any/thing.txt')).toBe(true)
        expect(denyPathMatches(paths('a*b*c'), 'aXXbYYc')).toBe(true)
        expect(denyPathMatches(paths('a*b*c'), 'aXXbYY')).toBe(false)
    })

    test('an NFD path matches an NFC pattern', () => {
        expect(denyPathMatches(paths('café'), 'café/menu.txt')).toBe(true)
    })

    test('a path spelled with a leading / or ./ is matched as its normalized form', () => {
        expect(denyPathMatches(paths('secret'), '/secret')).toBe(true)
        expect(denyPathMatches(paths('secret'), './secret/a')).toBe(true)
    })

    test('an unnormalizable path is denied once entries exist; with no entries nothing is', () => {
        const v = paths('secrets')
        for (const path of ['a/../b', 'a\\b', 'a/', 'a//b', 'a/*', 'a\ud800', '']) {
            expect(denyPathMatches(v, path), JSON.stringify(path)).toBe(true)
        }
        expect(denyPathMatches(v, 5 as unknown as string)).toBe(true)
        const none = view({ v: 1 })
        const empty = view({ v: 1, denyPaths: [] })
        for (const path of ['a/b', 'a/../b', '', 'a\\b', 'a\ud800']) {
            expect(denyPathMatches(none, path)).toBe(false)
            expect(denyPathMatches(empty, path)).toBe(false)
        }
        expect(denyPathMatches(policyViewOf(null, undefined), 'a/../b')).toBe(false)
    })

    test('a deny-all view denies every path', () => {
        expect(denyPathMatches(paths(5), 'a/b')).toBe(true)
        expect(denyPathMatches(policyViewOf('missing', undefined), 'a/b')).toBe(true)
    })

    test('Greek capital sigma is case-insensitive whatever follows it in the pattern or the path', () => {
        const rows: Array<[string, string]> = [
            ['ΑΣ*', 'ΑΣΤ.txt'], ['ΑΣ*', 'αστ.txt'], ['ασ', 'ΑΣ'], ['ασ', 'ΑΣ/x.txt'], ['ΟΔΟΣ', 'οδοσ/a'],
            ['*Σ', 'ΑΣ'], ['**/ΑΡΧΕΙΑΣ*', 'docs/ΑΡΧΕΙΑΣΤ.md'], ['ΑΣ*ΑΣ*', 'ΑΣΤΑΣΤ'], ['ΑΣ/ΑΣ', 'ασ/ασ/x'],
        ]
        for (const [pattern, path] of rows) {
            expect(parseDenyPath(pattern), pattern).toBe(pattern)
            expect(denyPathMatches(paths(pattern), path), `${pattern} vs ${path}`).toBe(true)
        }
    })

    // Measured heavier shape: `**/*` + 120 x `a` + `b<n>` over 1,024 entries against a 4 x 255 `a` path takes about 1.2 s per
    // call on a desktop. It is reachable only through a restored list above the 64-entry write cap, so it is not asserted
    // here (a timed assertion at that size would be flaky on CI).
    test('adversarial multi-star entries finish within budget, and agree with the answer', () => {
        const star = (n: number): string => Array.from({ length: n }, () => 'a*').join('') + 'b'
        const entries: string[] = []
        for (let i = 0; i < 1024; i++) {
            entries.push(i % 2 === 0 ? `**/**/${star(6)}/**/*x*y*z${i}` : `*${star(5)}/**/**/${star(4)}z${i}`)
        }
        for (const entry of entries) {
            expect(parseDenyPath(entry), entry).not.toBeNull()
        }
        const v = paths(...entries)
        expect(v.denyAllPaths).toBe(false)
        expect(v.denyPaths).toHaveLength(1024)
        const segment = 'a'.repeat(31)
        const path = Array.from({ length: 32 }, () => segment).join('/')
        expect(path.length).toBeLessThanOrEqual(1024)
        const started = performance.now()
        expect(denyPathMatches(v, path)).toBe(false)
        const wide = Array.from({ length: 4 }, () => 'a'.repeat(255)).join('/')
        expect(denyPathMatches(v, wide)).toBe(false)
        const elapsed = performance.now() - started
        expect(elapsed).toBeLessThan(2000)
    })
})

describe('T44 the policy view never throws and fails closed', () => {
    function expectDenyAll(v: WorkspacePolicyView, state: string): void {
        expect(v.state).toBe(state)
        expect(v.denyAllTools).toBe(true)
        expect(v.denyAllPaths).toBe(true)
        expect(v.enabled.skills).toBe(false)
        expect(Object.isFrozen(v)).toBe(true)
    }

    test('null gives the empty view; undefined, empty and non-string ids deny all', () => {
        const none = policyViewOf(null, undefined)
        expect(none.state).toBe('no-workspace')
        expect(none.denyAllTools).toBe(false)
        expect(none.denyAllPaths).toBe(false)
        expect(none.denyTools).toEqual([])
        expect(Object.isFrozen(none)).toBe(true)
        expect(getWorkspacePolicyView(null).state).toBe('no-workspace')
        for (const id of [undefined, '', 5, {}] as unknown[]) {
            expectDenyAll(policyViewOf(id, { id, config: { v: 1 } }), 'missing')
            expectDenyAll(getWorkspacePolicyView(id as string), 'missing')
        }
    })

    test('a record whose id is not the requested id is missing, deny-all', () => {
        expectDenyAll(policyViewOf('a', { id: 'b', config: { v: 1 } }), 'missing')
    })

    test('a missing workspace denies all; a present one reads the live list', () => {
        state.db = { utilityWorkspaces: [{ id: 'a', name: 'A', createdAt: 1, files: [], config: { v: 1, denyTools: ['x'] } }] }
        expectDenyAll(getWorkspacePolicyView('nope'), 'missing')
        const live = getWorkspacePolicyView('a')
        expect(live.state).toBe('ok')
        expect(live.denyTools).toEqual(['x'])
        state.db = { utilityWorkspaces: 'garbage' }
        expectDenyAll(getWorkspacePolicyView('a'), 'missing')
        state.db = {}
        expectDenyAll(getWorkspacePolicyView('a'), 'missing')
    })

    test('an unreadable config denies both lists: v 2, a string container, a non-object', () => {
        expectDenyAll(view({ v: 2, denyTools: ['a'] }), 'unreadable')
        expectDenyAll(view({ v: 1, denyTools: 'x' }), 'unreadable')
        expectDenyAll(view({ v: 1, denyPaths: { 0: 'x' } }), 'unreadable')
        expectDenyAll(view({ v: 1, enabledSkills: 'x' }), 'unreadable')
        expectDenyAll(view({ v: 1, instructions: [] }), 'unreadable')
        expectDenyAll(view('config'), 'unreadable')
        expectDenyAll(view(null), 'unreadable')
        expectDenyAll(view([]), 'unreadable')
    })

    test('absent config is an open view; one bad path entry denies paths only', () => {
        const absent = view(undefined)
        expect(absent.state).toBe('ok')
        expect(absent.denyAllTools).toBe(false)
        expect(absent.denyAllPaths).toBe(false)
        const bad = view({ v: 1, denyPaths: ['/x'], denyTools: ['ok'] })
        expect(bad.denyAllPaths).toBe(true)
        expect(bad.denyAllTools).toBe(false)
    })

    test('reserved keys hooks and folder are never read and change nothing', () => {
        const v = view({ v: 1, hooks: [1], folder: { path: '/' } })
        expect(v.enabled).toEqual({ skills: false, mcp: false, hooks: false, folder: false })
        const on = view({ v: 1, hooks: true, folder: true })
        expect(on.enabled.hooks).toBe(false)
        expect(on.enabled.folder).toBe(false)
        expect(on.state).toBe('ok')
    })

    test('T8 a malformed enabledMcp container makes the config unreadable and the view deny-all', () => {
        expect(classifyConfig({ v: 1, enabledMcp: 'x' })).toEqual({ kind: 'unreadable', reason: 'container', field: 'enabledMcp' })
        for (const bad of ['x', {}, null, 5, true]) {
            const gated = classifyConfig({ v: 1, enabledMcp: bad })
            expect(gated.kind, JSON.stringify(bad)).toBe('unreadable')
            const denied = view({ v: 1, enabledMcp: bad })
            expectDenyAll(denied, 'unreadable')
            expect(denied.enabled.mcp).toBe(false)
        }
        expect(classifyConfig({ v: 1, enabledMcp: [] }).kind).toBe('readable')
    })

    test('T9 enabled.mcp is true with one reference and false with an empty list or none', () => {
        expect(view({ v: 1, enabledMcp: [{ id: 'x' }] }).enabled.mcp).toBe(true)
        expect(view({ v: 1, enabledMcp: [] }).enabled.mcp).toBe(false)
        expect(view({ v: 1 }).enabled.mcp).toBe(false)
        expect(view({ v: 1, enabledMcp: [{ id: 'x' }] }).enabled.skills).toBe(false)
    })

    test('skills is true only when the config lists a reference', () => {
        expect(view({ v: 1, enabledSkills: [] }).enabled.skills).toBe(false)
        expect(view({ v: 1, enabledSkills: [{}] }).enabled.skills).toBe(true)
    })

    test('a throwing Proxy record or config never throws out of the view', () => {
        const hostile = new Proxy({}, { get() { throw new Error('boom') }, ownKeys() { throw new Error('boom') } })
        expectDenyAll(policyViewOf('w', hostile), 'unreadable')
        expectDenyAll(policyViewOf('w', { id: 'w', config: hostile }), 'unreadable')
        expectDenyAll(policyViewOf('w', { id: 'w', config: { v: 1, denyTools: new Proxy([], { get() { throw new Error('boom') } }) } }), 'unreadable')
        state.db = { utilityWorkspaces: new Proxy([], { get() { throw new Error('boom') } }) }
        expectDenyAll(getWorkspacePolicyView('w'), 'unreadable')
        state.db = new Proxy({}, { get() { throw new Error('boom') } }) as typeof state.db
        expectDenyAll(getWorkspacePolicyView('w'), 'unreadable')
    })

    test('the view is a fresh frozen snapshot: there is no memo and its lists cannot be edited', () => {
        const record = { id: 'w', config: { v: 1, denyTools: ['a'] } }
        const first = policyViewOf('w', record)
        record.config.denyTools.push('b')
        const second = policyViewOf('w', record)
        expect(first.denyTools).toEqual(['a'])
        expect(second.denyTools).toEqual(['a', 'b'])
        expect(() => (first.denyTools as string[]).push('c')).toThrow()
    })
})

describe('T48 adding an entry never opens a match', () => {
    const corpus = [
        'a', 'a/b', 'a/b/c.txt', 'secrets/key.pem', 'Docs/Readme.md', 'x.env', 'dir/x.env', 'a.key', 'dir/a.key', 'zz/yy/xx',
        'café/menu', 'a/../b', 'a\\b', '', 'dir/', 'one/two/three/four.txt',
    ]
    const additions = ['a', '**', '*.key', 'secrets', '**/*.env', 'a/*/c.txt', 'docs', '*', 'café', 'one/**/four.txt', '/bad', 5]

    function seeded(seed: number): () => number {
        let s = seed
        return () => {
            s = (s * 1664525 + 1013904223) >>> 0
            return s / 0x100000000
        }
    }

    test('over random sequences of additions every match and deny-all only stays true', () => {
        const random = seeded(7)
        for (let round = 0; round < 60; round++) {
            let entries: unknown[] = []
            let previous = corpus.map(path => denyPathMatches(paths(...entries), path))
            let previousAll = paths(...entries).denyAllPaths
            for (let step = 0; step < 6; step++) {
                entries = [...entries, additions[Math.floor(random() * additions.length)]]
                const next = paths(...entries)
                const answers = corpus.map(path => denyPathMatches(next, path))
                for (let i = 0; i < corpus.length; i++) {
                    if (previous[i]) {
                        expect(answers[i], `${JSON.stringify(entries)} ${JSON.stringify(corpus[i])}`).toBe(true)
                    }
                }
                if (previousAll) {
                    expect(next.denyAllPaths).toBe(true)
                }
                previous = answers
                previousAll = next.denyAllPaths
            }
        }
    })

    test('the same holds for the tool list deny-all flag', () => {
        let entries: unknown[] = []
        let all = false
        for (const entry of ['a', 'b c', 'd', 5, 'e']) {
            entries = [...entries, entry]
            const next = view({ v: 1, denyTools: entries }).denyAllTools
            if (all) {
                expect(next).toBe(true)
            }
            all = next
        }
        expect(all).toBe(true)
    })
})

describe('V3 filterDeniedPaths (NR)', () => {
    const items = [{ path: 'a.txt', n: 1 }, { path: 'secret/k.txt', n: 2 }, { path: 'Secret/B.txt', n: 3 }, { path: 'docs/x.md', n: 4 }]

    test('drops the matches, keeps the others in order and keeps the item objects', () => {
        const kept = filterDeniedPaths(paths('secret'), items)
        expect(kept.map(item => item.path)).toEqual(['a.txt', 'docs/x.md'])
        expect(kept[0]).toBe(items[0])
    })

    test('with no rules every item is kept', () => {
        expect(filterDeniedPaths(view({ v: 1 }), items)).toEqual(items)
        expect(filterDeniedPaths(paths(), items)).toEqual(items)
    })

    test('a deny-all paths view drops every item', () => {
        const all = paths(5)
        expect(all.state).toBe('ok')
        expect(all.denyAllPaths).toBe(true)
        expect(filterDeniedPaths(all, items)).toEqual([])
    })

    test('a view that is not ok drops every item: missing, unreadable and no-workspace', () => {
        const unreadable = view({ v: 2 })
        const missing = policyViewOf('a', { id: 'b', config: { v: 1 } })
        const none = policyViewOf(null, undefined)
        expect([unreadable.state, missing.state, none.state]).toEqual(['unreadable', 'missing', 'no-workspace'])
        for (const v of [unreadable, missing, none]) {
            expect(filterDeniedPaths(v, items)).toEqual([])
        }
    })

    test('an empty list answers an empty list', () => {
        expect(filterDeniedPaths(paths('secret'), [])).toEqual([])
    })
})

beforeEach(() => {
    state.db = {}
})
