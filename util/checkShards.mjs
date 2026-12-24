// Fails unless the CI shards together run every test file exactly once. It asks the configured vitest sequencer for each
// shard of the files vitest finds here, with the shard count the workflow passes to vitest.
import { readFileSync } from 'node:fs'
import { createVitest } from 'vitest/node'

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const count = Number(/--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/.exec(workflow)?.[1])
if (!(count >= 1)) throw new Error('no --shard=.../N in .github/workflows/ci.yml')

const vitest = await createVitest('test', { watch: false })
try {
  const specs = await vitest.globTestSpecifications()
  const Sequencer = vitest.config.sequence.sequencer
  const runs = new Map(specs.map((spec) => [spec.moduleId, 0]))
  const sizes = []
  for (let index = 1; index <= count; index++) {
    vitest.config.shard = { index, count }
    const part = await new Sequencer(vitest).shard([...specs])
    sizes.push(part.length)
    for (const spec of part) runs.set(spec.moduleId, (runs.get(spec.moduleId) ?? 0) + 1)
  }
  const wrong = [...runs].filter(([, times]) => times !== 1)
  if (specs.length === 0 || wrong.length > 0) {
    for (const [file, times] of wrong) console.error(`${file} runs ${times} times`)
    console.error(`shard check failed: ${specs.length} test files, ${wrong.length} not run exactly once`)
    process.exitCode = 1
  } else {
    console.log(`${specs.length} test files, each in exactly one of ${count} shards (${sizes.join(', ')})`)
  }
} finally {
  await vitest.close()
}
