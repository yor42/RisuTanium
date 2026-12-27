// What the server runs for an MCP program (see mcpPrograms.cjs): the digest a
// remembered yes is bound to, which names may start (the five built-in ones and
// the user's own list), the file and arguments of each and the environment a
// program gets. Every input is passed in, so both platforms are decided by the
// arguments alone.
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

const MAX_OWN_LENGTH = 256;
// Control, bidi and zero-width characters, line separators and lone surrogates,
// then `"<>|?*`.
const BAD_CHARACTER = /[\p{Cc}\p{Cs}\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF"<>|?*]/u;

// A path on Windows: `X:\...` or `\\server\share\...`, ending in `.exe`, with no
// `..` part.
function windowsPathRefusal(text) {
    const drive = /^[A-Za-z]:\\/.test(text);
    const share = /^\\\\(?!\.\\)[^\\/]+\\[^\\/]+\\/.test(text);
    const parts = text.split(/[\\/]/);
    if ((!drive && !share) || parts.includes('..')) {
        return 'path';
    }
    const last = parts[parts.length - 1];
    if (/\.exe$/i.test(last)) {
        return null;
    }
    return last.includes('.') ? 'script' : 'path';
}

// Whether `text`, trimmed, is one program the user may add: a bare name, or a
// full path. It never holds arguments. The rules of the page's `checkOwnProgram`.
function checkOwnProgram(text, windows) {
    const program = text.trim();
    const refuse = (reason) => ({ ok: false, reason });
    if (program === '') {
        return refuse('empty');
    }
    if ([...program].length > MAX_OWN_LENGTH) {
        return refuse('too-long');
    }
    if (BAD_CHARACTER.test(program) || program.startsWith('-') || program.startsWith('$')) {
        return refuse('character');
    }
    if (program === '.' || program === '..') {
        return refuse('path');
    }
    if (program.endsWith('.') || program.endsWith(' ')) {
        return refuse('character');
    }
    if (/[\\/:]/.test(program)) {
        if (windows) {
            const reason = windowsPathRefusal(program);
            return reason === null ? { ok: true, program } : refuse(reason);
        }
        const valid = program.startsWith('/') && !program.endsWith('/') && !program.split('/').includes('..');
        return valid ? { ok: true, program } : refuse('path');
    }
    if (/\s/.test(program)) {
        return refuse('arguments');
    }
    // A `.cmd` or `.bat` file would run through the command interpreter.
    if (windows && program.includes('.') && !/\.exe$/i.test(program)) {
        return refuse('script');
    }
    return PROGRAMS.includes(program) ? refuse('builtin') : { ok: true, program };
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

// A Windows app alias (as of Microsoft Store Python) can be started although
// `stat` cannot open it; `lstat` still sees it.
function isFileOrAlias(fs, file) {
    try {
        return fs.statSync(file).isFile();
    } catch {
        try {
            const link = fs.lstatSync(file);
            return link.isFile() || link.isSymbolicLink();
        } catch {
            return false;
        }
    }
}

// A program of the user's list: a full path is that file only, a bare name is
// searched in the server's own PATH.
function resolveOwn(command, args, { platform, env, fs }) {
    const windows = platform === 'win32';
    const runs = windows ? isFileOrAlias : isExecutable;
    if (/[\\/:]/.test(command)) {
        return runs(fs, command) ? { file: command, args } : 'not-installed';
    }
    const name = windows && !/\.exe$/i.test(command) ? `${command}.exe` : command;
    for (const folder of pathFolders(env, platform)) {
        const file = pathOf(platform).join(folder, name);
        if (runs(fs, file)) {
            return { file, args };
        }
    }
    return 'not-installed';
}

// `{ file, args }`, `'not-allowed'` or `'not-installed'`. The name is compared
// exactly, and only the server's own PATH is searched. A name that is not built
// in starts only when `ownPrograms` holds it and it still follows the rules.
function resolveLaunch(command, args, { platform, execPath, env, fs, ownPrograms = [] }) {
    if (!PROGRAMS.includes(command)) {
        const checked = ownPrograms.includes(command) ? checkOwnProgram(command, platform === 'win32') : null;
        if (checked === null || !checked.ok || checked.program !== command) {
            return 'not-allowed';
        }
        return resolveOwn(command, args, { platform, env, fs });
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

module.exports = { PROGRAMS, programHash, checkOwnProgram, resolveLaunch, childEnv };
