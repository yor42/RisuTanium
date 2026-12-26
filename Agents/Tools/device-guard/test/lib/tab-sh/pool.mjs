// Runs cases on several fake devices side by side, one process each: a step runs its device commands synchronously, so one process runs one
// case at a time. A case goes to the process that serves its step, which keeps that process's cache of pure readings useful.
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { availableParallelism } from 'node:os'

const WORKER = fileURLToPath(new URL('./worker.mjs', import.meta.url))

export function createPool(guardDir, size = Number(process.env.TABFOLDER_WORKERS) || Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))) {
  const queue = []
  // Set once a process ends before it is ready: no case can then be trusted to be served, so each one fails.
  let dead = null
  const workers = Array.from({ length: size }, () => {
    const child = fork(WORKER, [guardDir], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced', execArgv: [] })
    const worker = { child, job: null, ready: false, started: false }
    child.on('message', (m) => {
      if (m.ready) worker.ready = worker.started = true
      else {
        const job = worker.job
        worker.job = null
        if (m.error !== undefined) job.fail(new Error(`${job.step} ${JSON.stringify(job.spec)}: ${m.error}`))
        else job.done(m.record)
      }
      feed()
    })
    child.on('exit', (code, signal) => {
      if (!worker.started && dead === null) {
        dead = `a fake device process ended with ${code ?? signal} before it was ready`
        for (const job of queue.splice(0)) job.fail(new Error(dead))
      }
      worker.ready = false
      worker.job?.fail(new Error(`a fake device process ended with ${code}`))
      worker.job = null
    })
    return worker
  })
  function feed() {
    for (const w of workers) {
      if (!w.ready || w.job !== null || queue.length === 0) continue
      w.job = queue.shift()
      w.child.send({ step: w.job.step, spec: w.job.spec })
    }
  }
  return {
    run(step, spec = {}) {
      return new Promise((done, fail) => {
        if (dead !== null) return fail(new Error(dead))
        queue.push({ step, spec, done, fail })
        feed()
      })
    },
    close() {
      return Promise.all(workers.map((w) => new Promise((done) => {
        if (w.child.exitCode !== null || w.child.signalCode !== null) return done()
        w.child.once('exit', done)
        w.child.send({ close: true })
      })))
    },
  }
}
