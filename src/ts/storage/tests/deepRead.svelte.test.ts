import { flushSync } from 'svelte'
import { SvelteDate, SvelteMap, SvelteSet } from 'svelte/reactivity'
import { afterEach, describe, expect, test } from 'vitest'
import { deepRead } from '../deepRead'

// `deepRead` stands in for `$state.snapshot` inside tracking effects: an effect that calls either must re-run on exactly
// the same writes. Each row builds one state per walker, writes the same way, and compares the re-run counts.

let stop: Array<() => void> = []

afterEach(() => {
    for (const fn of stop) {
        fn()
    }
    stop = []
})

// Sources the toJSON methods below read, and the switch of the throwing one.
const other = $state({ v: 0 })
const gate = { armed: false }

class ReadingDate extends Date {
    toJSON(): string {
        void other.v
        return 'x'
    }
}

// A class instance: an object literal would be a plain object, and its toJSON key would never be called.
class Holder {
    toJSON(): { v: number } {
        return { v: other.v }
    }
}

class Thrower {
    toJSON(): object {
        if (gate.armed) {
            throw new Error('toJSON failed')
        }
        return {}
    }
}

class Marker {}

type Walker = (value: unknown) => void

const walkers: Array<[string, Walker]> = [
    ['snapshot', (value) => { $state.snapshot(value) }],
    ['deepRead', deepRead],
]

function rerunsAfter<T>(walk: Walker, make: () => T, write: (state: T) => void): number {
    const state = $state(make()) as T
    let runs = 0
    stop.push($effect.root(() => {
        $effect(() => {
            runs++
            walk(state)
        })
    }))
    flushSync()
    runs = 0
    write(state)
    flushSync()
    return runs
}

function compare<T>(make: () => T, write: (state: T) => void): { snapshot: number, deepRead: number } {
    const [snapshot, read] = walkers.map(([, walk]) => rerunsAfter(walk, make, write))
    return { snapshot, deepRead: read }
}

