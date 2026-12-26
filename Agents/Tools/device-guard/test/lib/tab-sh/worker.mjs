// One fake device in its own process (see pool.mjs). It replies with what the run did, as plain data.
import { createRig } from './device.mjs'

const rig = await createRig(process.argv[2])
// What a run did, as plain data. `world` is the device and the app as the run left them.
const plain = (r) => ({
  exit: r.exit, line: r.line, die: r.die ?? null, log: r.log, effects: r.effects, forwards: [...r.forwards], left: r.left, slept: r.slept,
  applied: r.applied, closedFirst: r.closedFirst, running: r.world.running, front: r.world.front, presses: r.presses,
  world: { grants: r.world.grants, reminded: r.world.reminded, page: r.world.page },
  calls: r.calls.map((c) => ({ verb: c.verb, at: c.at, timeout: c.timeout, script: c.script, said: c.said, rest: c.rest, path: c.path, req: c.req, method: c.method, gesture: c.gesture })),
  ...(r.next === undefined ? {} : { next: r.next.map(plain) }),
})

process.on('message', async (m) => {
  if (m.close) {
    rig.close()
    process.exit(0)
  }
  try {
    const r = await rig.run(m.step, m.spec)
    process.send({ record: plain(r) })
  } catch (e) {
    process.send({ error: e?.stack ?? String(e) })
  }
})
process.send({ ready: true })
