// @vitest-environment node
/**
 * The page the Node server serves at `/` (`server/node/indexPage.cjs`): the built
 * index.html with the node flag first inside <head>, ahead of the app's own script.
 */
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'

interface IndexPage {
    injectNodeFlag(html: string): string
}

const { injectNodeFlag } = createRequire(import.meta.url)('../../../../server/node/indexPage.cjs') as IndexPage

const FLAG = '<script>globalThis.__NODE__ = true</script>'

describe('injectNodeFlag', () => {
    test('puts the flag first inside <head> and leaves the rest as it was', () => {
        const page = '<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <script type="module" src="/a.js"></script>\n  </head>\n  <body><!-- kept --></body>\n</html>\n'
        expect(injectNodeFlag(page)).toBe(page.replace('<head>', `<head>${FLAG}`))
    })

    test('keeps the attributes of the head tag', () => {
        expect(injectNodeFlag('<head data-x="1"></head>')).toBe(`<head data-x="1">${FLAG}</head>`)
    })

    test('does not take <header> for the head tag', () => {
        expect(() => injectNodeFlag('<body><header></header></body>')).toThrow()
    })
})