describe('deepRead registers the sources $state.snapshot registers', () => {
    // Compatibility guards: both walkers run on the same writes. Where a count is stated it is what the snapshot gives.
    test('nested plain objects', () => {
        const counts = compare(() => ({ a: { b: { c: 1 } } }), (x) => { x.a.b.c++ })
        expect(counts).toEqual({ snapshot: 1, deepRead: 1 })
    })

    test('array elements, a hole filled and a push', () => {
        for (const write of [
            (x: { list: number[] }) => { x.list[0] = 9 },
            (x: { list: number[] }) => { x.list[1] = 2 },
            (x: { list: number[] }) => { x.list.push(4) },
        ]) {
            const counts = compare(() => ({ list: [1, , 3] as number[] }), write)
            expect(counts.deepRead).toBe(counts.snapshot)
            expect(counts.snapshot).toBeGreaterThan(0)
        }
    })

    test('an element nested in an array of objects', () => {
        const counts = compare(() => ({ list: [{ v: 1 }, { v: 2 }] }), (x) => { x.list[1].v = 3 })
        expect(counts).toEqual({ snapshot: 1, deepRead: 1 })
    })

    test('a key added after the first run', () => {
        const counts = compare(() => ({ obj: { a: 1 } as Record<string, number> }), (x) => { x.obj.b = 2 })
        expect(counts).toEqual({ snapshot: 1, deepRead: 1 })
    })

    test('a non-index property on an array gives the same count', () => {
        const counts = compare(() => ({ list: [1, 2] as number[] & { extra?: number } }), (x) => { x.list.extra = 1 })
        expect(counts.deepRead).toBe(counts.snapshot)
    })

    test('a SvelteMap set and a SvelteSet add re-run both; a nested write inside a Map entry re-runs neither', () => {
        expect(compare(() => ({ m: new SvelteMap([['k', { n: 1 }]]) }), (x) => { x.m.set('z', { n: 2 }) })).toEqual({ snapshot: 1, deepRead: 1 })
        expect(compare(() => ({ s: new SvelteSet([1]) }), (x) => { x.s.add(2) })).toEqual({ snapshot: 1, deepRead: 1 })
        // The entry holds a state proxy, so a walker that entered the entries would register its source.
        expect(compare(() => {
            const inner: { n: number } = $state({ n: 1 })
            return { m: new SvelteMap([['k', inner]]) }
        }, (x) => { x.m.get('k')!.n = 5 })).toEqual({ snapshot: 0, deepRead: 0 })
    })

    test('SvelteDate.setTime re-runs both', () => {
        expect(compare(() => ({ d: new SvelteDate(0) }), (x) => { x.d.setTime(5) })).toEqual({ snapshot: 1, deepRead: 1 })
    })

    // A Date is read by getTime(); its toJSON is never called, so a source its toJSON reads is not registered.
    test('a Date subclass whose toJSON reads another state: neither re-runs on that state', () => {
        other.v = 0
        expect(compare(() => ({ d: new ReadingDate(0) }), () => { other.v++ })).toEqual({ snapshot: 0, deepRead: 0 })
    })

    test('a class instance with toJSON: both read the source toJSON reads', () => {
        other.v = 0
        expect(compare(() => ({ j: new Holder() }), () => { other.v++ })).toEqual({ snapshot: 1, deepRead: 1 })
    })

    test('a shared sub-object is read once and re-runs once', () => {
        const counts = compare(() => {
            const shared = { v: 1 }
            return { a: shared, b: shared }
        }, (x) => { x.a.v = 2 })
        expect(counts).toEqual({ snapshot: 1, deepRead: 1 })
    })

    test('a cycle ends the walk and re-runs once', () => {
        type Node = { v: number, self?: Node }
        const counts = compare(() => {
            // Already a proxy, so `self` reads back as the same object; a raw cycle would expand into new proxies forever.
            const node: Node = $state({ v: 1 })
            node.self = node
            return node
        }, (x) => { x.v = 2 })
        expect(counts).toEqual({ snapshot: 1, deepRead: 1 })
    })

    test('an array that holds itself ends the walk and re-runs as often as the snapshot does', () => {
        const counts = compare(() => {
            const list: unknown[] = $state([])
            list.push(list)
            return { list }
        }, (x) => { x.list.push(1) })
        expect(counts.deepRead).toBe(counts.snapshot)
        expect(counts.snapshot).toBeGreaterThan(0)
    })

    test('a primitive and a null read nothing', () => {
        expect(() => {
            deepRead(1)
            deepRead(null)
            deepRead(undefined)
            deepRead('text')
        }).not.toThrow()
    })

    test('an object of another class is not copied: structuredClone is never called with it', () => {
        const marker = new Marker()
        const original = globalThis.structuredClone
        const seen: unknown[] = []
        globalThis.structuredClone = ((value: unknown, options?: StructuredSerializeOptions) => {
            seen.push(value)
            return original(value, options)
        }) as typeof structuredClone
        try {
            deepRead({ marker })
        } finally {
            globalThis.structuredClone = original
        }
        expect(seen).toEqual([])
    })
})

describe('deepRead keeps no state between calls', () => {
    // Compatibility guard: both walkers throw on the same value, and the walk after the throw is unaffected.
    test('a throwing toJSON ends both walks, and a later walk of a node the first one visited still registers it', () => {
        gate.armed = true
        const x = $state({ shared: { v: 0 }, j: new Thrower() })
        expect(() => $state.snapshot(x)).toThrow('toJSON failed')
        expect(() => deepRead(x)).toThrow('toJSON failed')
        gate.armed = false

        let runs = 0
        stop.push($effect.root(() => {
            $effect(() => {
                runs++
                deepRead(x.shared)
            })
        }))
        flushSync()
        runs = 0
        x.shared.v++
        flushSync()
        expect(runs).toBe(1)
    })

    test('two calls over the same value both register it', () => {
        const x = $state({ shared: { v: 0 } })
        let runs = 0
        stop.push($effect.root(() => {
            $effect(() => {
                runs++
                deepRead(x)
                deepRead(x.shared)
            })
        }))
        flushSync()
        runs = 0
        x.shared.v++
        flushSync()
        expect(runs).toBe(1)
    })
})
