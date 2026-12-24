// Replaces vitest's hash-of-the-path sharding with a split by recorded duration. The run order inside a shard stays vitest's.
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { BaseSequencer } from 'vitest/node'
import { splitIntoShards } from './testShards.mjs'

export default class TimedShardSequencer extends BaseSequencer {
  async shard(files) {
    const { root, shard } = this.ctx.config
    const timings = JSON.parse(readFileSync(new URL('./testTimings.json', import.meta.url), 'utf8'))
    const pathOf = (spec) => relative(root, spec.moduleId).replaceAll('\\', '/')
    const mine = new Set(splitIntoShards(files.map(pathOf), shard.count, timings)[shard.index - 1])
    return files.filter((spec) => mine.has(pathOf(spec)))
  }
}
