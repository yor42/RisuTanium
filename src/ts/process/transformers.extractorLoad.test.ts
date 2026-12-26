// @vitest-environment happy-dom
/**
 * Who may load and dispose the local feature-extraction model: one load per model however many calls wait for it, no
 * model disposed while a call still needs it, and no call waiting for another model's download.
 *
 * Drives the REAL `runEmbedding`. MOCKED: `@huggingface/transformers` `pipeline` (loads, inferences and disposes can each
 * be held or made to fail), the Cache API, the asset store. An inference of the fake checks "disposed" when it runs and when
 * it ends, not when it is called, because the library starts the session in a later microtask. Nothing here says anything
 * about the real ONNX runtime.
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved; every
 * other test is a regression reproducer for the behaviour it names.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const X = 'Xenova/all-MiniLM-L6-v2'
const Y = 'nomic-ai/nomic-embed-text-v1.5'
const Z = 'Xenova/multilingual-e5-small'
type Model = typeof X | typeof Y | typeof Z

const h = vi.hoisted(() => {
    interface Gate { promise: Promise<void>, open: () => void }
    const gate = (): Gate => {
        let open = () => {}
        const promise = new Promise<void>((resolve) => { open = resolve })
        return { promise, open }
    }
    const box = {
        loadGates: new Map<string, Gate>(),
        inferGates: new Map<string, Gate[]>(),
        holdInfer: new Set<string>(),
        disposeGates: new Map<string, Gate>(),
        failLoads: new Set<string>(),
        failDisposes: new Set<string>(),
        log: [] as string[],
        gate,
        reset() {
            box.loadGates.clear()
            box.inferGates.clear()
            box.holdInfer.clear()
            box.disposeGates.clear()
            box.failLoads.clear()
            box.failDisposes.clear()
            box.log.length = 0
        },
        pipeline: async (_task: string, model: string) => {
            box.log.push('load ' + model)
            await box.loadGates.get(model)?.promise
            if (box.failLoads.delete(model)) {
                throw new Error('load failed ' + model)
            }
            let disposed = false
            const alive = () => {
                if (disposed) {
                    throw new Error('disposed ' + model)
                }
            }
            const extractor = async (texts: string[]) => {
                const held = box.holdInfer.has(model) ? box.gate() : null
                if (held) {
                    const list = box.inferGates.get(model) ?? []
                    list.push(held)
                    box.inferGates.set(model, list)
                }
                await Promise.resolve()
                alive()
                await held?.promise
                alive()
                const data = new Float32Array(texts.length * 2)
                texts.forEach((_text, i) => { data[i * 2] = model.length })
                return { data }
            }
            extractor.dispose = async () => {
                box.log.push('dispose ' + model)
                disposed = true
                await box.disposeGates.get(model)?.promise
                box.log.push('disposed ' + model)
                if (box.failDisposes.has(model)) {
                    throw new Error('dispose failed ' + model)
                }
            }
            return extractor
        },
    }
    return box
})

vi.mock('@huggingface/transformers', () => ({
    env: { backends: { onnx: { wasm: {} } } },
    pipeline: (task: string, model: string) => h.pipeline(task, model),
}))
vi.mock('./onnxRuntimeSource', () => ({ useBundledOnnxRuntime: () => {} }))
vi.mock(import('../globalApi.svelte'), () => ({ loadAsset: vi.fn(), saveAsset: vi.fn() }) as unknown as typeof import('../globalApi.svelte'))
vi.mock(import('../util'), () => ({ asBuffer: (b: ArrayBuffer) => b, selectSingleFile: vi.fn() }) as unknown as typeof import('../util'))

let runEmbedding: typeof import('./transformers').runEmbedding
const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => { unhandled.push(reason) }

interface Call { status: 'pending' | 'done' | 'failed', vector?: number, error?: unknown }

function call(model: Model): Call {
    const state: Call = { status: 'pending' }
    runEmbedding(['text'], model, 'wasm', 'mean').then(
        (vectors) => { state.status = 'done'; state.vector = vectors[0][0] },
        (error: unknown) => { state.status = 'failed'; state.error = error },
    )
    return state
}

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
        await vi.dynamicImportSettled()
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

async function run(model: Model): Promise<Call> {
    const state = call(model)
    await settle()
    return state
}

function holdLoad(model: Model): () => void {
    const gate = h.gate()
    h.loadGates.set(model, gate)
    return () => {
        h.loadGates.delete(model)
        gate.open()
    }
}

/** Opens the oldest held inference of `model`. */
function releaseOne(model: Model): void {
    h.inferGates.get(model)?.shift()?.open()
}

