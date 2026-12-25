// @vitest-environment node
/**
 * The server image workflows: publishing (docker-publish.yml) and the arm64 check that never publishes
 * (docker-arm64-check.yml, .github/scripts/docker-arm64-start.sh).
 *
 * The workflows are read as YAML. The notice step and the start script run under bash with fake `gh`, `docker` and
 * `curl`, so nothing is published and no daemon, network or token is involved. Login, push and a real step timeout
 * are only observed on GitHub.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, test } from 'vitest'
import { parse } from 'yaml'

interface Step {
  name?: string
  uses?: string
  run?: string
  if?: string
  env?: Record<string, string>
  with?: Record<string, string | boolean>
  'timeout-minutes'?: number
  'continue-on-error'?: boolean
}
interface Job {
  needs?: string | string[]
  if?: string
  uses?: string
  permissions?: Record<string, string>
  steps: Step[]
  'timeout-minutes'?: number
  'continue-on-error'?: boolean
}
interface Workflow {
  on: Record<string, { tags?: string[], paths?: string[] } | null>
  permissions: Record<string, string>
  jobs: Record<string, Job>
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLISH = 'docker-publish.yml'
const CHECK = 'docker-arm64-check.yml'
const PUBLISH_JOB = 'build-and-push-image'
const BOTH_PLATFORMS = 'linux/amd64,linux/arm64'
const START_SCRIPT = '.github/scripts/docker-arm64-start.sh'
const IMAGE = 'risutanium:arm64-check'

const load = (name: string): Workflow =>
  parse(readFileSync(path.join(root, '.github', 'workflows', name), 'utf8').replace(/\r\n/g, '\n')) as Workflow
const buildSteps = (job: Job): Step[] => job.steps.filter(step => step.uses?.startsWith('docker/build-push-action@'))

describe('docker-publish.yml publishes pushed version tags only', () => {
  const workflow = load(PUBLISH)
  const job = workflow.jobs[PUBLISH_JOB]

  test('the only trigger is a version tag push', () => {
    expect(workflow.on).toEqual({ push: { tags: ['v*'] } })
  })

  test('the image tags are the git tag and latest', () => {
    const meta = job.steps.filter(step => step.uses?.startsWith('docker/metadata-action@'))
    expect(meta).toHaveLength(1)
    const tags = String(meta[0].with?.tags).split('\n').map(line => line.trim()).filter(line => line !== '')
    expect(tags).toEqual([
      'type=ref,event=tag',
      "type=raw,value=latest,enable=${{ startsWith(github.ref, 'refs/tags/v') && !contains(github.ref_name, '-') }}",
    ])
  })

  test('it pushes both platforms, with packages: write in the publish job alone', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(job.permissions).toEqual({ contents: 'read', packages: 'write' })
    const build = buildSteps(job)
    expect(build).toHaveLength(1)
    expect(build[0].with?.platforms).toBe(BOTH_PLATFORMS)
    expect(build[0].with?.push).toBe(true)
  })
})

describe('a stalled image build fails at its step', () => {
  test.each([PUBLISH, CHECK])('%s limits every build step below its job limit', name => {
    let builds = 0
    for (const [id, job] of Object.entries(load(name).jobs)) {
      for (const step of buildSteps(job)) {
        builds++
        expect(step['timeout-minutes'], `${id}: ${step.name}`).toBeGreaterThan(0)
      }
      if (buildSteps(job).length === 0) continue
      const sum = job.steps.reduce((total, step) => total + (step['timeout-minutes'] ?? 0), 0)
      expect(sum, id).toBeLessThan(job['timeout-minutes']!)
    }
    expect(builds).toBeGreaterThan(0)
  })
})

describe('an unsuccessful publish is reported', () => {
  const workflow = load(PUBLISH)

  test('the notice job runs for every result but success, and may only write issues', () => {
    const notify = workflow.jobs.notify
    expect(notify).toBeDefined()
    expect([notify.needs].flat()).toEqual([PUBLISH_JOB])
    const condition = String(notify.if)
    expect(condition).toContain('always()')
    const holds = (result: string) => Boolean(new Function(
      `return (${condition.replace(/always\(\)/g, 'true').replace(/needs\.build-and-push-image\.result/g, JSON.stringify(result))})`,
    )())
    expect(['failure', 'cancelled', 'skipped', 'success'].map(holds)).toEqual([true, true, true, false])
    expect(notify.permissions).toEqual({ issues: 'write' })
    expect(notify.uses).toBeUndefined()
    expect(notify.steps).toHaveLength(1)
    const step = notify.steps[0]
    expect(step.uses).toBeUndefined()
    expect(step.if).toBeUndefined()
    expect(step.run).not.toContain('${{')
    expect(step.env).toEqual({
      GH_TOKEN: '${{ github.token }}',
      GH_REPO: '${{ github.repository }}',
      TITLE: 'Server image for ${{ github.ref_name }} was not published',
      RUN_URL: '${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}/attempts/${{ github.run_attempt }}',
    })
  })

  test('nothing in the publish job hides a failure', () => {
    const job = workflow.jobs[PUBLISH_JOB]
    expect(job['continue-on-error']).toBeUndefined()
    for (const step of job.steps) expect(step['continue-on-error'], step.name).toBeUndefined()
  })
})

// ---------------------------------------------------------------- shell harness
const isWin = process.platform === 'win32'
const fwd = (p: string) => p.replace(/\\/g, '/')
const gitRoot = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git')
const bashFile = isWin ? path.join(gitRoot, 'bin', 'bash.exe') : 'bash'
const basePath = isWin ? [path.join(gitRoot, 'usr', 'bin'), path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')].join(';') : '/usr/bin:/bin'
const cleanup: string[] = []
afterAll(() => {
  for (const dir of cleanup) rmSync(dir, { recursive: true, force: true })
})

/** A folder of its own holding the fake tools, the work directory and one log of argv entries per tool. */
function makeCase(fakes: Record<string, string>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'risu-docker-wf-'))
  cleanup.push(dir)
  const work = path.join(dir, 'work')
  const bin = path.join(dir, 'bin')
  mkdirSync(work)
  mkdirSync(bin)
  for (const [tool, body] of Object.entries(fakes)) {
    const file = path.join(bin, tool)
    const record = `#!/usr/bin/env bash\nprintf '%s\\0' @@call "$@" >> "$FAKE_LOGS/${tool}"\n`
    writeFileSync(file, record + body + '\n')
    chmodSync(file, 0o755)
  }
  const calls = (tool: string): string[][] => {
    const file = path.join(dir, tool)
    if (!existsSync(file)) return []
    const out: string[][] = []
    for (const entry of readFileSync(file, 'utf8').split('\0').slice(0, -1)) {
      if (entry === '@@call') out.push([])
      else out[out.length - 1].push(entry)
    }
    return out
  }
  const run = (script: string, env: Record<string, string>) => {
    // Git's bash wrapper puts its own tool folders ahead of the given PATH, so the fakes are put first from inside.
    const prefix = 'bin_dir="$FAKE_BIN"\nif command -v cygpath >/dev/null; then bin_dir="$(cygpath -u "$FAKE_BIN")"; fi\nexport PATH="$bin_dir:$PATH"\n'
    const file = path.join(dir, 'step.sh')
    writeFileSync(file, prefix + script)
    const result = spawnSync(bashFile, ['--noprofile', '--norc', '-eo', 'pipefail', fwd(file)], {
      cwd: work,
      encoding: 'utf8',
      timeout: 30000,
      env: {
        PATH: basePath,
        FAKE_BIN: fwd(bin),
        FAKE_LOGS: fwd(dir),
        ...(isWin ? { SYSTEMROOT: process.env.SystemRoot ?? 'C:\\Windows' } : {}),
        ...env,
      },
    })
    return { status: result.status, all: `${result.stdout}\n${result.stderr}` }
  }
  return { work, calls, run }
}

