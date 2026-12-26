// A small MCP server over newline-framed stdio for tests. Synthetic data only.
//
// Environment: `SYN_MARKER` names a file written at start (with the pid),
// `SYN_DELAY_MS` delays the first answer, `SYN_NO_CHILD=1` starts no child of
// its own. Without it, one child that ignores stdin is started.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');

if (process.env.SYN_MARKER) {
    fs.writeFileSync(process.env.SYN_MARKER, String(process.pid));
}
// On Windows the child is detached, so that only a kill of the whole tree ends it with its parent.
const child = process.env.SYN_NO_CHILD === '1'
    ? null
    : spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore',
        detached: process.platform === 'win32',
        windowsHide: true,
    });

let initialized = false;
let calls = 0;
let delayNext = Number(process.env.SYN_DELAY_MS) || 0;
const pings = new Map();
let pingNumber = 0;

function write(message) {
    const send = () => process.stdout.write(`${JSON.stringify(message)}\n`);
    if (delayNext > 0) {
        const delay = delayNext;
        delayNext = 0;
        setTimeout(send, delay);
        return;
    }
    send();
}

child?.unref();

const TOOLS = ['pids', 'args', 'envNames', 'counter', 'serverPing', 'late', 'exit'];

function result(id, value) {
    write({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(value) }] } });
}

async function callTool(id, name, args) {
    if (name === 'pids') {
        result(id, { pid: process.pid, childPid: child?.pid ?? null });
    } else if (name === 'args') {
        result(id, process.argv.slice(2));
    } else if (name === 'envNames') {
        result(id, Object.keys(process.env));
    } else if (name === 'counter') {
        result(id, ++calls);
    } else if (name === 'serverPing') {
        const pingId = `server-${++pingNumber}`;
        const answer = await new Promise((resolve) => {
            pings.set(pingId, resolve);
            write({ jsonrpc: '2.0', id: pingId, method: 'ping' });
        });
        result(id, answer);
    } else if (name === 'late') {
        setTimeout(() => result(id, 'late'), Number(args?.ms) || 0);
    } else if (name === 'exit') {
        process.exit(0);
    } else {
        write({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } });
    }
}

function handle(message) {
    const { id, method, params } = message;
    if (method === undefined) {
        pings.get(id)?.(message);
        pings.delete(id);
        return;
    }
    if (id === undefined) {
        return;
    }
    if (method === 'ping') {
        write({ jsonrpc: '2.0', id, result: {} });
    } else if (method === 'initialize') {
        if (initialized) {
            write({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Already initialized' } });
            return;
        }
        initialized = true;
        write({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'synthetic', version: '1.0.0' } } });
    } else if (method === 'tools/list') {
        write({ jsonrpc: '2.0', id, result: { tools: TOOLS.map((name) => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })) } });
    } else if (method === 'tools/call') {
        callTool(id, params?.name, params?.arguments);
    } else {
        write({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let at;
    while ((at = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        if (line.trim() !== '') {
            handle(JSON.parse(line));
        }
    }
});
process.stdin.on('end', () => process.exit(0));