const count = (entry: string) => h.log.filter((line) => line === entry).length
const loadsOf = (model: Model) => count('load ' + model)
const disposesOf = (model: Model) => count('dispose ' + model)

beforeEach(async () => {
    h.reset()
    unhandled.length = 0
    process.on('unhandledRejection', onUnhandled)
    vi.stubGlobal('caches', { open: async () => ({ put: async () => {}, match: async () => undefined }) })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.resetModules()
    runEmbedding = (await import('./transformers')).runEmbedding
})

afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('one local feature-extraction model at a time, without breaking a running call', () => {
    test('T1 two calls for one model during a load start one load and both resolve', async () => {
        const arrive = holdLoad(X)
        const first = call(X)
        const second = call(X)
        await settle()
        expect(loadsOf(X)).toBe(1)
        arrive()
        await settle()
        expect([first.status, second.status]).toEqual(['done', 'done'])
    })

    test('T2 a call for the previous model while the next one loads is served without waiting for it', async () => {
        await run(X)
        const arrive = holdLoad(Y)
        const next = call(Y)
        await settle()
        const previous = await run(X)
        expect(previous.status).toBe('done')
        expect(previous.vector).toBe(X.length)
        expect(next.status).toBe('pending')
        arrive()
        await settle()
        expect(next.status).toBe('done')
        expect(next.vector).toBe(Y.length)
    })

    test('guard: T3 a failed first load is retried, and a new load waits for the dispose of an idle model', async () => {
        h.failLoads.add(X)
        expect((await run(X)).status).toBe('failed')
        expect((await run(X)).status).toBe('done')
        expect(loadsOf(X)).toBe(2)

        const gate = h.gate()
        h.disposeGates.set(X, gate)
        const next = await run(Y)
        expect(disposesOf(X)).toBe(1)
        expect(loadsOf(Y)).toBe(0)
        gate.open()
        await settle()
        expect(next.status).toBe('done')
        expect(h.log.indexOf('disposed ' + X)).toBeLessThan(h.log.indexOf('load ' + Y))
    })

    test('guard: T24 a model that arrives after another was asked for still serves the call that wanted it', async () => {
        const arriveX = holdLoad(X)
        const arriveY = holdLoad(Y)
        const a = call(X)
        await settle()
        const b = call(Y)
        await settle()
        arriveX()
        await settle()
        expect(a.status).toBe('done')
        expect(a.vector).toBe(X.length)
        arriveY()
        await settle()
        expect(b.status).toBe('done')
        expect(b.vector).toBe(Y.length)
    })

    test('T25 a model with two running inferences is disposed once, after both have settled', async () => {
        await run(X)
        h.holdInfer.add(X)
        const one = call(X)
        const two = call(X)
        await settle()
        const other = await run(Y)
        expect(disposesOf(X)).toBe(0)
        releaseOne(X)
        await settle()
        expect(disposesOf(X)).toBe(0)
        releaseOne(X)
        await settle()
        expect([one.status, two.status, other.status]).toEqual(['done', 'done', 'done'])
        expect(disposesOf(X)).toBe(1)
    })
})

