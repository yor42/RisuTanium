/** Run it in a terminal: `node measure.mjs`. It takes no arguments and talks only to the address below. */
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from './run.mjs'
import { ask } from './terminal.mjs'

if (process.argv.length > 2) {
    console.log('This script takes no arguments. Never put a key on the command line. Nothing was sent.')
    process.exit(1)
}
if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log('Run this in a normal terminal window. Nothing was sent.')
    process.exit(1)
}
const question = (hidden) => async (text) => {
    const answer = await ask(process.stdin, process.stdout, text, hidden)
    if (answer === null) {
        console.log('Stopped. Nothing was sent.')
        process.exit(1)
    }
    return answer
}
process.exitCode = await run({
    url: 'https://api.voyageai.com/v1/contextualizedembeddings',
    out: join(tmpdir(), 'risu-b715', 'voyagefloor', 'voyage-floor-result.json'),
    readLine: question(false),
    readHidden: question(true),
    say: (line) => console.log(line),
})
