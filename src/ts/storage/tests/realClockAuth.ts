/**
 * Tokens for a Node server fixture while the page's `Date` is faked. The server judges a token's `exp` against its own
 * clock, and the fixture's default `authHeader` signs on `Date.now()`, so a faked page clock would sign tokens the server
 * refuses. Every token is signed on the real clock instead, computed per call.
 */
import { vi } from 'vitest'
import type { NodeServerFixture } from './nodeServerFixture'

export function realClockAuth(fixture: NodeServerFixture): () => Promise<string> {
    return () => {
        const issued = Math.floor(vi.getRealSystemTime() / 1000)
        return fixture.signToken({ iat: issued, exp: issued + 300 })
    }
}
