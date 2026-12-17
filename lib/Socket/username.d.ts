import type { SetUsernameOptions, UsernameCheckResult, UsernameSource, UsernameUser } from '../Types/Username.js';
import type { BinaryNode } from '../WABinary/index.js';
import { USyncQuery, type USyncQueryResult } from '../WAUSync/index.js';
export declare const USERNAME_QUERY_IDS: {
    CHECK: string;
    CHECK_MULTI: string;
    SET: string;
    GET: string;
    GET_RECOMMENDATIONS: string;
    PIN_SET: string;
};
export type UsernameQueryIds = typeof USERNAME_QUERY_IDS;
export declare const USERNAME_CHECK_RESULT: {
    readonly SUCCESS: "SUCCESS";
    readonly INVALID: "INVALID";
};
export declare const USERNAME_SOURCE: {
    readonly FB: "FB";
    readonly IG: "IG";
    readonly USER_INPUT: "USER_INPUT";
    readonly SUGGESTION: "SUGGESTION";
};
export type UsernameDeps = {
    query: (node: BinaryNode) => Promise<BinaryNode>;
    generateMessageTag: () => string;
    executeUSyncQuery: (usyncQuery: USyncQuery) => Promise<USyncQueryResult | undefined>;
};
/** Replace one or more username query IDs at runtime (they rotate server-side). */
export declare const setUsernameQueryIds: (ids: Partial<UsernameQueryIds>) => {
    CHECK: string;
    CHECK_MULTI: string;
    SET: string;
    GET: string;
    GET_RECOMMENDATIONS: string;
    PIN_SET: string;
};
/** Check whether a username is free. Returns suggestions when it is taken. */
export declare const checkUsername: (username: string, deps: UsernameDeps, includeSuggestions?: boolean, sessionId?: string) => Promise<UsernameCheckResult>;
/** Check several usernames at once. Returns the raw MEX payload. */
export declare const checkUsernameMulti: (usernames: string[], deps: UsernameDeps) => Promise<unknown>;
/** Claim a username for this account. */
export declare const setUsername: (username: string, deps: UsernameDeps, options?: SetUsernameOptions) => Promise<unknown>;
/** Give up this account's username. */
export declare const deleteUsername: (deps: UsernameDeps) => Promise<unknown>;
/** This account's current username, or null when it has none. */
export declare const getMyUsername: (deps: UsernameDeps) => Promise<string | null>;
/** Username suggestions for this account. */
export declare const getUsernameRecommendations: (deps: UsernameDeps, source?: UsernameSource | null) => Promise<unknown>;
/** Set (or clear, with null) the PIN that protects this account's username. */
export declare const setUsernamePin: (pin: string | null, deps: UsernameDeps) => Promise<unknown>;
/** Resolve a username to a JID. Returns null when no such user exists. */
export declare const findUserByUsername: (username: string, deps: UsernameDeps, pin?: string) => Promise<UsernameUser | null>;
/** Look up the usernames of the given JIDs. */
export declare const fetchContactUsernames: (jids: string[], deps: UsernameDeps) => Promise<import("../index.js").USyncQueryResultList[]>;
//# sourceMappingURL=username.d.ts.map