describe('T26 a replaced model that is still needed is shared, and released after its last use', () => {
    test('(a) the model replaced during its own load is disposed once and the current one is kept', async () => {
        const arriveX = holdLoad(X)
        const arriveY = holdLoad(Y)
        const a = call(X)
        await settle()
        const b = call(Y)
        await settle()
        arriveX()
        await settle()
        arriveY()
        await settle()
        expect([a.status, b.status]).toEqual(['done', 'done'])
        expect(disposesOf(X)).toBe(1)
        expect(disposesOf(Y)).toBe(0)
        await run(Y)
        expect(loadsOf(Y)).toBe(1)
    })

    test('(b) a model in use is found again while another loads, with no second load', async () => {
        await run(X)
        h.holdInfer.add(X)
        const first = call(X)
        await settle()
        const arriveY = holdLoad(Y)
        const other = call(Y)
        await settle()
        const second = call(X)
        await settle()
        expect(loadsOf(X)).toBe(1)
        releaseOne(X)
        releaseOne(X)
        await settle()
        arriveY()
        await settle()
        expect([first.status, second.status, other.status]).toEqual(['done', 'done', 'done'])
        expect(disposesOf(Y)).toBe(1)
        expect(disposesOf(X)).toBe(0)
    })

    test('(c) a running load is shared after another model was used in between', async () => {
        const arriveY = holdLoad(Y)
        const first = call(Y)
        await settle()
        const between = await run(X)
        const second = call(Y)
        await settle()
        expect(loadsOf(Y)).toBe(1)
        arriveY()
        await settle()
        expect([between.status, first.status, second.status]).toEqual(['done', 'done', 'done'])
        expect(loadsOf(Y)).toBe(1)
    })

    test('(d) a third model waits for neither, and the first two are disposed once', async () => {
        await run(X)
        h.holdInfer.add(X)
        const x = call(X)
        await settle()
        const arriveY = holdLoad(Y)
        const y = call(Y)
        await settle()
        const z = await run(Z)
        expect(z.status).toBe('done')
        expect(y.status).toBe('pending')
        releaseOne(X)
        arriveY()
        await settle()
        expect([x.status, y.status]).toEqual(['done', 'done'])
        expect([disposesOf(X), disposesOf(Y), disposesOf(Z)]).toEqual([1, 1, 0])
    })

    test('(e) going back to a model in use releases the loaded and idle one', async () => {
        await run(X)
        h.holdInfer.add(X)
        const first = call(X)
        await settle()
        expect((await run(Y)).status).toBe('done')
        const second = call(X)
        await settle()
        expect(disposesOf(Y)).toBe(1)
        releaseOne(X)
        releaseOne(X)
        await settle()
        expect([first.status, second.status]).toEqual(['done', 'done'])
        expect(loadsOf(X)).toBe(1)
    })
})

describe('T27 a failed load or dispose costs no other call', () => {
    test('(a) after the next model fails to load, the idle one and then the failed one work again', async () => {
        await run(X)
        h.failLoads.add(Y)
        expect((await run(Y)).status).toBe('failed')
        const x = await run(X)
        expect(x.status).toBe('done')
        const y = await run(Y)
        expect(y.status).toBe('done')
    })

    test('(b) a failed load leaves a model in use to finish', async () => {
        await run(X)
        h.holdInfer.add(X)
        const x = call(X)
        await settle()
        h.failLoads.add(Y)
        expect((await run(Y)).status).toBe('failed')
        releaseOne(X)
        await settle()
        expect(x.status).toBe('done')
        h.holdInfer.clear()
        expect((await run(Y)).status).toBe('done')
    })

    test('(c) a dispose that rejects fails neither the new load nor the finished call', async () => {
        await run(X)
        h.failDisposes.add(X)
        const next = await run(Y)
        expect(next.status).toBe('done')

        h.failDisposes.add(Y)
        h.holdInfer.add(Y)
        const running = call(Y)
        await settle()
        const other = await run(Z)
        releaseOne(Y)
        await settle()
        expect([running.status, other.status]).toEqual(['done', 'done'])
        expect(disposesOf(Y)).toBe(1)
        expect(unhandled).toEqual([])
    })
})
