// @vitest-environment jsdom
/** What pdfjs adds to the page while drawing is gone after the read (#3057 L15). */
import { beforeEach, expect, test } from 'vitest'
import { pdfPageDocument } from '../pdfPageDocument'

const face = (family: string) => ({ family }) as FontFace
let fonts: Set<FontFace>

beforeEach(() => {
    fonts = new Set([face('app font')])
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
    document.body.innerHTML = '<main></main>'
})

test('fonts and elements reach the page while it is drawn, and clear removes only those', () => {
    const { ownerDocument, clear } = pdfPageDocument(document)
    ownerDocument.fonts.add(face('g_d0_f1'))
    ownerDocument.body.append(ownerDocument.createElement('div'))
    expect(fonts.size).toBe(2)
    expect(document.body.children).toHaveLength(2)

    clear()

    expect([...fonts].map((one) => one.family)).toEqual(['app font'])
    expect(document.body.innerHTML).toBe('<main></main>')
})

test('what arrives after clear is not added', () => {
    const { ownerDocument, clear } = pdfPageDocument(document)
    clear()

    ownerDocument.fonts.add(face('late'))
    ownerDocument.body.append(ownerDocument.createElement('div'))

    expect(fonts.size).toBe(1)
    expect(document.body.innerHTML).toBe('<main></main>')
})
