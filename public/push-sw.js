// The service worker of browser push. It shows one notice for each push and opens the app on a press. It reads and stores
// nothing, holds no secret and has no `fetch` listener, so no request of the app goes through it.

const ICON = '/logo_192.png'

self.addEventListener('install', () => {
    self.skipWaiting()
})

// Always exactly one notice, also with a page open: a browser may take push away from a site that shows nothing.
self.addEventListener('push', (event) => {
    event.waitUntil(show(event.data))
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const data = event.notification.data
    event.waitUntil(bringUp(data && typeof data.open === 'string' ? data.open : ''))
})

function read(data) {
    try {
        const value = data.json()
        return value && value.v === 1 && typeof value.title === 'string' && value.title !== '' ? value : null
    } catch {
        return null
    }
}

// Broken, empty or newer data shows the app's name without text: no words, so no language is needed.
function show(data) {
    const value = read(data)
    const options = { icon: ICON, data: { open: '', at: Date.now() } }
    if (value === null) {
        return self.registration.showNotification('RisuTanium', options)
    }
    if (typeof value.body === 'string') {
        options.body = value.body
    }
    if (typeof value.tag === 'string') {
        options.tag = value.tag
    }
    if (typeof value.open === 'string') {
        options.data.open = value.open
    }
    return self.registration.showNotification(value.title, options)
}

// A window of the app itself: not the runner page, not the download helper.
function isAppWindow(client) {
    const url = new URL(client.url)
    return url.pathname === '/' && url.hash !== '#risu-runner'
}

// Tells the most recently used window of the app, or opens one. A tab that was open when push was turned on is not
// controlled by this worker, so it is asked for by name.
async function bringUp(open) {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const app = windows.find(isAppWindow)
    if (app) {
        try {
            await app.focus()
            app.postMessage({ type: 'risu-push-open', open })
            return
        } catch {
            // A window that cannot be focused gets a new one instead.
        }
    }
    await self.clients.openWindow(open === '' ? '/' : `/#risu-notice=${encodeURIComponent(open)}`)
}
