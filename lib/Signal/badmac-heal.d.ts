/**
 * Track repeated Signal MAC failures so a stale session can be reset without
 * touching identity keys, prekeys, or sender-key state.
 */
export interface BadMacHealConfig {
    enabled: boolean;
    maxFails: number;
    windowMs: number;
    cooldownMs: number;
    breakerMaxHeals: number;
    breakerWindowMs: number;
    breakerPauseMs: number;
}
export declare function badMacHealConfigFromEnv(env?: NodeJS.ProcessEnv): BadMacHealConfig;
/** Match stale-session MAC failures but not a missing session record. */
export declare function isStaleSessionError(err: unknown): boolean;
export declare class BadMacHealTracker {
    private readonly config;
    private readonly now;
    private readonly entries;
    private healEvents;
    private breakerUntil;
    constructor(config: BadMacHealConfig, now?: () => number);
    /** Returns true once when this sender crosses the heal threshold. */
    noteFailure(jid: string): boolean;
    private prune;
}
//# sourceMappingURL=badmac-heal.d.ts.map