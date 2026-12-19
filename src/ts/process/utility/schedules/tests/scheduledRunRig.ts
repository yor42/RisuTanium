import { vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'

/**
 * The state the scheduled-run tests' module mocks read: the byte store behind the state file, the store kind, and the model
 * request spies. It imports nothing from the code under test, so a mock factory can load it without a cycle.
 */
export const rig = {
    store: null as ByteStore | null,
    kind: 'tauri',
    /** The save loop's state as the conversation engine reads it. */
    stopped: false,
    parked: false,
    /** `requestChatDataMain`. */
    request: vi.fn(),
    /** The outer `requestChatData`, which a scheduled run must never call. */
    outer: vi.fn(),
}
