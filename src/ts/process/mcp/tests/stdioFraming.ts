/**
 * Fixture of the stdio framing of the MCP specification, built the way the real peers behave. It imports no mocked
 * module, so a `vi.mock` factory can load it with `await import`.
 *
 * - The program side is the official SDK `ReadBuffer`: input is split at `\n`, one trailing `\r` is stripped, each line
 *   is parsed as JSON and the rest stays buffered. A message that never gets its `\n` is never seen.
 * - The shell plugin side delivers one stdout event per line with its terminator; a line that straddles the plugin's
 *   read buffer arrives as `...\r` and then `\n`.
 */
export type SdkMessage = Record<string, unknown>

export type StdioEnding = '\n' | '\r\n' | 'split'

export type SdkStdin = {
    /** Takes one `child.write` payload. */
    write: (data: string) => void
}

/**
 * A write that is not exactly one message followed by one `\n` is reported to `onViolation` (the workspace transport
 * writes one message per write). Messages are handed to `onMessage` synchronously, inside the write that completed them.
 */
export function createSdkStdin(onMessage: (message: SdkMessage) => void, onViolation: (data: string) => void): SdkStdin {
    let buffer = ''
    return {
        write: (data) => {
            if (!/^[^\n]+\n$/.test(data)) {
                onViolation(data)
            }
            buffer += data
            let index = buffer.indexOf('\n')
            while (index !== -1) {
                const line = buffer.slice(0, index).replace(/\r$/, '')
                buffer = buffer.slice(index + 1)
                onMessage(JSON.parse(line) as SdkMessage)
                index = buffer.indexOf('\n')
            }
        },
    }
}

/** The stdout events the shell plugin emits for one line of text. */
export function lineEvents(text: string, ending: StdioEnding): string[] {
    if (ending === 'split') {
        return [`${text}\r`, '\n']
    }
    return [`${text}${ending}`]
}

/** The stdout events for one JSON-RPC message. */
export function stdoutEvents(message: SdkMessage, ending: StdioEnding): string[] {
    return lineEvents(JSON.stringify(message), ending)
}
