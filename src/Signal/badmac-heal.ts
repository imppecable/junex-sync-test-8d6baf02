/**
 * Track repeated Signal MAC failures so a stale session can be reset without
 * touching identity keys, prekeys, or sender-key state.
 */
export interface BadMacHealConfig {
	enabled: boolean
	maxFails: number
	windowMs: number
	cooldownMs: number
	breakerMaxHeals: number
	breakerWindowMs: number
	breakerPauseMs: number
}

const intFromEnv = (value: string | undefined, fallback: number): number => {
	const parsed = Number.parseInt(value ?? '', 10)
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function badMacHealConfigFromEnv(env: NodeJS.ProcessEnv = process.env): BadMacHealConfig {
	return {
		enabled: env.BADMAC_HEAL !== 'false',
		maxFails: intFromEnv(env.BADMAC_HEAL_MAX_FAILS, 10),
		windowMs: intFromEnv(env.BADMAC_HEAL_WINDOW_MIN, 30) * 60 * 1000,
		cooldownMs: intFromEnv(env.BADMAC_HEAL_COOLDOWN_H, 6) * 60 * 60 * 1000,
		breakerMaxHeals: intFromEnv(env.BADMAC_HEAL_BREAKER_MAX, 5),
		breakerWindowMs: 10 * 60 * 1000,
		breakerPauseMs: 60 * 60 * 1000
	}
}

/** Match stale-session MAC failures but not a missing session record. */
export function isStaleSessionError(err: unknown): boolean {
	const message = err instanceof Error ? err.message : String(err ?? '')
	return /bad mac/i.test(message) || /no matching sessions found/i.test(message)
}

interface SenderEntry {
	count: number
	windowStart: number
	lastHealAt: number
}

const MAX_ENTRIES = 5000

export class BadMacHealTracker {
	private readonly entries = new Map<string, SenderEntry>()
	private healEvents: number[] = []
	private breakerUntil = 0

	constructor(
		private readonly config: BadMacHealConfig,
		private readonly now: () => number = () => Date.now()
	) {}

	/** Returns true once when this sender crosses the heal threshold. */
	noteFailure(jid: string): boolean {
		if (!this.config.enabled) return false

		const t = this.now()
		if (t < this.breakerUntil) return false

		let entry = this.entries.get(jid)
		if (!entry || t - entry.windowStart > this.config.windowMs) {
			entry = { count: 0, windowStart: t, lastHealAt: entry?.lastHealAt ?? Number.NEGATIVE_INFINITY }
			this.entries.set(jid, entry)
		}

		entry.count += 1
		if (entry.count < this.config.maxFails) {
			this.prune(t)
			return false
		}

		if (t - entry.lastHealAt < this.config.cooldownMs) return false

		this.healEvents = this.healEvents.filter(x => t - x < this.config.breakerWindowMs)
		if (this.healEvents.length >= this.config.breakerMaxHeals) {
			this.breakerUntil = t + this.config.breakerPauseMs
			return false
		}

		this.healEvents.push(t)
		entry.lastHealAt = t
		entry.count = 0
		entry.windowStart = t
		return true
	}

	private prune(t: number) {
		if (this.entries.size <= MAX_ENTRIES) return

		for (const [jid, entry] of this.entries) {
			if (t - entry.windowStart > this.config.windowMs && t - entry.lastHealAt > this.config.cooldownMs) {
				this.entries.delete(jid)
			}
		}
	}
}
