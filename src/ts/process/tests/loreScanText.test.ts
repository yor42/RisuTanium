import { describe, expect, it } from 'vitest'
import { createLoreScanText, stripLoreComments } from '../loreScanText'

const reference = (text:string, caseSensitive:boolean) => (caseSensitive ? text : text.toLocaleLowerCase())
    .replace(/\{\{\/\/(.+?)\}\}/gi,'').replace(/\{\{comment:(.+?)\}\}/gi,'')

const samples = [
    '',
    'plain text with spaces',
    'MIXED Case KEY',
    '\u0130stanbul DOTTED I',
    '\u039f\u0394\u03a3 \u03a3',
    'a {{// hidden}} b',
    'a {{comment:hidden}} b {{COMMENT:Also}} c',
    '{{// unclosed comment',
    '{{// outer {{// inner}} tail}} end',
    '{{//line one\nline two}} kept',
    '\x01{{//name}}:body\x01',
]

describe('loreScanText', () => {
    it('stripLoreComments equals the inline reference in both case modes', () => {
        for(const sample of samples){
            expect(stripLoreComments(sample, true)).toBe(reference(sample, true))
            expect(stripLoreComments(sample, false)).toBe(reference(sample, false))
        }
    })

    it('does not let a multiline comment span a newline', () => {
        expect(stripLoreComments('{{//line one\nline two}} kept', true)).toBe('{{//line one\nline two}} kept')
    })

    it('plain and spaceless equal the reference and are stable across repeated calls', () => {
        const scan = createLoreScanText()
        for(let round = 0; round < 3; round++){
            for(const sample of samples){
                for(const caseSensitive of [true, false]){
                    const plain = scan.plain(sample, caseSensitive)
                    expect(plain).toBe(reference(sample, caseSensitive))
                    expect(scan.spaceless(plain)).toBe(reference(sample, caseSensitive).replace(/ /g,''))
                }
            }
        }
    })

    it('keeps the two case modes apart for the same raw string', () => {
        const scan = createLoreScanText()
        expect(scan.plain('ABC {{//x}}', false)).toBe('abc ')
        expect(scan.plain('ABC {{//x}}', true)).toBe('ABC ')
        expect(scan.plain('ABC {{//x}}', false)).toBe('abc ')
    })

    it('shares no state between instances', () => {
        const first = createLoreScanText()
        const second = createLoreScanText()
        expect(first.plain('KEY', false)).toBe('key')
        // A fresh instance recomputes a text another instance already memoized.
        expect(first.spaceless('a b')).toBe('ab')
        const real = String.prototype.replace
        let calls = 0
        String.prototype.replace = function(this:string, ...args:Parameters<typeof real>){
            calls++
            return real.apply(this, args)
        } as typeof String.prototype.replace
        try{
            second.spaceless('a b')
        }
        finally{
            String.prototype.replace = real
        }
        expect(calls).toBeGreaterThan(0)
    })
})