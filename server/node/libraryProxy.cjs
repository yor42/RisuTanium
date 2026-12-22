// The HTTP MCP route of server.cjs (`/proxy-library`, GET and POST). It carries
// the app's requests to MCP servers: the destination and `${NAME}` rules of
// `/proxy2`, but a redirect is followed only within the first URL's origin, the
// idle limit is the native library one and nothing is buffered. Every answer
// this handler makes itself carries `risu-proxy-error: <code>`; an upstream's
// own answer passes unmarked, and an upstream's own mark is dropped, so a mark
// always means the server, never the MCP server, refused.
//
// The auth check, the request readers, the request function and the abort
// source are injected from server.cjs, which keeps them single-sourced with
// `/proxy2`.
const { pipeline } = require('stream/promises');
const { ProxyPolicyError } = require('./proxyPolicy.cjs');

// The native library idle limit: a stream with no byte for this long ends.
const LIBRARY_IDLE_TIMEOUT_MS = 600000;
const PROXY_ERROR_HEADER = 'risu-proxy-error';

function createLibraryProxy(deps) {
    async function handle(req, res, method, body) {
        if (!await deps.checkAuth(req, res)) {
            return;
        }
        // The mark is set before each step that can answer on its own, so the
        // answer of a reader that sends its own 400 is marked too.
        res.setHeader(PROXY_ERROR_HEADER, 'PROXY_REQUEST_INVALID');
        const request = deps.readProxyRequest(req, res, method === 'POST');
        if (request === null) {
            return;
        }
        res.setHeader(PROXY_ERROR_HEADER, 'SECRET_REF_UNAVAILABLE');
        const substitutedHeaders = deps.applySecretRefs(req, res, request);
        if (substitutedHeaders === null) {
            return;
        }
        res.removeHeader(PROXY_ERROR_HEADER);

        const abort = deps.createProxyAbort(res, deps.getRequestTimeoutMs(req.headers['risu-timeout-ms']));
        const appliedHeaders = [];
        try {
            const upstream = await deps.requestChecked(request.urlParam, {
                method,
                headers: request.header,
                body,
                signal: abort.signal,
                policy: deps.policy,
                maxRedirects: deps.maxRedirects,
                idleTimeoutMs: LIBRARY_IDLE_TIMEOUT_MS,
                sameOriginOnly: true,
                substitutedHeaders
            });
            const headObj = deps.proxyResponseHeaders(upstream.headers);
            delete headObj[PROXY_ERROR_HEADER];
            res.header(headObj);
            appliedHeaders.push(...Object.keys(headObj));
            res.status(upstream.status);
            await pipeline(upstream.body, res);
        } catch (err) {
            if (res.headersSent) {
                // A stream cut short must never look complete to the client.
                res.destroy();
                return;
            }
            for (const name of appliedHeaders) {
                res.removeHeader(name);
            }
            if (err instanceof ProxyPolicyError) {
                res.setHeader(PROXY_ERROR_HEADER, err.code);
                res.status(err.status).send(deps.policyErrorBody(err));
                return;
            }
            if (err?.name === 'AbortError') {
                res.setHeader(PROXY_ERROR_HEADER, 'PROXY_TIMEOUT');
                res.status(504).send({ error: err.message });
                return;
            }
            // The message of a connection failure can name the destination
            // address: only a fixed code leaves the server.
            deps.log(`upstream failure ${err?.code ?? err?.name ?? 'unknown'}`);
            res.setHeader(PROXY_ERROR_HEADER, 'PROXY_UPSTREAM_UNREACHABLE');
            res.status(502).send({ code: 'PROXY_UPSTREAM_UNREACHABLE' });
        } finally {
            abort.cleanup();
        }
    }

    return {
        get: (req, res) => handle(req, res, 'GET', undefined),
        // An empty raw body is parsed to `{}` by body-parser, never a Buffer.
        post: (req, res) => handle(req, res, 'POST', Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0))
    };
}

module.exports = { createLibraryProxy, LIBRARY_IDLE_TIMEOUT_MS, PROXY_ERROR_HEADER };
