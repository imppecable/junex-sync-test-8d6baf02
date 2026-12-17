import { normalizeMessageContent, getContentType } from './messages.js';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { jidNormalizedUser } from '../WABinary/index.js';
import { recordMessageEditFailure } from './message-edit-diagnostics.js';
/**
 * Cache of message secrets (`messageContextInfo.messageSecret`).
 *
 * A message edit arrives as a `secretEncryptedMessage` envelope encrypted under
 * the ORIGINAL message's secret, and the envelope never carries that secret
 * again. So the secret has to be remembered when the message comes through —
 * both for messages we receive and for messages we send (an edit made from
 * another device of this account is encrypted under the secret we generated).
 *
 * WhatsApp only accepts an edit within 15 minutes of the original, so entries
 * live exactly as long as that window and are capped besides.
 *
 * The cache ALWAYS persists: `configureMessageSecretStore({ file })` chooses the
 * file, and if nobody chooses one it defaults to `msgsecrets.json` in the
 * working directory. There is no switch to turn it off — a memory-only cache
 * meant every restart silently made edits of older messages undecryptable. The
 * file is written atomically (mode 0600) shortly after the cache changes and
 * read back on startup.
 */
const DEFAULT_MAX_ENTRIES = 20000;
/**
 * WhatsApp refuses to send an edit more than 15 minutes after the original, so a
 * secret is worthless once that window has closed and is dropped right then.
 */
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const TTL_MS = EDIT_WINDOW_MS;
const DEFAULT_FLUSH_INTERVAL_MS = 30 * 1000;
const DEFAULT_FILENAME = 'msgsecrets.json';
const STORE_VERSION = 1;
/** Containers that can hide the content and its message context info. */
const WRAPPERS = [
    'deviceSentMessage',
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage',
    'editedMessage'
];
const store = new Map();
let storeFile = null;
let flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS;
let maxEntries = DEFAULT_MAX_ENTRIES;
let logger;
let flushTimer = null;
let dirty = false;
const toBuffer = (value) => {
    if (!value)
        return null;
    if (Buffer.isBuffer(value))
        return value;
    if (value instanceof Uint8Array)
        return Buffer.from(value);
    const maybeJson = value;
    if (maybeJson.type === 'Buffer' && Array.isArray(maybeJson.data)) {
        return Buffer.from(maybeJson.data);
    }
    return null;
};
/** Non-AD form of a JID (device suffix stripped), as used by the key derivation. */
const bareJid = (jid) => {
    if (!jid)
        return undefined;
    return jidNormalizedUser(jid);
};
const chatIdsOf = (key) => [...new Set([key?.remoteJid, key?.remoteJidAlt].filter((value) => !!value))];
/** Every messageSecret visible in a message, including the outer wrapper's. */
const findSecret = (message) => {
    if (!message)
        return null;
    const candidates = [message.messageContextInfo?.messageSecret];
    let current = message;
    const seen = new Set();
    for (let depth = 0; current && typeof current === 'object' && depth < 10 && !seen.has(current); depth++) {
        seen.add(current);
        const wrapper = WRAPPERS.find(name => current[name]?.message);
        if (wrapper) {
            current = current[wrapper].message;
            candidates.push(current?.messageContextInfo?.messageSecret);
            continue;
        }
        candidates.push(current?.messageContextInfo?.messageSecret);
        break;
    }
    for (const candidate of candidates) {
        const buffer = toBuffer(candidate);
        if (buffer && buffer.length === 32)
            return buffer;
    }
    return null;
};
const prune = (now = Date.now()) => {
    for (const [key, record] of store) {
        if (now - record.cachedAt > TTL_MS)
            store.delete(key);
    }
    while (store.size > maxEntries) {
        store.delete(store.keys().next().value);
    }
};
/** One record per message, with every chat spelling it was filed under. */
const uniqueRecords = () => {
    const byId = new Map();
    for (const record of store.values()) {
        const existing = byId.get(record.messageId);
        if (!existing) {
            byId.set(record.messageId, { ...record, chats: [...(record.chats || [])] });
            continue;
        }
        for (const chat of record.chats || []) {
            if (!existing.chats.includes(chat))
                existing.chats.push(chat);
        }
    }
    return [...byId.values()];
};
const fileFailure = (reason) => recordMessageEditFailure('AEDIT-06', { detail: `${reason} ${storeFile || ''}`.trim(), logger });
const writeFile = () => {
    ensureConfigured();
    const target = storeFile;
    try {
        prune();
        const payload = {
            v: STORE_VERSION,
            savedAt: Date.now(),
            entries: uniqueRecords().map(record => ({
                id: record.messageId,
                chats: record.chats || (record.chatId ? [record.chatId] : []),
                secret: Buffer.from(record.secret).toString('base64'),
                sender: record.sender,
                senderAlt: record.senderAlt,
                fromMe: record.fromMe,
                cachedAt: record.cachedAt
            }))
        };
        const temp = join(dirname(target), `.${process.pid}-${Date.now()}.msgsecrets.tmp`);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(temp, JSON.stringify(payload), { mode: 0o600 });
        chmodSync(temp, 0o600);
        renameSync(temp, target);
        dirty = false;
    }
    catch (error) {
        fileFailure(`write failed: ${error?.message || error}`);
    }
};
const scheduleFlush = () => {
    ensureConfigured();
    dirty = true;
    if (flushTimer)
        return;
    flushTimer = setTimeout(() => {
        flushTimer = null;
        if (dirty)
            writeFile();
    }, flushIntervalMs);
    // never hold the process open just to persist the cache
    const timer = flushTimer;
    timer?.unref?.();
};
const readFromDisk = () => {
    ensureConfigured();
    const target = storeFile;
    if (!target)
        return;
    let raw;
    try {
        if (!existsSync(target))
            return;
        raw = readFileSync(target, 'utf8');
    }
    catch (error) {
        fileFailure(`read failed: ${error?.message || error}`);
        return;
    }
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.v !== STORE_VERSION || !Array.isArray(parsed.entries)) {
            fileFailure('unrecognised format');
            return;
        }
        const now = Date.now();
        let loaded = 0;
        for (const entry of parsed.entries) {
            if (!entry?.id || typeof entry.secret !== 'string' || !entry.cachedAt)
                continue;
            if (now - entry.cachedAt > TTL_MS)
                continue;
            const secret = Buffer.from(entry.secret, 'base64');
            if (secret.length !== 32)
                continue;
            const record = {
                secret,
                messageId: entry.id,
                chatId: entry.chats?.[0],
                chats: entry.chats || [],
                sender: entry.sender,
                senderAlt: entry.senderAlt,
                fromMe: !!entry.fromMe,
                cachedAt: entry.cachedAt
            };
            for (const chat of record.chats)
                store.set(`${chat}|${entry.id}`, record);
            store.set(`*|${entry.id}`, record);
            loaded++;
        }
        prune();
        logger?.debug({ file: target, loaded }, 'message secrets restored from disk');
    }
    catch (error) {
        fileFailure(`corrupt file: ${error?.message || error}`);
    }
};
/**
 * Point the cache at a file (or `null` for memory-only) and load what is there.
 * Call once at startup, before the socket is created.
 */
