import type { ILogger } from '../Utils/logger'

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
export const MESSAGE_EDIT_ERRORS = {
	/** The envelope has no `targetMessageKey.id`: there is nothing to point an edit at. */
	'AEDIT-01': 'edit envelope without a target message id',
	/** The original message (or its secret) was never seen, or it is older than the cache TTL. */
	'AEDIT-02': 'original message secret is not cached',
	/** Worth having the secret, but no JID spelling authenticated: wrong secret, or the derivation changed. */
	'AEDIT-03': 'edit payload failed to decrypt for every sender/editor spelling',
	/** The envelope is structurally wrong (IV length, payload length, secret length). */
	'AEDIT-04': 'malformed edit envelope',
	/** A `secretEncryptedMessage` carrying a `secretEncType` this library does not handle yet. */
	'AEDIT-05': 'unsupported secretEncType',
	/** The secret store file could not be read or written; the in-memory cache still works. */
	'AEDIT-06': 'message secret store file unavailable'
} as const

export type MessageEditErrorCode = keyof typeof MESSAGE_EDIT_ERRORS

export type MessageEditStats = {
	/** edits successfully decrypted and emitted as `messages.update` */
	decrypted: number
	/** failures per code */
	failures: Partial<Record<MessageEditErrorCode, number>>
	/** human-readable meaning of each code */
	codes: typeof MESSAGE_EDIT_ERRORS
	/** last time each code was hit */
	lastSeen: Partial<Record<MessageEditErrorCode, number>>
}

const failures = new Map<MessageEditErrorCode, number>()
const lastSeen = new Map<MessageEditErrorCode, number>()
/** one log line per distinct cause, ever */
const logged = new Set<string>()
let decryptedCount = 0

const describe = (code: MessageEditErrorCode, detail?: string) => {
	const meaning = MESSAGE_EDIT_ERRORS[code]
	return detail ? `${meaning} [${detail}]` : meaning
}

/** An edit was decrypted and emitted. */
export const recordMessageEditSuccess = () => {
	decryptedCount++
}

/**
 * An edit could not be handled.
 *
 * Counted always; logged at `warn` level only the first time this exact
 * (code, detail) pair is seen, so a repeating cause costs one line.
 */
export const recordMessageEditFailure = (
	code: MessageEditErrorCode,
	options: { detail?: string; logger?: ILogger; targetId?: string } = {}
) => {
	failures.set(code, (failures.get(code) || 0) + 1)
	lastSeen.set(code, Date.now())

	const fingerprint = `${code}|${options.detail || ''}`
	if (logged.has(fingerprint)) return
	logged.add(fingerprint)

	options.logger?.warn(
		{ code, targetId: options.targetId, count: failures.get(code) },
		`message edit: ${describe(code, options.detail)}`
	)
}

/** Counters for a status screen; safe to call at any time. */
export const getMessageEditStats = (): MessageEditStats => ({
	decrypted: decryptedCount,
	failures: Object.fromEntries(failures) as Partial<Record<MessageEditErrorCode, number>>,
	codes: MESSAGE_EDIT_ERRORS,
	lastSeen: Object.fromEntries(lastSeen) as Partial<Record<MessageEditErrorCode, number>>
})

/** Test seam. */
export const _resetMessageEditStats = () => {
	failures.clear()
	lastSeen.clear()
	logged.clear()
	decryptedCount = 0
}
