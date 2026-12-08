// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { nearViewport } from './nearViewport.svelte'

/**
 * The scroll root is resolved once per ancestor per synchronous batch, so a list of N rows costs O(depth)
 * computed-style reads, not O(N x depth). No layout is claimed: the spy counts style reads only.
 */

const DEPTH = 4

/** Records the root each observer is created with; reports nothing. */
class RootRecordingObserver {
    static instances: RootRecordingObserver[] = []
    readonly root: Element | null
    constructor(_callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.root = (options?.root as Element | null | undefined) ?? null
        RootRecordingObserver.instances.push(this)
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}

function buildList(rows: number) {
    const root = document.createElement('div')
    root.style.overflowY = 'auto'
    let parent: HTMLElement = root
    for (let i = 0; i < DEPTH; i++) {
        const level = document.createElement('div')
        parent.append(level)
        parent = level
    }
    document.body.append(root)
    const nodes: HTMLElement[] = []
    for (let i = 0; i < rows; i++) {
        const node = document.createElement('div')
        parent.append(node)
        nodes.push(node)
    }
    return { root, nodes }
}

beforeEach(() => {
    RootRecordingObserver.instances.length = 0
    vi.stubGlobal('IntersectionObserver', RootRecordingObserver)
})

afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('nearViewport scroll-root cache', () => {
    test('A5: style reads do not grow with the row count', () => {
        const spy = vi.spyOn(globalThis, 'getComputedStyle')
        const small = buildList(2)
        small.nodes.forEach((node) => nearViewport(node, { onChange: () => {} }))
        const smallCount = spy.mock.calls.length
        document.body.replaceChildren()
        spy.mockClear()
        const large = buildList(200)
        large.nodes.forEach((node) => nearViewport(node, { onChange: () => {} }))
        const largeCount = spy.mock.calls.length
        expect(largeCount).toBe(smallCount)
        expect(largeCount).toBeLessThanOrEqual(DEPTH + 1)
    })

    test('every row of the batch observes the same resolved root', () => {
        const { root, nodes } = buildList(5)
        const actions = nodes.map((node) => nearViewport(node, { onChange: () => {} }))
        const roots = new Set(RootRecordingObserver.instances.map((observer) => observer.root))
        expect(roots).toEqual(new Set([root]))
        actions.forEach((action) => action.destroy())
    })

    test('a style change between batches is re-read', async () => {
        const { root, nodes } = buildList(1)
        const first = nearViewport(nodes[0], { onChange: () => {} })
        first.destroy()
        await Promise.resolve()
        root.style.overflowY = 'visible'
        RootRecordingObserver.instances.length = 0
        const second = nearViewport(nodes[0], { onChange: () => {} })
        expect(RootRecordingObserver.instances.every((observer) => observer.root === null)).toBe(true)
        second.destroy()
    })

    test('a throwing getComputedStyle still fails open', async () => {
        const { nodes } = buildList(1)
        const spy = vi.spyOn(globalThis, 'getComputedStyle').mockImplementationOnce(() => {
            throw new Error('boom')
        })
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const onChange = vi.fn()
        const action = nearViewport(nodes[0], { onChange })
        expect(onChange).toHaveBeenCalledWith(true, nodes[0])
        action.destroy()
        spy.mockRestore()
    })
})
