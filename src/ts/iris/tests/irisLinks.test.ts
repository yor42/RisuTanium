// @vitest-environment node
/**
 * The link warning of an Iris suggestion: pure, bounded whatever the old text holds, never throwing. Every host is a
 * `.invalid` name or a documentation IPv6 literal.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { IRIS_MAX_CHARS } from '../irisDialogue'
import { LINK_SCAN_CHARS, cssUnescape, decodeCharacterReferences, linksAdded, mergeLinks } from '../irisLinks'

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

describe('hosts hidden behind character references, CSS escapes and lenient slashes (MC-15892, MC-15893)', () => {
    test('L1 the references Tab and NewLine do not hide a host', () => {
        expect(hostsOf('<img src="ht&Tab;tps:/&Tab;/h.invalid/a.png">')).toEqual(['h.invalid'])
        expect(hostsOf('<img src="/&NewLine;/h.invalid/a.png">')).toEqual(['h.invalid'])
    })

    test('L2 a commat reference decodes to the userinfo separator and names the real host', () => {
        expect(hostsOf('https://good.invalid&commat;evil.invalid/a.png')).toEqual(['evil.invalid'])
    })

    test('L3 more than two slashes, and stripped characters between and after them, still name the host', () => {
        expect(hostsOf('<img src="///h.invalid/a.png">')).toEqual(['h.invalid'])
        expect(hostsOf('<img src="//\th.invalid/a.png">')).toEqual(['h.invalid'])
        expect(hostsOf('<img src="/\t/\th.invalid/a.png">')).toEqual(['h.invalid'])
        expect(hostsOf('<img src="//\r\nh.invalid/a.png">')).toEqual(['h.invalid'])
    })

    test('L4 CSS escapes inside url() do not hide a host', () => {
        expect(hostsOf('url(\\68ttps:\\2f\\2fh.invalid/a.png)')).toEqual(['h.invalid'])
    })

    test('L5 an escape that is not a hex digit run keeps the authority as written first', () => {
        expect(hostsOf('https://\\abc.invalid')[0]).toBe('abc.invalid')
    })

    test('L6 an escaped host in the old text counts as already linked', () => {
        const before = 'x{background:url(\\68ttps:\\2f\\2fx.invalid/a.png)}'
        expect(hostsOf(`${before} //other.invalid`, before)).toEqual(['other.invalid'])
    })

    test('L8 a host ends at the first excluded character, so a following line is not read into it', () => {
        expect(hostsOf('see https://x.invalid\nmore text')).toEqual(['x.invalid'])
    })

    test('L9 decodeCharacterReferences and cssUnescape unit cases', () => {
        expect(decodeCharacterReferences('&Tab;&NewLine;&commat;&#65;&#x41;&sol;&colon;&bsol;&period;')).toBe('\t\n@AA/:\\.')
        expect(decodeCharacterReferences('&#x110000;&bogus;')).toBe('&#x110000;&bogus;')
        expect(cssUnescape('\\68ttps')).toBe('https')
        expect(cssUnescape('\\41 b')).toBe('Ab')
        expect(cssUnescape('\\41\r\nb')).toBe('Ab')
        expect(cssUnescape('a\\g')).toBe('ag')
        expect(cssUnescape('a\\')).toBe('a\uFFFD')
        expect(cssUnescape('\\0')).toBe('\uFFFD')
        expect(cssUnescape('\\110000')).toBe('\uFFFD')
        expect(cssUnescape('\\d800')).toBe('\uFFFD')
        expect(cssUnescape('plain')).toBe('plain')
    })

    test('L10 a backslash then form feed is a CSS line continuation, so the scheme still joins', () => {
        expect(hostsOf("url('h\\\fttps:h.invalid/a.png')")).toEqual(['h.invalid'])
        expect(cssUnescape('a\\\nb')).toBe('ab')
        expect(cssUnescape('a\\\r\nb')).toBe('ab')
    })

    test('L11 a host escaped in the old text suppresses the same host written plainly in the new text', () => {
        expect(hostsOf('<img src="//x.invalid/a.png">', '-- lua: local u = "\\2f\\2fx.invalid"')).toEqual([])
    })
})

describe('S1 the lenient protocol-relative run never hides a host the plain pattern names', () => {
    test('a scheme after slashes and a stripped character still names its host', () => {
        expect(hostsOf('<img alt=//\nsrc=https:/a.invalid/x.png>')).toContain('a.invalid')
        expect(hostsOf('<img alt=//\tsrc=https:/a.invalid/x.png>')).toContain('a.invalid')
        expect(hostsOf('<img alt=//\nsrc=https:\\a.invalid/x.png>')).toContain('a.invalid')
        expect(hostsOf('<img alt=//\nsrc=https:a.invalid/x.png>')).toContain('a.invalid')
        expect(hostsOf('a{}//\nhttps:/a.invalid')).toContain('a.invalid')
    })

    // The names the plain pattern (one slash pair, stripped characters only after the first slash) yields on the views the
    // scan reads must all be named by the shipped scan, whatever the lenient run takes.
    const PLAIN = /(?:h[\t\n\r]*t[\t\n\r]*t[\t\n\r]*p(?:[\t\n\r]*s)?[\t\n\r]*:[\\/\t\n\r]*|[\\/][\t\n\r]*[\\/])([^\s"'`<>(){}|^\\\/?#]*)/gi
    const hostOf = (authority: string): string => {
        try {
            const host = new URL(`https://${authority}`).hostname
            return host === '' ? authority.toLowerCase() : host
        } catch {
            return authority.toLowerCase()
        }
    }

    test('property: over seeded random strings every plain-pattern host is named', () => {
        const pieces = ['//', '/', '\\', '\n', '\t', '\r', ' ', 'https:', 'http:', 'ht', 'tps:', 'a.invalid', 'b.invalid', 'src=', '<img ', '>', '"', '(', '{}', 'x', '&#47;', '\\2f ']
        let seed = 20261224
        const next = (): number => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
            return seed
        }
        let compared = 0
        for (let round = 0; round < 3000; round++) {
            let text = ''
            for (let n = 2 + (next() % 10); n > 0; n--) {
                text += pieces[next() % pieces.length]
            }
            const read = decodeCharacterReferences(text)
            const expected = new Set<string>()
            for (const view of [read, cssUnescape(read)]) {
                for (const match of view.matchAll(PLAIN)) {
                    if (match[1] !== '') {
                        expected.add(hostOf(match[1]))
                    }
                }
            }
            const named = linksAdded('', text)
            if (named.more > 0 || named.hosts.length >= 20) {
                continue
            }
            for (const host of expected) {
                expect(named.hosts, JSON.stringify(text)).toContain(host)
            }
            compared++
        }
        expect(compared).toBeGreaterThan(2500)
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
