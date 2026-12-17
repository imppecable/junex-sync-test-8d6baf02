import { type BadMacHealConfig, BadMacHealTracker, isStaleSessionError } from '../../Signal/badmac-heal'

const baseConfig: BadMacHealConfig = {
	enabled: true,
	maxFails: 3,
	windowMs: 30 * 60 * 1000,
	cooldownMs: 6 * 60 * 60 * 1000,
	breakerMaxHeals: 2,
	breakerWindowMs: 10 * 60 * 1000,
	breakerPauseMs: 60 * 60 * 1000
}

function makeTracker(config: Partial<BadMacHealConfig> = {}) {
	let now = 1_000_000
	const tracker = new BadMacHealTracker({ ...baseConfig, ...config }, () => now)
	return {
		tracker,
		advance: (ms: number) => {
			now += ms
		}
	}
}

const fail = (tracker: BadMacHealTracker, jid: string, times: number): boolean[] =>
	Array.from({ length: times }, () => tracker.noteFailure(jid))

describe('BadMacHealTracker', () => {
	it('does not heal when disabled', () => {
		const { tracker } = makeTracker({ enabled: false })
		expect(fail(tracker, 'a@lid', 10)).toEqual(Array(10).fill(false))
	})

	it('heals only at the threshold and resets the counter', () => {
		const { tracker } = makeTracker()
		expect(fail(tracker, 'a@lid', 2)).toEqual([false, false])
		expect(tracker.noteFailure('a@lid')).toBe(true)
		expect(fail(tracker, 'a@lid', 2)).toEqual([false, false])
	})

	it('counts failures independently for each sender', () => {
		const { tracker } = makeTracker()
		expect(fail(tracker, 'a@lid', 2)).toEqual([false, false])
		expect(fail(tracker, 'b@lid', 2)).toEqual([false, false])
		expect(tracker.noteFailure('b@lid')).toBe(true)
		expect(tracker.noteFailure('a@lid')).toBe(true)
	})

	it('resets counts when the sender window expires', () => {
		const { tracker, advance } = makeTracker()
		expect(fail(tracker, 'a@lid', 2)).toEqual([false, false])
		advance(31 * 60 * 1000)
		expect(tracker.noteFailure('a@lid')).toBe(false)
		expect(fail(tracker, 'a@lid', 2)).toEqual([false, true])
	})

	it('enforces a per-sender cooldown', () => {
		const { tracker, advance } = makeTracker()
		expect(fail(tracker, 'a@lid', 3)).toEqual([false, false, true])
		advance(60 * 60 * 1000)
		expect(fail(tracker, 'a@lid', 3)).toEqual([false, false, false])
		advance(5 * 60 * 60 * 1000 + 1)
		expect(fail(tracker, 'a@lid', 3)).toEqual([false, false, true])
	})

	it('pauses healing when the circuit breaker trips', () => {
		const { tracker, advance } = makeTracker()
		expect(fail(tracker, 'a@lid', 3)).toEqual([false, false, true])
		expect(fail(tracker, 'b@lid', 3)).toEqual([false, false, true])
		expect(fail(tracker, 'c@lid', 3)).toEqual([false, false, false])
		advance(61 * 60 * 1000)
		expect(fail(tracker, 'c@lid', 3)).toEqual([false, false, true])
	})
})

describe('isStaleSessionError', () => {
	it('matches libsignal MAC failures', () => {
		expect(isStaleSessionError(new Error('Bad MAC Error: Bad MAC'))).toBe(true)
		expect(isStaleSessionError(new Error('bad mac'))).toBe(true)
		expect(isStaleSessionError('Bad MAC')).toBe(true)
	})

	it('matches aggregate stale-session errors', () => {
		expect(isStaleSessionError(new Error('No matching sessions found for message'))).toBe(true)
	})

	it('ignores missing-session and unrelated errors', () => {
		expect(isStaleSessionError(new Error('No session record'))).toBe(false)
		expect(isStaleSessionError(new Error('Connection closed'))).toBe(false)
		expect(isStaleSessionError(undefined)).toBe(false)
		expect(isStaleSessionError(null)).toBe(false)
	})
})