export const configureMessageSecretStore = (options = {}) => {
    if (options.logger)
        logger = options.logger;
    if (typeof options.flushIntervalMs === 'number' && options.flushIntervalMs > 0) {
        flushIntervalMs = options.flushIntervalMs;
    }
    if (typeof options.maxEntries === 'number' && options.maxEntries > 0)
        maxEntries = options.maxEntries;
    storeFile = options.file || defaultFile();
    readFromDisk();
};
/** Used when nobody configured a file: the cache still has to land somewhere. */
const defaultFile = () => join(process.cwd(), DEFAULT_FILENAME);
/** Configure on first use, so persistence cannot be forgotten. */
const ensureConfigured = () => {
    if (storeFile)
        return;
    storeFile = defaultFile();
    readFromDisk();
};
/** Write the cache out now (ignores the debounce). Safe to call on shutdown. */
export const flushMessageSecretStore = () => {
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
    ensureConfigured();
    if (!dirty && !store.size)
        return;
    writeFile();
};
/** What the cache currently looks like, for a status screen. */
export const getMessageSecretStoreInfo = () => ({
    file: storeFile,
    persisted: true,
    entries: store.size,
    messages: uniqueRecords().length,
    maxEntries,
    ttlMs: TTL_MS
});
/**
 * Remember the secret of one message. Safe to call for every message that goes
 * in or out: messages without a secret are ignored.
 */
export const rememberMessageSecret = (msg) => {
    try {
        ensureConfigured();
        const messageId = msg?.key?.id;
        if (!messageId || !msg?.message)
            return null;
        const secret = findSecret(msg.message);
        if (!secret)
            return null;
        const chats = chatIdsOf(msg.key);
        const record = {
            secret,
            messageId,
            chatId: chats[0],
            chats,
            sender: bareJid(msg.key.participant || msg.key.participantAlt || msg.key.remoteJid || msg.key.remoteJidAlt),
            senderAlt: bareJid(msg.key.participantAlt || msg.key.remoteJidAlt),
            fromMe: !!msg.key.fromMe,
            cachedAt: Date.now()
        };
        for (const chat of chats) {
            store.set(`${chat}|${messageId}`, record);
        }
        // Message ids are unique, and an edit envelope addresses the chat from the
        // editor's side, so the id alone has to be enough to find the secret (and
        // the chat the message actually lives in).
        store.set(`*|${messageId}`, record);
        prune();
        scheduleFlush();
        return record;
    }
    catch {
        return null;
    }
};
/** Secret recorded for the message an edit envelope points at. */
export const getMessageSecret = (targetKey) => {
    const messageId = targetKey?.id;
    if (!messageId)
        return null;
    const found = chatIdsOf(targetKey)
        .map(chatId => store.get(`${chatId}|${messageId}`))
        .find(Boolean) ||
        store.get(`*|${messageId}`) ||
        null;
    if (!found)
        return null;
    // the edit window may have closed since the last prune
    if (Date.now() - found.cachedAt > TTL_MS) {
        for (const [key, record] of store) {
            if (record.messageId === messageId)
                store.delete(key);
        }
        return null;
    }
    return found;
};
/** Test seam: forget everything held in memory. */
export const _clearMessageSecrets = () => {
    store.clear();
    dirty = false;
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
};
/** Test seam: also forget the configured file and limits. */
export const _resetMessageSecretStore = () => {
    _clearMessageSecrets();
    storeFile = null;
    flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS;
    maxEntries = DEFAULT_MAX_ENTRIES;
    logger = undefined;
};
/** Test seam: drop a stray temp file left by a failed write. */
export const _removeIfExists = (file) => {
    try {
        if (existsSync(file))
            unlinkSync(file);
    }
    catch {
        // nothing to clean
    }
};
export const getEphemeralExpiration = (message) => {
    const content = normalizeMessageContent(message);
    const type = content ? getContentType(content) : undefined;
    const inner = type ? content[type] : undefined;
    return typeof inner === 'object' ? inner?.contextInfo?.expiration || undefined : undefined;
};
//# sourceMappingURL=message-secret-store.js.map