// The entry of the Docker `runner` image: it runs under tini and starts the server and the schedule runner
// supervisor as two sibling processes. Node built-ins only; it imports nothing from `src`.
//
// Invariants:
// - Before either process starts, the `save` folder is made owner-only (0700) with its owner unchanged. If that
//   fails, only the server runs: the supervisor's browser user must not be able to read the save folder.
// - This entry holds no pairing code, key or secret, and it never starts a browser itself.
// - When the supervisor ends on its own, it is not started again and the server keeps running.
// - TERM, INT and HUP go to every live child; the entry exits 128 plus the signal number after they exit, and a
//   child still alive 8 seconds after the signal gets SIGKILL.
'use strict';

const childProcess = require('child_process');
const os = require('os');
const path = require('path');

const SIGNALS = Object.freeze(['SIGTERM', 'SIGINT', 'SIGHUP']);
const KILL_AFTER_MS = 8000;

const LINE_SAVE_PRIVATE = 'The save folder could not be made private to the server (%s); the schedule runner was not started. See server/node/readme.md, Docker runner.';

const SUPERVISOR_REASONS = Object.freeze({
    1: 'its browser failed repeatedly',
    2: 'a setting was refused',
    3: 'the browser could not confirm its sandbox',
    4: 'the runner was unpaired or replaced',
});

/** Makes `save` owner-only. Returns null on success, or a short reason (an error code or the mode found). */
function makeSavePrivate(save, fsImpl) {
    try {
        if (!fsImpl.existsSync(save)) {
            fsImpl.mkdirSync(save, { mode: 0o700 });
        }
        fsImpl.chmodSync(save, 0o700);
        const st = fsImpl.statSync(save);
        if (!st.isDirectory()) {
            return 'not a folder';
        }
        if ((st.mode & 0o777) !== 0o700) {
            return `mode ${(st.mode & 0o777).toString(8)}`;
        }
        return null;
    } catch (error) {
        return error?.code ?? 'error';
    }
}

function exitCodeOf(code, signal) {
    if (typeof code === 'number') {
        return code;
    }
    return 128 + (os.constants.signals[signal] ?? 0);
}

function supervisorLine(code, signal) {
    if (typeof code === 'number') {
        const reason = SUPERVISOR_REASONS[code];
        return `The schedule runner supervisor stopped with status ${code}${reason ? ` (${reason})` : ''}. The server keeps running. Restart the container to start the runner again.`;
    }
    return `The schedule runner supervisor was stopped by signal ${signal}. The server keeps running. Restart the container to start the runner again.`;
}

/**
 * deps: `spawn`, `proc` (signal source), `exit(code)`, `log(line)`, `timers {setTimeout, clearTimeout}`,
 * `execPath`, `env`, `fsImpl`, `cwd`.
 */
function runEntry(deps) {
    const { spawn, proc, exit, log, timers, execPath, env, fsImpl, cwd } = deps;
    const save = path.join(cwd, 'save');
    const runnerAllowed = makeSavePrivate(save, fsImpl);
    const children = [];
    let stopSignal = null;
    let serverEnd = null;
    let killTimer = null;
    let finished = false;

    const live = () => children.filter((entry) => !entry.exited);

    function finish() {
        if (finished || live().length > 0) {
            return;
        }
        finished = true;
        if (killTimer !== null) {
            timers.clearTimeout(killTimer);
        }
        exit(stopSignal !== null ? 128 + os.constants.signals[stopSignal] : exitCodeOf(serverEnd.code, serverEnd.signal));
    }

    function armKill() {
        if (killTimer !== null) {
            return;
        }
        killTimer = timers.setTimeout(() => {
            for (const entry of live()) {
                entry.child.kill('SIGKILL');
            }
        }, KILL_AFTER_MS);
    }

    function start(name, script) {
        const child = spawn(execPath, [path.join(cwd, 'server', 'node', script)], { cwd, stdio: 'inherit', env });
        const entry = { name, child, exited: false };
        children.push(entry);
        const ended = (code, signal) => {
            if (entry.exited) {
                return;
            }
            entry.exited = true;
            if (stopSignal === null) {
                if (name === 'server') {
                    serverEnd = { code, signal };
                    const supervisor = children.find((other) => other.name === 'supervisor');
                    if (supervisor && !supervisor.exited) {
                        supervisor.child.kill('SIGTERM');
                        armKill();
                    }
                } else if (serverEnd === null) {
                    log(supervisorLine(code, signal));
                }
            }
            finish();
        };
        child.on('exit', ended);
        child.on('error', () => ended(1, null));
        return entry;
    }

    for (const name of SIGNALS) {
        proc.on(name, () => {
            if (stopSignal !== null) {
                return;
            }
            stopSignal = name;
            for (const entry of live()) {
                entry.child.kill(name);
            }
            armKill();
            finish();
        });
    }

    if (runnerAllowed !== null) {
        log(LINE_SAVE_PRIVATE.replace('%s', runnerAllowed));
    }
    start('server', 'server.cjs');
    if (runnerAllowed === null) {
        start('supervisor', 'scheduleRunner.cjs');
    }
}

function main() {
    runEntry({
        spawn: childProcess.spawn,
        proc: process,
        exit: (code) => process.exit(code),
        log: (line) => console.log(`${new Date().toISOString()} ${line}`),
        timers: { setTimeout, clearTimeout },
        execPath: process.execPath,
        env: process.env,
        fsImpl: require('fs'),
        cwd: process.cwd(),
    });
}

if (require.main === module) {
    main();
}

module.exports = { KILL_AFTER_MS, LINE_SAVE_PRIVATE, SUPERVISOR_REASONS, makeSavePrivate, runEntry };
