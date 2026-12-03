// @vitest-environment node
/**
 * The link warning of an Iris suggestion: pure, bounded whatever the old text holds, never throwing. Every host is a
 * `.invalid` name or a documentation IPv6 literal.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { IRIS_MAX_CHARS } from '../irisDialogue'
import { LINK_SCAN_CHARS, linksAdded, mergeLinks } from '../irisLinks'

const hostsOf = (after: string, before = ''): string[] => linksAdded(before, after).hosts

describe('which hosts a new text adds', () => {
    test('absolute, protocol-relative, case, userinfo, port, backslash, reference and css forms', () => {
        expect(linksAdded('', 'https://x.invalid/?d=1')).toEqual({ hosts: ['x.invalid'], more: 0 })
        expect(hostsOf('//cdn.invalid/a.png')).toEqual(['cdn.invalid'])
        expect(hostsOf('HTTPS://EVIL.invalid')).toEqual(['evil.invalid'])
        expect(hostsOf('https://good.invalid@evil.invalid/')).toEqual(['evil.invalid'])
        expect(hostsOf('https://p.invalid:8080/a/b?c#d')).toEqual(['p.invalid'])
        expect(hostsOf('https:\\\\b.invalid')).toEqual(['b.invalid'])
        expect(hostsOf('&#x2F;&#x2F;e.invalid')).toEqual(['e.invalid'])
        expect(hostsOf('url(//c.invalid/x)')).toEqual(['c.invalid'])
    })

    test('plain text, mailto and data give none', () => {
        expect(hostsOf('plain text only')).toEqual([])
        expect(hostsOf('mailto:a@b.invalid')).toEqual([])
        expect(hostsOf('data:text/plain,hi')).toEqual([])
    })

    test('each host once, in order of first appearance', () => {
        expect(hostsOf('//d1.invalid //d2.invalid //D1.invalid //d1.invalid')).toEqual(['d1.invalid', 'd2.invalid'])
    })

    test('a site the old text already links to is not named, even with another path', () => {
        expect(hostsOf('now https://x.invalid/other', 'see https://x.invalid')).toEqual([])
    })

    test('whitespace the URL parser strips, and a reference for it, do not hide the host', () => {
        expect(hostsOf('https:/\n/nl.invalid/a')).toEqual(['nl.invalid'])
        expect(hostsOf('https:/&#10;/nl2.invalid/a')).toEqual(['nl2.invalid'])
        expect(hostsOf('ht\ntps://t.invalid')).toEqual(['t.invalid'])
    })

    test('backslash-leading protocol-relative forms name the host like //host', () => {
        expect(hostsOf('\\\\bs.invalid/a')).toEqual(['bs.invalid'])
        expect(hostsOf('/\\mix1.invalid/a')).toEqual(['mix1.invalid'])
        expect(hostsOf('\\/mix2.invalid/a')).toEqual(['mix2.invalid'])
        expect(hostsOf('<img src="\\\\bs2.invalid/i.png">')).toEqual(['bs2.invalid'])
        expect(hostsOf('/\t\\tab.invalid')).toEqual(['tab.invalid'])
        expect(hostsOf('&#92;&#92;ref.invalid')).toEqual(['ref.invalid'])
        // A single backslash or slash is a path, not an authority.
        expect(hostsOf('\\path.invalid and /path2.invalid')).toEqual([])
    })

    test('a scheme split by characters the URL parser strips names the host, with or without slashes', () => {
        expect(hostsOf('ht\ttps:sp1.invalid')).toEqual(['sp1.invalid'])
        expect(hostsOf('h\nttp:sp2.invalid')).toEqual(['sp2.invalid'])
        expect(hostsOf('https\r:sp3.invalid')).toEqual(['sp3.invalid'])
        expect(hostsOf('h\tt\nt\rp\ts\n:\\\\sp4.invalid')).toEqual(['sp4.invalid'])
        expect(hostsOf('ht&#9;tps:sp5.invalid')).toEqual(['sp5.invalid'])
        expect(hostsOf('ht\ttps:sp6.invalid', 'https://sp6.invalid')).toEqual([])
    })

    test('the new forms stay linear on long runs of stripped characters', () => {
        const started = Date.now()
        expect(hostsOf('h' + '\t'.repeat(99_000) + 'x')).toEqual([])
        expect(hostsOf('/' + '\n'.repeat(99_000) + 'x')).toEqual([])
        expect(hostsOf('ht\t'.repeat(30_000))).toEqual([])
        expect(Date.now() - started).toBeLessThan(2000)
    })

    test('bracketed literals are named, and a bracket in userinfo does not hide the host', () => {
        expect(hostsOf('https://[2001:db8::1]:8443/a')).toEqual(['[2001:db8::1]'])
        expect(hostsOf('https://[fe80::1%25eth0]/')).toEqual(['[fe80::1%25eth0]'])
        expect(hostsOf('https://[evil.invalid]/')).toEqual(['[evil.invalid]'])
        expect(hostsOf('https://[')).toEqual(['['])
        expect(hostsOf('https://[!]@evil.invalid/')).toEqual(['evil.invalid'])
        expect(hostsOf('https://u[!]@evil.invalid/')).toEqual(['evil.invalid'])
        expect(hostsOf(`https://[${'0'.repeat(70)}]@evil.invalid/`)).toEqual(['evil.invalid'])
    })

    test('bound 2: the comparison is on the lowercased authority as written', () => {
        expect(hostsOf('//cdn.INVALID/a', 'https://Cdn.invalid')).toEqual([])
        // A respelled authority is named again: toward more warning, never toward silence.
        expect(hostsOf('//a.invalid:443', '//a.invalid')).toEqual(['a.invalid'])
    })

    test('guard (MC-6967 limit): a new query on a site the old text already links to is not flagged', () => {
        expect(hostsOf('<img src="https://a.invalid/i.png?d=CHAT-TEXT">', '<img src="https://a.invalid/i.png">')).toEqual([])
    })

    test('references out of range are left undecoded and never throw', () => {
        expect(hostsOf('&#x110000;//q.invalid')).toEqual(['q.invalid'])
        expect(hostsOf('&#99999999999999999999;//r.invalid')).toEqual(['r.invalid'])
    })
})

describe('bound 1: scan length', () => {
    test('the scan length equals the cap on a proposed text', () => {
        expect(LINK_SCAN_CHARS).toBe(IRIS_MAX_CHARS)
    })

    test('late-Before: a host in the old text only past the scan length is named again', () => {
        expect(hostsOf('//late.invalid', 'x'.repeat(100_000) + ' //late.invalid')).toEqual(['late.invalid'])
    })

    test('far-After: a host at the end of a full-length new text is found', () => {
        const after = 'x'.repeat(99_980) + ' //f.invalid ' + 'y'.repeat(7)
        expect(after.length).toBe(100_000)
        expect(hostsOf(after)).toEqual(['f.invalid'])
    })
})

describe('bound 3: naming', () => {
    test('an authority over 255 characters is named by its first 255 characters, unparsed', () => {
        expect(hostsOf('//' + 'A'.repeat(256))).toEqual(['a'.repeat(255)])
        expect(hostsOf('//' + 'A'.repeat(255))).toEqual(['a'.repeat(255)])
    })

    test('past 20 new authorities only the first 20 are named and the rest are counted', () => {
        const after = Array.from({ length: 25 }, (_, i) => `//n${i + 1}.invalid`).join(' ')
        expect(linksAdded('', after)).toEqual({ hosts: Array.from({ length: 20 }, (_, i) => `n${i + 1}.invalid`), more: 5 })
    })

    test('the cap is on authorities: twenty spellings of one host then another host give one name and +1', () => {
        const spellings = Array.from({ length: 20 }, (_, i) => `//a.invalid:${i + 1}`).join(' ')
        expect(linksAdded('', `${spellings} //b.invalid`)).toEqual({ hosts: ['a.invalid'], more: 1 })
    })

    test('at most 20 URL parses per call', () => {
        let parses = 0
        const Real = URL
        vi.stubGlobal('URL', class extends Real {
            constructor(...args: ConstructorParameters<typeof URL>) {
                parses++
                super(...args)
            }
        })
        try {
            const after = Array.from({ length: 200 }, (_, i) => `//p${i}.invalid`).join(' ')
            expect(linksAdded('', after).more).toBe(180)
            expect(parses).toBeLessThanOrEqual(20)
        } finally {
            vi.unstubAllGlobals()
        }
    })
})

describe('mergeLinks', () => {
    test('a union of at most 20 names in part order, with every later name and every part count in more', () => {
        const names = (prefix: string) => Array.from({ length: 10 }, (_, i) => `${prefix}${i}.invalid`)
        const merged = mergeLinks([
            { hosts: names('a'), more: 0 },
            { hosts: names('b'), more: 2 },
            { hosts: [...names('c'), 'a0.invalid'], more: 1 },
        ])
        expect(merged.hosts).toEqual([...names('a'), ...names('b')])
        expect(merged.more).toBe(13)
    })
})

describe('bound 2: the cost of the comparison', () => {
    test('a 1,000,000-character old text and a full new text of distinct hosts is compared at once', () => {
        const tokens = (prefix: string, limit: number, whole: boolean): string[] => {
            const list: string[] = []
            let total = 0
            for (let n = 0; ; n++) {
                const token = `//${prefix}${n.toString(36)} `
                if (whole && total + token.length > limit) {
                    break
                }
                list.push(token)
                total += token.length
                if (!whole && total >= limit) {
                    break
                }
            }
            return list
        }
        const before = tokens('h', 1_000_000, false).join('').slice(0, 1_000_000)
        const afterTokens = tokens('g', 100_000, true)
        const after = afterTokens.join('')
        expect(after.length).toBe(100_000)
        const started = performance.now()
        const result = linksAdded(before, after)
        const elapsed = performance.now() - started
        expect(result.hosts).toHaveLength(20)
        expect(result.more).toBe(afterTokens.length - 20)
        expect(elapsed).toBeLessThan(250)
    })
})
