import type { WAMessage, WAMessageKey } from '../Types/index.js';
import type { ILogger } from './logger.js';
export type MessageSecretRecord = {
    secret: Uint8Array;
    messageId: string;
    /** chat the original message lives in */
    chatId?: string;
    /** every chat spelling the original was stored under */
    chats?: string[];
    /** original sender, in the form the envelope was addressed with */
    sender?: string;
    senderAlt?: string;
    fromMe: boolean;
    cachedAt: number;
};
export type MessageSecretStoreOptions = {
    /** file to persist to; defaults to `msgsecrets.json` in the working directory */
    file?: string;
    /** debounce for writes once the cache changed (default 30 s) */
    flushIntervalMs?: number;
    /** entry cap; oldest evicted first (default 20000) */
    maxEntries?: number;
    logger?: ILogger;
};
/**
 * Point the cache at a file (or `null` for memory-only) and load what is there.
 * Call once at startup, before the socket is created.
 */
export declare const configureMessageSecretStore: (options?: MessageSecretStoreOptions) => void;
/** Write the cache out now (ignores the debounce). Safe to call on shutdown. */
export declare const flushMessageSecretStore: () => void;
/** What the cache currently looks like, for a status screen. */
export declare const getMessageSecretStoreInfo: () => {
    file: string | null;
    persisted: boolean;
    entries: number;
    messages: number;
    maxEntries: number;
    ttlMs: number;
};
/**
 * Remember the secret of one message. Safe to call for every message that goes
 * in or out: messages without a secret are ignored.
 */
export declare const rememberMessageSecret: (msg?: WAMessage | null) => MessageSecretRecord | null;
/** Secret recorded for the message an edit envelope points at. */
export declare const getMessageSecret: (targetKey?: WAMessageKey | null) => MessageSecretRecord | null;
/** Test seam: forget everything held in memory. */
export declare const _clearMessageSecrets: () => void;
/** Test seam: also forget the configured file and limits. */
export declare const _resetMessageSecretStore: () => void;
/** Test seam: drop a stray temp file left by a failed write. */
export declare const _removeIfExists: (file: string) => void;
export declare const getEphemeralExpiration: (message: any) => any;
//# sourceMappingURL=message-secret-store.d.ts.map