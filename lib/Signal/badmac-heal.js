const intFromEnv = (value, fallback) => {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};
export function badMacHealConfigFromEnv(env = process.env) {
    return {
        enabled: env.BADMAC_HEAL !== 'false',
        maxFails: intFromEnv(env.BADMAC_HEAL_MAX_FAILS, 10),
        windowMs: intFromEnv(env.BADMAC_HEAL_WINDOW_MIN, 30) * 60 * 1000,
        cooldownMs: intFromEnv(env.BADMAC_HEAL_COOLDOWN_H, 6) * 60 * 60 * 1000,
        breakerMaxHeals: intFromEnv(env.BADMAC_HEAL_BREAKER_MAX, 5),
        breakerWindowMs: 10 * 60 * 1000,
        breakerPauseMs: 60 * 60 * 1000
    };
}
/** Match stale-session MAC failures but not a missing session record. */
export function isStaleSessionError(err) {
    const message = err instanceof Error ? err.message : String(err ?? '');
    return /bad mac/i.test(message) || /no matching sessions found/i.test(message);
}
const MAX_ENTRIES = 5000;
export class BadMacHealTracker {
    constructor(config, now = () => Date.now()) {
        this.config = config;
        this.now = now;
        this.entries = new Map();
        this.healEvents = [];
        this.breakerUntil = 0;
    }
    /** Returns true once when this sender crosses the heal threshold. */
    noteFailure(jid) {
        if (!this.config.enabled)
            return false;
        const t = this.now();
        if (t < this.breakerUntil)
            return false;
        let entry = this.entries.get(jid);
        if (!entry || t - entry.windowStart > this.config.windowMs) {
            entry = { count: 0, windowStart: t, lastHealAt: entry?.lastHealAt ?? Number.NEGATIVE_INFINITY };
            this.entries.set(jid, entry);
        }
        entry.count += 1;
        if (entry.count < this.config.maxFails) {
            this.prune(t);
            return false;
        }
        if (t - entry.lastHealAt < this.config.cooldownMs)
            return false;
        this.healEvents = this.healEvents.filter(x => t - x < this.config.breakerWindowMs);
        if (this.healEvents.length >= this.config.breakerMaxHeals) {
            this.breakerUntil = t + this.config.breakerPauseMs;
            return false;
        }
        this.healEvents.push(t);
        entry.lastHealAt = t;
        entry.count = 0;
        entry.windowStart = t;
        return true;
    }
    prune(t) {
        if (this.entries.size <= MAX_ENTRIES)
            return;
        for (const [jid, entry] of this.entries) {
            if (t - entry.windowStart > this.config.windowMs && t - entry.lastHealAt > this.config.cooldownMs) {
                this.entries.delete(jid);
            }
        }
    }
}
//# sourceMappingURL=badmac-heal.js.map