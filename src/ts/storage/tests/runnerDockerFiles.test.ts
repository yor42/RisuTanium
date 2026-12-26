// @vitest-environment node
/**
 * The files that ship the Docker runner: the Dockerfile's `runner` stage (TD-5), the compose file (TD-6), the pinned
 * seccomp profile (TD-7) and the lists that carry them into the build and the CI check. They are read as text, so
 * these rows guard the shape of the shipped files; the sandbox itself is proven by the CI rows that run the image.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('../../../../', import.meta.url))

function read(name: string): string {
    return readFileSync(root + name, 'utf8').replace(/\r\n/g, '\n')
}

const PINNED_COMMIT = '9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae'
const PINNED_SHA256 = '3320527d4568265ac97a077609b1bfd4cfd0d789eeb9239b7e094b1526675406'

interface Stage {
    name: string
    image: string
    flags: string[]
    lines: string[]
}

function stages(dockerfile: string): Stage[] {
    const out: Stage[] = []
    for (const line of dockerfile.split('\n')) {
        const from = /^FROM\s+((?:--\S+\s+)*)(\S+)\s+AS\s+(\S+)/i.exec(line)
        if (from) {
            const flags = from[1].split(/\s+/).filter((flag) => flag !== '')
            out.push({ name: from[3], image: from[2], flags, lines: [] })
        } else if (out.length > 0) {
            out[out.length - 1].lines.push(line)
        }
    }
    return out
}

function instructions(stage: Stage, keyword: string): string[] {
    return stage.lines.filter((line) => line.toUpperCase().startsWith(`${keyword} `))
}

interface Compose {
    name: string
    services: Record<string, {
        container_name: string
        build: { context: string, target: string, pull: boolean, args: Record<string, string> }
        image: string
        restart: string
        ports: string[]
        environment: Record<string, string>
        volumes: string[]
        security_opt: string[]
        read_only: boolean
        tmpfs: string[]
        shm_size: string
        pids_limit: number
        cap_add?: string[]
        cap_drop?: string[]
        privileged?: boolean
        hostname?: string
    }>
    volumes: Record<string, object | null>
}

interface SeccompRule {
    names: string[]
    action: string
    comment?: string
    includes?: object
}

interface SeccompProfile {
    defaultAction: string
    syscalls: SeccompRule[]
}

const FORBIDDEN = [/--no-sandbox/, /SYS_ADMIN/, /--privileged/, /^\s*privileged\s*:/m]

describe('TD-5: the Dockerfile', () => {
    const dockerfile = read('Dockerfile')
    const all = stages(dockerfile)

    test('the last stage is the server image, so the default build is unchanged', () => {
        const last = all[all.length - 1]
        expect(last.name).toBe('server')
        expect(instructions(last, 'CMD')).toEqual(['CMD ["node", "server/node/server.cjs"]'])
        expect(instructions(last, 'ENTRYPOINT')).toEqual([])
    })

    test('a runner stage runs the entry under tini as root, with the browser user\'s ids set', () => {
        const runner = all.find((stage) => stage.name === 'runner')
        expect(runner).toBeDefined()
        expect(instructions(runner!, 'ENTRYPOINT')).toEqual(['ENTRYPOINT ["/usr/bin/tini","--"]'])
        expect(instructions(runner!, 'CMD')).toEqual(['CMD ["node","server/node/runnerContainer.cjs"]'])
        expect(instructions(runner!, 'USER')).toEqual([])
        expect(instructions(runner!, 'COPY')).toEqual([])
        const text = runner!.lines.join('\n')
        expect(text).toContain('RISU_RUNNER_CHROMIUM_UID=10001')
        expect(text).toContain('RISU_RUNNER_CHROMIUM_GID=10001')
        expect(text).toContain('chromium')
        expect(text).toContain('tini')
    })

    test('the runner stage builds on the runtime stage and comes before the server stage', () => {
        expect(/^FROM\s+runtime\s+AS\s+runner/im.test(dockerfile)).toBe(true)
        expect(all.findIndex((stage) => stage.name === 'runner')).toBeLessThan(all.findIndex((stage) => stage.name === 'server'))
    })

    test('no shipped file turns the sandbox off or widens the container', () => {
        for (const name of ['Dockerfile', 'docker-compose.runner.yml', '.github/workflows/docker-check.yml']) {
            const text = read(name)
            for (const pattern of FORBIDDEN) {
                expect(text, `${name} ${pattern}`).not.toMatch(pattern)
            }
        }
    })
})

describe('the Dockerfile builds the frontend once, on the build platform', () => {
    const all = stages(read('Dockerfile'))
    const stage = (name: string): Stage => {
        const found = all.filter((candidate) => candidate.name === name)
        expect(found, name).toHaveLength(1)
        return found[0]
    }
    const code = (of: Stage) => of.lines.filter((line) => line.trim() !== '' && !line.startsWith('#'))

    test('one stage runs pnpm build, on the build platform and straight from an image', () => {
        const building = all.filter((candidate) => instructions(candidate, 'RUN').some((line) => /\bpnpm build$/.test(line)))
        expect(building).toHaveLength(1)
        expect(building[0].flags).toEqual(['--platform=$BUILDPLATFORM'])
        expect(all.map((candidate) => candidate.name)).not.toContain(building[0].image)
    })

    // Compatibility guard: it holds for the image with and without a separate build platform.
    test('only the builder is pinned to a platform, and the runtime stage takes node_modules from deps', () => {
        for (const other of all.filter((candidate) => candidate.name !== 'builder')) {
            expect(other.flags.filter((flag) => flag.startsWith('--platform')), other.name).toEqual([])
        }
        expect(instructions(stage('runtime'), 'COPY')).toEqual([
            'COPY package.json .',
            'COPY --from=deps /app/node_modules /app/node_modules',
            'COPY --from=builder /app/server ./server',
            'COPY --from=builder /app/dist ./dist',
        ])
    })

    test('the builder repeats base, then installs, copies the sources and builds', () => {
        const base = stage('base')
        const builder = stage('builder')
        expect(builder.image).toBe(base.image)
        expect(code(builder)).toEqual([
            ...code(base),
            'RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile',
            'COPY . .',
            'ARG VITE_RISU_LEGAL_CONFIGURED=TRUE',
            'RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm build',
        ])
    })
})

describe('TD-6: docker-compose.runner.yml', () => {
    const load = () => {
        const compose = parse(read('docker-compose.runner.yml')) as Compose
        return { compose, service: compose.services.risutanium, plain: parse(read('docker-compose.yml')) as Compose }
    }

    test('it builds the runner target under the same project and service names', () => {
        const { compose, service, plain } = load()
        expect(compose.name).toBe('risutanium')
        expect(service.container_name).toBe('risutanium')
        expect(service.build.target).toBe('runner')
        expect(service.build.pull).toBe(true)
        expect(service.build.args).toEqual(plain.services.risutanium.build.args)
        expect(service.ports).toEqual(['6001:6001'])
        expect(service.restart).toBe('always')
    })

    test('it carries the seccomp profile and no-new-privileges, and adds no capability', () => {
        const { service } = load()
        expect(service.security_opt).toEqual(['seccomp=./runner-seccomp.json', 'no-new-privileges:true'])
        expect(service.cap_add).toBeUndefined()
        expect(service.cap_drop).toBeUndefined()
        expect(service.privileged).toBeUndefined()
        expect(service.hostname).toBeUndefined()
    })

    test('the root is read-only, with a bounded tmpfs for /tmp', () => {
        const { service } = load()
        expect(service.read_only).toBe(true)
        expect(service.tmpfs).toEqual(['/tmp:rw,nosuid,nodev,size=256m'])
        expect(service.shm_size).toBe('256m')
        expect(service.pids_limit).toBe(1024)
    })

    test('the save volume is the plain file\'s, and the profile has its own named volume', () => {
        const { compose, service, plain } = load()
        expect(service.volumes).toEqual([...plain.services.risutanium.volumes, 'risutanium-runner-profile:/app/runner-profile', 'risutanium-npm-cache:/root/.npm'])
        expect(Object.keys(compose.volumes).sort()).toEqual(['risutanium-npm-cache', 'risutanium-runner-profile', 'risutanium-save'])
        expect(compose.volumes['risutanium-runner-profile'] ?? null).toBeNull()
        expect(compose.volumes['risutanium-npm-cache'] ?? null).toBeNull()
    })

    test('the settings passed in are the time zone and the MCP programs switch, empty unless set', () => {
        const { service, plain } = load()
        expect(service.environment).toEqual({ RISU_RUNNER_TZ: '${RISU_RUNNER_TZ-}', RISU_MCP_PROGRAMS: '${RISU_MCP_PROGRAMS-}' })
        expect(plain.services.risutanium.environment).toEqual({ RISU_MCP_PROGRAMS: '${RISU_MCP_PROGRAMS-}' })
    })
})

describe('TD-7: runner-seccomp.json', () => {
    const load = () => {
        const text = read('runner-seccomp.json')
        const profile = JSON.parse(text) as SeccompProfile
        const rules = profile.syscalls
        return { text, profile, rules, last: rules[rules.length - 1] }
    }

    test('without its last rule it is the pinned upstream file', () => {
        const { profile, rules } = load()
        const base = { ...profile, syscalls: rules.slice(0, -1) }
        expect(createHash('sha256').update(JSON.stringify(base, null, '\t')).digest('hex')).toBe(PINNED_SHA256)
    })

    test('the last rule allows exactly clone, unshare and chroot, and names its source', () => {
        const { profile, last } = load()
        expect(Object.keys(last).sort()).toEqual(['action', 'comment', 'names'])
        expect(last.names).toEqual(['clone', 'unshare', 'chroot'])
        expect(last.action).toBe('SCMP_ACT_ALLOW')
        expect(last.comment).toContain(PINNED_COMMIT)
        expect(last.comment).toContain(PINNED_SHA256)
        expect(last.comment).toContain('MC-15640')
        expect(profile.defaultAction).toBe('SCMP_ACT_ERRNO')
    })

    test('the file is written as one-space JSON with a final newline', () => {
        const { text, profile } = load()
        expect(text).toBe(JSON.stringify(profile, null, 1) + '\n')
    })

    test('no rule other than the last allows setns or mount without a capability condition', () => {
        const { rules } = load()
        for (const rule of rules.slice(0, -1)) {
            if (rule.names.includes('setns') || rule.names.includes('mount')) {
                expect(rule.includes, rule.names.join(',')).toBeDefined()
            }
        }
    })
})

describe('the build and CI lists carry the new files', () => {
    test('.dockerignore keeps both new root files out of the build context', () => {
        const lines = read('.dockerignore').split('\n')
        expect(lines).toContain('docker-compose.runner.yml')
        expect(lines).toContain('runner-seccomp.json')
    })

    test('docker-check runs on both files and has a runner job on the runner target', () => {
        const workflow = parse(read('.github/workflows/docker-check.yml')) as {
            on: { pull_request: { paths: string[] } }
            jobs: Record<string, { steps: { with?: Record<string, string | boolean> }[] }>
        }
        expect(workflow.on.pull_request.paths).toContain('docker-compose.runner.yml')
        expect(workflow.on.pull_request.paths).toContain('runner-seccomp.json')
        const targets = workflow.jobs.runner.steps.map((step) => step.with?.target)
        expect(targets).toContain('runner')
    })
})
