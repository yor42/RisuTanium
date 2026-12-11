import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { randomUuid } from './randomUuid'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// A plain-HTTP page: getRandomValues exists, randomUUID does not.
function stubInsecureCrypto() {
    vi.stubGlobal('crypto', {
        getRandomValues: <T extends ArrayBufferView>(a: T): T => {
            const view = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
            for (let i = 0; i < view.length; i++) view[i] = Math.floor(Math.random() * 256)
            return a
        },
    })
}

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('randomUuid', () => {
    it('uses crypto.randomUUID when present', () => {
        vi.stubGlobal('crypto', { randomUUID: () => 'native-id', getRandomValues: () => { throw new Error('unused') } })
        expect(randomUuid()).toBe('native-id')
    })

    it('falls back to a v4 uuid without crypto.randomUUID', () => {
        stubInsecureCrypto()
        const ids = new Set(Array.from({ length: 50 }, () => randomUuid()))
        expect(ids.size).toBe(50)
        for (const id of ids) expect(id).toMatch(V4)
    })
})

describe('call sites', () => {
    // The module-load and lock-token call sites cannot be imported cheaply, so this guard reads source: a bare
    // crypto.randomUUID() call outside the helper throws on a plain-HTTP page. It fails on the base (3 sites).
    function sources(dir: string): string[] {
        return readdirSync(dir).flatMap((name) => {
            const full = join(dir, name).replace(/\\/g, '/')
            if (statSync(full).isDirectory()) return sources(full)
            const isCode = /\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name) && !/\/tests?\//.test(full)
            return isCode && !full.endsWith('util/randomUuid.ts') ? [full] : []
        })
    }

    it('has no bare crypto.randomUUID() call outside the helper', () => {
        const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
        const offenders = sources('src').filter((f) => /\bcrypto\.randomUUID\(\)/.test(stripComments(readFileSync(f, 'utf8'))))
        expect(offenders).toEqual([])
    })
})