describe('the notice step opens one issue', () => {
  const RUN_URL = 'https://github.example/owner/repo/actions/runs/7/attempts/2'

  test.each([
    'Server image for v9.9.9 was not published',
    'Server image for v9$(touch pwned) was not published',
  ])('with the title %s taken literally', title => {
    const c = makeCase({ gh: 'exit 0' })
    const script = String(load(PUBLISH).jobs.notify?.steps[0].run).replace(/\r\n/g, '\n')
    const ran = c.run(script, { GH_TOKEN: 'fake', GH_REPO: 'owner/repo', TITLE: title, RUN_URL, GITHUB_REPOSITORY_OWNER: 'owner' })
    expect(ran.status, ran.all).toBe(0)
    const body = [
      `The publish run did not succeed: ${RUN_URL}`,
      'Check the registry, then use "Re-run failed jobs" on that run.',
      '@owner',
    ].join('\n')
    expect(c.calls('gh')).toEqual([['issue', 'create', '--title', title, '--body', body]])
    expect(existsSync(path.join(c.work, 'pwned'))).toBe(false)
  })
})

describe('docker-arm64-start.sh', () => {
  const docker = [
    'case "$1" in',
    '  run) echo cid123 ;;',
    '  exec) echo "$FAKE_ARCH" ;;',
    '  logs) echo fake-log-line ;;',
    'esac',
  ].join('\n')
  const curl = 'if [ "$FAKE_BODY" = none ]; then exit 7; fi\nprintf \'%s\' "$FAKE_BODY"'

  function start(body: string, arch: string) {
    const c = makeCase({ docker, curl })
    const ran = c.run(`exec bash "$SCRIPT" ${IMAGE}\n`, {
      SCRIPT: fwd(path.join(root, START_SCRIPT)), START_WAIT_SECONDS: '2', FAKE_BODY: body, FAKE_ARCH: arch,
    })
    const calls = c.calls('docker')
    expect(calls[0], ran.all).toEqual(['run', '-d', '--pull', 'never', '--platform', 'linux/arm64', '-p', '127.0.0.1:6001:6001', IMAGE])
    expect(calls.slice(-2), ran.all).toEqual([['logs', '--tail', '100', 'cid123'], ['rm', '-f', 'cid123']])
    expect(ran.all).toContain('fake-log-line')
    expect(c.calls('curl')[0]).toEqual(['-fsS', '--max-time', '5', 'http://127.0.0.1:6001/'])
    return { ...ran, calls }
  }

  test('passes for an arm64 node server that answers', () => {
    const ran = start('<script>__NODE__</script>', 'arm64')
    expect(ran.status, ran.all).toBe(0)
    expect(ran.calls).toContainEqual(['exec', 'cid123', 'node', '-p', 'process.arch'])
  })

  test.each([
    ['never answers', 'none', 'arm64'],
    ['serves a page without the node marker', '<html></html>', 'arm64'],
    ['runs node as x64', '<script>__NODE__</script>', 'x64'],
  ])('fails when the server %s', (_case, body, arch) => {
    const ran = start(body, arch)
    expect(ran.status, ran.all).toBe(1)
  })
})

