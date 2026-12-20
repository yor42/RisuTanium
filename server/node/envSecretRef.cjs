'use strict';
// Server-side `${NAME}` substitution for the proxy routes. The page sends a
// reference and never holds the value; the server puts the environment value
// into the outgoing request. The grammar is the page tripwire's
// (assertNoSecretRef in src/ts/secretRef.ts): what is substituted here is never
// more than what the tripwire refuses a plugin to send.
//
// A reference is a whole header value, or a whole query value, after an
// optional auth-scheme prefix. The request is atomic: one unresolvable
// reference refuses all of it, and no error here carries a value.

const http = require('node:http');

const NAME_PATTERN = /^\$\{([A-Z_][A-Z0-9_]*)\}$/;
const SCHEME_PREFIX_PATTERN = /^(?:Bearer|DeepL-Auth-Key|Key|Token)\s+/i;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

// Set on the 400 that refuses a request over an unresolvable reference.
const SECRET_REF_ERROR_HEADER = 'risu-secret-ref-error';

class SecretRefUnavailableError extends Error {
    constructor(name) {
        super('Secret reference unavailable');
        this.name = 'SecretRefUnavailableError';
        this.code = 'SECRET_REF_UNAVAILABLE';
        this.refName = name;
    }
}

// The body of the 400 answer; carries the reference name, never a value.
function secretRefErrorBody(error) {
    return { error: 'Secret reference unavailable', code: 'SECRET_REF_UNAVAILABLE', name: error.refName };
}

// `{ prefix, name }` when the whole trimmed value is one reference after an
// optional scheme prefix, else null. `prefix` is the scheme text with its
// whitespace, or ''.
function parseReference(value) {
    const trimmed = value.trim();
    const scheme = SCHEME_PREFIX_PATTERN.exec(trimmed);
    const prefix = scheme === null ? '' : scheme[0];
    const match = NAME_PATTERN.exec(trimmed.slice(prefix.length));
    return match === null ? null : { prefix, name: match[1] };
}

function readValue(name, env, isResolvableName) {
    if (!isResolvableName(name) || !Object.hasOwn(env, name)) {
        throw new SecretRefUnavailableError(name);
    }
    const value = String(env[name]).trim();
    if (value === '' || CONTROL_CHARACTERS.test(value)) {
        throw new SecretRefUnavailableError(name);
    }
    return value;
}

function substituteHeaders(headers, env, isResolvableName) {
    const out = {};
    const names = [];
    for (const [headerName, headerValue] of Object.entries(headers)) {
        const reference = typeof headerValue === 'string' ? parseReference(headerValue) : null;
        if (reference === null) {
            out[headerName] = headerValue;
            continue;
        }
        const value = reference.prefix + readValue(reference.name, env, isResolvableName);
        try {
            http.validateHeaderValue(headerName, value);
        } catch {
            throw new SecretRefUnavailableError(reference.name);
        }
        out[headerName] = value;
        names.push(headerName);
    }
    return { headers: out, names };
}

// The query is the text after the first `?` up to `#`, split on `&`; each
// piece's value is decoded the way URLSearchParams decodes it, and a piece
// whose value is a reference gets the encoded value. Every other byte stays.
function substituteQuery(url, env, isResolvableName) {
    const start = url.indexOf('?');
    if (start === -1) {
        return url;
    }
    const hash = url.indexOf('#', start);
    const end = hash === -1 ? url.length : hash;
    let changed = false;
    const pieces = url.slice(start + 1, end).split('&').map((piece) => {
        const equals = piece.indexOf('=');
        if (equals === -1) {
            return piece;
        }
        const decoded = new URLSearchParams(`v=${piece.slice(equals + 1)}`).get('v');
        const reference = decoded === null ? null : parseReference(decoded);
        if (reference === null) {
            return piece;
        }
        changed = true;
        return piece.slice(0, equals + 1) + encodeURIComponent(reference.prefix + readValue(reference.name, env, isResolvableName));
    });
    return changed ? url.slice(0, start + 1) + pieces.join('&') + url.slice(end) : url;
}

// `url` is an already-parsed URL's href; `headers` the sanitized outbound map.
// Returns the new url, the new header map and the names of the headers that now
// carry a value. Throws SecretRefUnavailableError before the caller has done any
// I/O. `isResolvableName` is the server's name policy.
function substituteReferences({ url, headers }, { env = process.env, isResolvableName }) {
    const substituted = substituteHeaders(headers, env, isResolvableName);
    return {
        url: substituteQuery(url, env, isResolvableName),
        headers: substituted.headers,
        substitutedHeaderNames: substituted.names
    };
}

module.exports = {
    SECRET_REF_ERROR_HEADER,
    SecretRefUnavailableError,
    secretRefErrorBody,
    parseReference,
    substituteReferences
};
