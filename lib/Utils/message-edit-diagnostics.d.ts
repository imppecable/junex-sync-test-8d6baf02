import type { ILogger } from '../Utils/logger.js';
/**
 * Failure codes for encrypted message edits.
 *
 * When a `secretEncryptedMessage` edit cannot be turned into an edit event there
 * is nothing to emit, so the edit would otherwise disappear without a trace.
 * Every dead end is tagged with one of these codes: it is counted, and logged
 * once per distinct cause so a format change announced by WhatsApp shows up as
 * a single line in the log instead of either silence or a flood.
 *
 * The counters are process-local and exposed through `getMessageEditStats()`,
 * which a bot can render (e.g. in a status command).
 */
export declare const MESSAGE_EDIT_ERRORS: {
    /** The envelope has no `targetMessageKey.id`: there is nothing to point an edit at. */
    readonly 'AEDIT-01': "edit envelope without a target message id";
    /** The original message (or its secret) was never seen, or it is older than the cache TTL. */
    readonly 'AEDIT-02': "original message secret is not cached";
    /** Worth having the secret, but no JID spelling authenticated: wrong secret, or the derivation changed. */
    readonly 'AEDIT-03': "edit payload failed to decrypt for every sender/editor spelling";
    /** The envelope is structurally wrong (IV length, payload length, secret length). */
    readonly 'AEDIT-04': "malformed edit envelope";
    /** A `secretEncryptedMessage` carrying a `secretEncType` this library does not handle yet. */
    readonly 'AEDIT-05': "unsupported secretEncType";
    /** The secret store file could not be read or written; the in-memory cache still works. */
    readonly 'AEDIT-06': "message secret store file unavailable";
};
export type MessageEditErrorCode = keyof typeof MESSAGE_EDIT_ERRORS;
export type MessageEditStats = {
    /** edits successfully decrypted and emitted as `messages.update` */
    decrypted: number;
    /** failures per code */
    failures: Partial<Record<MessageEditErrorCode, number>>;
    /** human-readable meaning of each code */
    codes: typeof MESSAGE_EDIT_ERRORS;
    /** last time each code was hit */
    lastSeen: Partial<Record<MessageEditErrorCode, number>>;
};
/** An edit was decrypted and emitted. */
export declare const recordMessageEditSuccess: () => void;
/**
 * An edit could not be handled.
 *
 * Counted always; logged at `warn` level only the first time this exact
 * (code, detail) pair is seen, so a repeating cause costs one line.
 */
export declare const recordMessageEditFailure: (code: MessageEditErrorCode, options?: {
    detail?: string;
    logger?: ILogger;
    targetId?: string;
}) => void;
/** Counters for a status screen; safe to call at any time. */
export declare const getMessageEditStats: () => MessageEditStats;
/** Test seam. */
export declare const _resetMessageEditStats: () => void;
//# sourceMappingURL=message-edit-diagnostics.d.ts.map