describe('docker-arm64-check.yml never publishes', () => {
  const workflow = load(CHECK)
  const jobs = Object.values(workflow.jobs)

  test('it runs by hand and for pull requests that change the image inputs', () => {
    expect(Object.keys(workflow.on).sort()).toEqual(['pull_request', 'workflow_dispatch'])
    expect(workflow.on.pull_request).toEqual({
      paths: [
        'Dockerfile',
        '.dockerignore',
        'package.json',
        'pnpm-lock.yaml',
        'pnpm-workspace.yaml',
        'patches/**',
        '.github/workflows/docker-publish.yml',
        '.github/workflows/docker-arm64-check.yml',
        START_SCRIPT,
      ],
    })
  })

  test('it can only read, never logs in or pushes, and skips or ignores nothing', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' })
    for (const job of jobs) {
      expect(job.permissions).toBeUndefined()
      expect(job.if).toBeUndefined()
      expect(job['continue-on-error']).toBeUndefined()
      for (const step of job.steps) {
        expect(step.uses ?? '').not.toContain('docker/login-action')
        expect(step.if, step.name).toBeUndefined()
        expect(step['continue-on-error'], step.name).toBeUndefined()
      }
      for (const step of buildSteps(job)) expect(step.with?.push, step.name).toBe(false)
    }
  })

  test('it builds both platforms, loads arm64 and starts the loaded image', () => {
    expect(jobs).toHaveLength(1)
    const [both, arm64, ...rest] = buildSteps(jobs[0])
    expect(rest).toEqual([])
    expect(both.with?.platforms).toBe(BOTH_PLATFORMS)
    expect(arm64.with?.platforms).toBe('linux/arm64')
    expect(arm64.with?.load).toBe(true)
    expect(arm64.with?.tags).toBe(IMAGE)
    const starts = jobs[0].steps.filter(step => step.run !== undefined)
    expect(starts.map(step => step.run)).toEqual([`bash ${START_SCRIPT} ${IMAGE}`])
    expect(jobs[0].steps.indexOf(starts[0])).toBeGreaterThan(jobs[0].steps.indexOf(arm64))
  })
})
