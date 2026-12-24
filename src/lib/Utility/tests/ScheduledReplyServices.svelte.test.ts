// @vitest-environment jsdom

/**
 * T36 what an imported scheduled reply and the held-servers dialog show of the MCP servers: rows, reasons, the generic
 * reason, and names shown as text only. REAL: the components, the held store, the producer of the member (`createRunServices`),
 * the reader. FAKE: the saved conversation and the database. New rule: the components do not exist at the pre-change base.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown>, turns: [] as Array<Record<string, unknown>> }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } }, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/utility/conversations/conversationStore', () => ({
    getSavedConversation: (id: string) => id === 'c1' ? { id, record: {}, turns: h.turns } : undefined,
}))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ toastHost: { postTask: () => 1, updateTask: () => { }, endTask: () => { } } }))

import { language } from 'src/lang'
import { createRunServices } from 'src/ts/process/utility/schedules/runServices'
import type { ShownExternalMember } from 'src/ts/process/utility/schedules/schedExternal'
import { holdServices, resetHeldServicesForTests } from 'src/ts/process/utility/schedules/heldRunServices.svelte'
import ScheduledReplyServices from '../ScheduledReplyServices.svelte'
import ScheduledServicesDialog from '../ScheduledServicesDialog.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

beforeEach(() => {
    h.db = {}
    h.turns = []
    resetHeldServicesForTests()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    resetHeldServicesForTests()
})

function show(props: Record<string, unknown>): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ScheduledReplyServices, { target, props }), target })
    flushSync()
    return target
}

const texts = (target: HTMLElement, id: string): string[] => [...target.querySelectorAll(`[data-testid="${id}"]`)].map((node) => node.textContent?.trim() ?? '')

const SERVER = { calls: 0, failed: 0, bytes: 0 }

describe('T36 the summary of a reply', () => {
    test('a member from the real producer names every server and why it was not used', () => {
        h.db = { utilityMcpServers: [{ id: 's1', name: 'Search' }, { id: 's2', name: 'Files' }] }
        const services = createRunServices(new AbortController().signal)
        services.sync({ tools: true, files: false, services: [{ id: 's2', hash: 'a'.repeat(64) }, { id: 's1', hash: 'b'.repeat(64) }] })
        const external = services.report()
        h.turns = [{ id: 't1', role: 'assistant', content: 'x', at: 1, external }]
        const target = show({ conversationId: 'c1', turnId: 't1' })
        expect(texts(target, 'scheduled-service-name')).toEqual(['Search', 'Files'])
        expect(texts(target, 'scheduled-service-why')).toEqual([language.scheduledRuns.serviceWhy['not-tried'], language.scheduledRuns.serviceWhy['not-tried']])
        expect(texts(target, 'scheduled-service-use')).toEqual([])
    })

    test('calls, failures, amounts, tools, left-out tools, folded rows, a generic reason and a removed server', () => {
        const member: ShownExternalMember = {
            v: 1,
            servers: [
                { name: 'Search', calls: 2, failed: 1, bytes: 3000, tools: [{ name: 'find', calls: 2, failed: 1 }], moreTools: 1, left: 2 },
                { name: '', calls: 0, failed: 0, bytes: 0, why: 'from-the-future' },
            ],
            rest: { servers: 2, calls: 3, failed: 0, bytes: 10 },
        }
        const target = show({ member })
        const text = language.scheduledRuns
        expect(texts(target, 'scheduled-service-name')).toEqual(['Search', text.serviceRemovedName])
        expect(texts(target, 'scheduled-service-use')).toEqual([text.serviceUse(2, 1, 3)])
        expect(texts(target, 'scheduled-service-tool')).toEqual([text.serviceToolUse('find', 2, 1)])
        expect(texts(target, 'scheduled-service-more')).toEqual([text.servicesMoreTools(1)])
        expect(texts(target, 'scheduled-service-left')).toEqual([text.servicesLeftOut(2)])
        expect(texts(target, 'scheduled-service-why')).toEqual([text.serviceWhyOther])
        expect(texts(target, 'scheduled-services-rest')).toEqual([text.servicesRest(2, 3, 0, 1)])
    })

    test('markup in a server or tool name is shown as text', () => {
        const member: ShownExternalMember = { v: 1, servers: [{ ...SERVER, name: '<img src=x>', calls: 1, tools: [{ name: '<b>bold</b>', calls: 1, failed: 0 }] }] }
        const target = show({ member })
        expect(target.querySelector('img')).toBeNull()
        expect(target.querySelector('b')).toBeNull()
        expect(texts(target, 'scheduled-service-name')).toEqual(['<img src=x>'])
    })

    test('a saved member that cannot be read says so, and a reply without one shows nothing', () => {
        h.turns = [{ id: 't1', role: 'assistant', content: 'x', at: 1, external: { v: 9 } }, { id: 't2', role: 'assistant', content: 'y', at: 2 }]
        expect(texts(show({ conversationId: 'c1', turnId: 't1' }), 'scheduled-services-unreadable')).toEqual([language.scheduledRuns.servicesUnreadable])
        expect(show({ conversationId: 'c1', turnId: 't2' }).textContent?.trim()).toBe('')
    })

    test('permissions that were never read are said', () => {
        const target = show({ member: { v: 1, servers: [], unread: true } satisfies ShownExternalMember })
        expect(texts(target, 'scheduled-services-unread')).toEqual([language.scheduledRuns.servicesUnread])
    })
})

describe('the held-servers dialog', () => {
    test('lists a summary run and an approval-log run, the latter with the servers, tools and the unknown-results line', () => {
        holdServices({ run: 'a', name: 'water the plants', summary: { v: 1, servers: [{ ...SERVER, name: 'Search', why: 'unreachable' }] } })
        holdServices({ run: 'b', name: '', log: [{ name: null, tools: ['push', 'pull'] }] })
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(ScheduledServicesDialog, { target, props: {} }), target })
        flushSync()
        expect(document.querySelectorAll('[data-testid="scheduled-services-item"]')).toHaveLength(2)
        expect(document.body.textContent).toContain(language.scheduledRuns.serviceWhy.unreachable)
        expect(document.body.textContent).toContain(language.scheduledRuns.servicesLetThrough)
        const log = document.querySelector('[data-testid="scheduled-services-log-server"]')!
        expect(log.textContent).toContain(language.scheduledRuns.serviceRemovedName)
        expect(log.textContent).toContain('push, pull')
    })
})
