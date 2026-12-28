// The message encryption of RFC 8291 (`aes128gcm`) and the sender's token of
// RFC 8292 (VAPID), for push.cjs. Pure functions over Node's `crypto`: nothing
// here reads a file, a variable or a setting.
'use strict';

const crypto = require('crypto');

const CURVE = 'prime256v1';
const PRIVATE_BYTES = 32;
const PUBLIC_BYTES = 65;
const RECORD_SIZE = 4096;
const TOKEN_SECONDS = 12 * 60 * 60;
const SUBJECT = 'https://github.com/yor42/RisuTanium';

// A private key in exactly 32 bytes: `getPrivateKey` drops leading zero bytes.
function padPrivateKey(bytes) {
    return Buffer.concat([Buffer.alloc(PRIVATE_BYTES - bytes.length), bytes]);
}

function generatePrivateKey() {
    const ecdh = crypto.createECDH(CURVE);
    ecdh.generateKeys();
    return padPrivateKey(ecdh.getPrivateKey());
}

// The uncompressed public key of `privateKey`. Throws for bytes that are not a
// key of the curve.
function publicKeyOf(privateKey) {
    const ecdh = crypto.createECDH(CURVE);
    ecdh.setPrivateKey(privateKey);
    return ecdh.getPublicKey();
}

function isPublicKey(bytes) {
    if (bytes.length !== PUBLIC_BYTES || bytes[0] !== 4) {
        return false;
    }
    try {
        crypto.ECDH.convertKey(bytes, CURVE);
        return true;
    } catch {
        return false;
    }
}

function derive(ikm, salt, info, length) {
    return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
}

// The body of a push for one browser (`publicKey`, `auth`). `senderPrivateKey`
// and `salt` are fresh for every message; they are parameters only so that the
// published example of RFC 8291 can be reproduced.
function encryptContent({ plaintext, publicKey, auth, senderPrivateKey = generatePrivateKey(), salt = crypto.randomBytes(16) }) {
    const sender = crypto.createECDH(CURVE);
    sender.setPrivateKey(senderPrivateKey);
    const senderPublic = sender.getPublicKey();
    const shared = sender.computeSecret(publicKey);
    const ikm = derive(shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, senderPublic]), 32);
    const contentKey = derive(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = derive(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
    const cipher = crypto.createCipheriv('aes-128-gcm', contentKey, nonce);
    // One record: the text, the last-record delimiter, then the tag.
    const record = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
    const header = Buffer.alloc(21);
    salt.copy(header, 0);
    header.writeUInt32BE(RECORD_SIZE, 16);
    header[20] = PUBLIC_BYTES;
    return Buffer.concat([header, senderPublic, record]);
}

function base64url(value) {
    return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

// The `Authorization` value for one request to `endpoint`.
function vapidHeader({ privateKey, endpoint, nowMs }) {
    const publicKey = publicKeyOf(privateKey);
    const signingKey = crypto.createPrivateKey({
        key: {
            kty: 'EC',
            crv: 'P-256',
            d: privateKey.toString('base64url'),
            x: publicKey.subarray(1, 33).toString('base64url'),
            y: publicKey.subarray(33).toString('base64url'),
        },
        format: 'jwk',
    });
    const signed = `${base64url({ typ: 'JWT', alg: 'ES256' })}.${base64url({
        aud: new URL(endpoint).origin,
        exp: Math.floor(nowMs / 1000) + TOKEN_SECONDS,
        sub: SUBJECT,
    })}`;
    const signature = crypto.sign('sha256', Buffer.from(signed), { key: signingKey, dsaEncoding: 'ieee-p1363' });
    return `vapid t=${signed}.${signature.toString('base64url')}, k=${publicKey.toString('base64url')}`;
}

module.exports = {
    generatePrivateKey,
    publicKeyOf,
    isPublicKey,
    encryptContent,
    vapidHeader,
};
