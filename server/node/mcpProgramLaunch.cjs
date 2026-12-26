// What the server runs for an MCP program (see mcpPrograms.cjs): the digest a
// remembered yes is bound to, the file and arguments of each allowed program
// name and the environment a program gets. Every input is passed in, so both
// platforms are decided by the arguments alone.
'use strict';

const nodeCrypto = require('crypto');
const path = require('path');

const PROGRAMS = ['node', 'npm', 'npx', 'uvx', 'docker'];
// Run as scripts under the server's own Node on Windows, which cannot start a
// `.cmd` without a shell.
const NPM_PROGRAMS = ['npm', 'npx'];
// `fs.constants.X_OK`; an injected `fs` need not carry the constants.
const EXECUTE = 1;

const ALL_NAMES = ['PATH', 'LANG', 'LANGUAGE', 'TZ', 'TERM', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS',
    'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'DOCKER_CERT_PATH', 'DOCKER_TLS_VERIFY',
    'npm_config_cache', 'NPM_CONFIG_CACHE', 'UV_CACHE_DIR'];
const POSIX_NAMES = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME',
    'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR'];
const WINDOWS_NAMES = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE',
    'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles',
    'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'COMPUTERNAME',
    'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'];

function pathOf(platform) {
    return platform === 'win32' ? path.win32 : path.posix;
}

// The same text and digest as the page's `stdioSpecHash`; `pairs` are the
// environment entries as `[name, value]`, in any order.
function programHash(command, args, pairs) {
    const entries = [...pairs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const text = JSON.stringify(['risu-mcp-stdio/1', command, args, entries]);
    return nodeCrypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function keyOfName(env, name, platform) {
    if (platform !== 'win32') {
        return Object.prototype.hasOwnProperty.call(env, name) ? name : undefined;
    }
    const wanted = name.toUpperCase();
    return Object.keys(env).find((key) => key.toUpperCase() === wanted);
}

// The absolute folders of the server's own PATH. A relative or empty entry would
// search the working folder, so it is left out.
function pathFolders(env, platform) {
    const p = pathOf(platform);
    const key = keyOfName(env, 'PATH', platform);
    const value = key === undefined ? '' : String(env[key] ?? '');
    const folders = [];
    for (let folder of value.split(p.delimiter)) {
        if (platform === 'win32') {
            folder = folder.replace(/^"(.*)"$/, '$1');
            // A path that starts with one backslash is relative to the current drive.
            if (!/^(?:[a-zA-Z]:[\\/]|[\\/]{2})/.test(folder)) {
                continue;
            }
        } else if (!p.isAbsolute(folder)) {
            continue;
        }
        folders.push(folder);
    }
    return folders;
}

function isFile(fs, file) {
    try {
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
}

function isExecutable(fs, file) {
    if (!isFile(fs, file)) {
        return false;
    }
    try {
        fs.accessSync(file, EXECUTE);
        return true;
    } catch {
        return false;
    }
}

// `{ file, args }`, `'not-allowed'` or `'not-installed'`. The name is compared
// exactly, and only the server's own PATH is searched.
function resolveLaunch(command, args, { platform, execPath, env, fs }) {
    if (!PROGRAMS.includes(command)) {
        return 'not-allowed';
    }
    if (command === 'node') {
        return { file: execPath, args };
    }
    const p = pathOf(platform);
    const nodeFolder = p.dirname(execPath);
    const isNpm = NPM_PROGRAMS.includes(command);
    if (platform === 'win32') {
        if (isNpm) {
            for (const folder of [nodeFolder, ...pathFolders(env, platform)]) {
                const script = p.join(folder, 'node_modules', 'npm', 'bin', `${command}-cli.js`);
                if (isFile(fs, script)) {
                    return { file: execPath, args: [script, ...args] };
                }
            }
            return 'not-installed';
        }
        for (const folder of pathFolders(env, platform)) {
            const file = p.join(folder, `${command}.exe`);
            if (isFile(fs, file)) {
                return { file, args };
            }
        }
        return 'not-installed';
    }
    const folders = isNpm ? [nodeFolder, ...pathFolders(env, platform)] : pathFolders(env, platform);
    for (const folder of folders) {
        const file = p.join(folder, command);
        if (isExecutable(fs, file)) {
            return { file, args };
        }
    }
    return 'not-installed';
}

function isBaseName(name, platform) {
    if (platform === 'win32') {
        const upper = name.toUpperCase();
        return upper.startsWith('LC_')
            || [...ALL_NAMES, ...WINDOWS_NAMES].some((listed) => listed.toUpperCase() === upper);
    }
    return name.startsWith('LC_') || ALL_NAMES.includes(name) || POSIX_NAMES.includes(name);
}

function withNodeFolder(env, execPath, platform) {
    const p = pathOf(platform);
    const folder = p.dirname(execPath);
    const key = keyOfName(env, 'PATH', platform) ?? 'PATH';
    const value = env[key] ?? '';
    const same = (entry) => (platform === 'win32'
        ? entry.replace(/[\\/]+$/, '').toLowerCase() === folder.replace(/[\\/]+$/, '').toLowerCase()
        : entry === folder);
    if (!value.split(p.delimiter).some(same)) {
        env[key] = value === '' ? folder : `${value}${p.delimiter}${folder}`;
    }
}

// The listed names of the server's environment, then the entry's own variables
// on top. Nothing else of the server's environment reaches a program.
function childEnv(serverEnv, pairs, { platform, execPath }) {
    const env = Object.create(null);
    for (const [name, value] of Object.entries(serverEnv)) {
        if (value !== undefined && isBaseName(name, platform)) {
            env[name] = value;
        }
    }
    for (const [name, value] of pairs) {
        // Windows sees one variable per case-insensitive name.
        if (platform === 'win32') {
            const upper = name.toUpperCase();
            for (const key of Object.keys(env)) {
                if (key.toUpperCase() === upper) {
                    delete env[key];
                }
            }
        }
        env[name] = value;
    }
    withNodeFolder(env, execPath, platform);
    return env;
}

module.exports = { PROGRAMS, programHash, resolveLaunch, childEnv };
