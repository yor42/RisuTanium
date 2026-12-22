/**
 * T-V2: the boot registration reports the page ready only after the quit listener exists; plus the wrappers'
 * answer checks and the boot wiring's place in bootstrap.ts.
 */
import { describe, expect, test } from 'vitest'
import {
    DESKTOP_QUIT_EVENT,
    DESKTOP_TRAY_NAVIGATE_EVENT,
    confirmQuit,
    getLoginLaunch,
    getShellPrefs,
    registerDesktopQuit,
    registerTrayNavigation,
    setLoginLaunch,
    setShellPrefs,
    setTrayMenu,
    type NativeCall,
} from './desktopShellNative'
import bootstrapSource from '../bootstrap.ts?raw'

function deferred(): { promise: Promise<void>, resolve: () => void } {
    let resolve: () => void = () => {}
    const promise = new Promise<void>((done) => {
        resolve = done
    })
    return { promise, resolve }
}

async function flushMicrotasks(): Promise<void> {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve()
    }
}

describe('registerDesktopQuit', () => {
    test('invokes page ready only after the listen promise resolves', async () => {
        const listening = deferred()
        const log: string[] = []
        const done = registerDesktopQuit({
            listen: (event) => {
                log.push(`listen ${event}`)
                return listening.promise
            },
            call: async (command) => {
                log.push(`call ${command}`)
                return null
            },
            onQuitRequested: () => {},
        })
        await flushMicrotasks()
        expect(log).toEqual([`listen ${DESKTOP_QUIT_EVENT}`])
        listening.resolve()
        await done
        expect(log).toEqual([`listen ${DESKTOP_QUIT_EVENT}`, 'call desktop_shell_page_ready'])
    })

    test('a failed listen never reports ready', async () => {
        const log: string[] = []
        await expect(registerDesktopQuit({
            listen: async () => {
                throw new Error('no bridge')
            },
            call: async (command) => {
                log.push(command)
                return null
            },
            onQuitRequested: () => {},
        })).rejects.toThrow('no bridge')
        expect(log).toEqual([])
    })

    test('the registered handler runs the quit request', async () => {
        let handler: (() => void) | null = null
        let runs = 0
        await registerDesktopQuit({
            listen: async (_event, callback) => {
                handler = callback
            },
            call: async () => null,
            onQuitRequested: () => {
                runs += 1
            },
        })
        handler!()
        expect(runs).toBe(1)
    })
})

describe('the wrappers', () => {
    test('prefs answers are narrowed and the set call carries closeToTray', async () => {
        const calls: Array<[string, Record<string, unknown> | undefined]> = []
        const call: NativeCall = async (command, args) => {
            calls.push([command, args])
            return { closeToTray: true, trayPresent: false }
        }
        expect(await getShellPrefs(call)).toEqual({ closeToTray: true, trayPresent: false })
        expect(await setShellPrefs(true, call)).toEqual({ closeToTray: true, trayPresent: false })
        await confirmQuit(call)
        expect(calls).toEqual([
            ['desktop_shell_get_prefs', undefined],
            ['desktop_shell_set_prefs', { closeToTray: true }],
            ['desktop_quit_confirm', undefined],
        ])
    })

    test('a malformed prefs answer is refused', async () => {
        await expect(getShellPrefs(async () => ({ closeToTray: 'yes', trayPresent: false }))).rejects.toThrow()
        await expect(getShellPrefs(async () => null)).rejects.toThrow()
    })
})

describe('the launch-at-login wrappers', () => {
    test('the commands and the argument key are the ones Rust registers', async () => {
        const calls: Array<[string, Record<string, unknown> | undefined]> = []
        const call: NativeCall = async (command, args) => {
            calls.push([command, args])
            return { supported: true, enabled: true }
        }
        expect(await getLoginLaunch(call)).toEqual({ supported: true, enabled: true })
        expect(await setLoginLaunch(true, call)).toEqual({ supported: true, enabled: true })
        expect(calls).toEqual([
            ['desktop_login_get', undefined],
            ['desktop_login_set', { enabled: true }],
        ])
    })

    test('a malformed answer is refused', async () => {
        await expect(getLoginLaunch(async () => ({ supported: true, enabled: 'yes' }))).rejects.toThrow()
        await expect(getLoginLaunch(async () => ({ supported: true }))).rejects.toThrow()
        await expect(getLoginLaunch(async () => null)).rejects.toThrow()
        await expect(setLoginLaunch(false, async () => 'ok')).rejects.toThrow()
    })
})

describe('the boot wiring in bootstrap.ts', () => {
    const source = bootstrapSource.replace(/\r\n/g, '\n')
    const registration = source.indexOf('registerDesktopQuit(')

    test('registers after the writable branch has started saveDb and only on a desktop page', () => {
        expect(registration).toBeGreaterThan(-1)
        const saveDb = source.indexOf('                saveDb()\n')
        expect(saveDb).toBeGreaterThan(-1)
        expect(registration).toBeGreaterThan(saveDb)
        const gate = source.lastIndexOf('if (isTauriDesktop) {', registration)
        expect(gate).toBeGreaterThan(saveDb)
        expect(registration - gate).toBeLessThan(200)
    })

    test('is not awaited', () => {
        const line = source.slice(source.lastIndexOf('\n', registration), registration)
        expect(line).toContain('void ')
        expect(line).not.toContain('await')
    })
})

describe('the tray menu bridge', () => {
    test('setTrayMenu hands the spec to desktop_shell_set_menu', async () => {
        const calls: Array<[string, unknown]> = []
        const spec = { open: 'O', settings: 'S', home: 'H', quit: 'Q', modes: [{ id: 'rp', label: 'R' }], quickChat: 'QC' }
        await setTrayMenu(spec, async (command, args) => {
            calls.push([command, args])
            return null
        })
        expect(calls).toEqual([['desktop_shell_set_menu', { spec }]])
    })

    test('registerTrayNavigation listens on the navigate event and passes the payload through', async () => {
        const seen: unknown[] = []
        let registered: { event: string, handler: (event: { payload: unknown }) => void } | null = null
        await registerTrayNavigation((target) => seen.push(target), async (event, handler) => {
            registered = { event, handler }
        })
        expect(registered!.event).toBe(DESKTOP_TRAY_NAVIGATE_EVENT)
        expect(DESKTOP_TRAY_NAVIGATE_EVENT).toBe('desktop-tray-navigate')
        registered!.handler({ payload: 'home:rp' })
        expect(seen).toEqual(['home:rp'])
    })
})

describe('the tray wiring in bootstrap.ts', () => {
    const source = bootstrapSource.replace(/\r\n/g, '\n')

    test('starts only after the page reported ready, listener first', () => {
        const ready = source.indexOf('registerDesktopQuit(')
        const listener = source.indexOf('registerTrayNavigation(')
        const sync = source.indexOf('startTrayMenuSync()')
        expect(ready).toBeGreaterThan(-1)
        expect(listener).toBeGreaterThan(ready)
        expect(sync).toBeGreaterThan(listener)
        expect(source.slice(ready, listener)).toContain('.then(async () => {')
    })
})
