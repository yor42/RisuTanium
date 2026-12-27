/** Terminal input. Both questions need a real terminal, so a key cannot arrive from a pipe, a file or an argument. */

/** Reads one line from a raw terminal. `hidden` echoes nothing, not even the length. Ctrl+C gives null. */
export function ask(input, output, question, hidden) {
    return new Promise((resolve) => {
        output.write(question)
        let text = ''
        const finish = (value) => {
            input.off('data', onData)
            input.setRawMode(false)
            input.pause()
            output.write('\n')
            resolve(value)
        }
        const onData = (chunk) => {
            // Some terminals wrap a paste in these markers.
            for (const c of String(chunk).replace(/\x1b\[20[01]~/g, '')) {
                if (c === '\r' || c === '\n') return finish(text)
                if (c === '\x03') return finish(null)
                if (c === '\b' || c === '\x7f') {
                    if (text !== '' && !hidden) output.write('\b \b')
                    text = text.slice(0, -1)
                } else {
                    text += c
                    if (!hidden) output.write(c)
                }
            }
        }
        input.setEncoding('utf8')
        input.setRawMode(true)
        input.on('data', onData)
        input.resume()
    })
}
