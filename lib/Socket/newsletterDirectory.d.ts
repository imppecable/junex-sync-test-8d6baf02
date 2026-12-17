import type { BinaryNode } from '../WABinary/index.js';
/**
 * Channel directory (search + browse) — the directory the WhatsApp app shows
 * under Channels > Explore. This is search/discovery only: it does not create,
 * follow or manage channels (that is newsletter.ts) and it is not the
 * `channelsPersonalisedRecommendation` privacy setting (app-state sync) —
 * that setting only decides whether the list below is personalised.
 *
 * APK evidence (decompiled WhatsApp APK on the dev VM):
 *
 * - Jobs: `NewsletterDirectoryV2SearchGraphqlJob` and
 *   `NewsletterDirectoryV2ListGraphqlJob`
 *   (`com/whatsapp/newsletter/directory/job/`), GraphQL operations
 *   `NewsletterDirectorySearch` / `NewsletterDirectoryList`, app id
 *   `whatsapp-android-mex`. Both go through the same `w:mex` IQ mechanism
 *   as the rest of the fork (mex.ts): an `<iq type="get" xmlns="w:mex">`
 *   with a `<query query_id>` child carrying `{ variables }` as JSON.
 * - Persisted query ids, from this APK's
 *   `assets/whatsapp-android-mex_client_persist_ids.json` (`doc_id`):
 *   search `27887355094203575`, list `27480627564903390`.
 * - Variables, from the job code:
 *   - search `input` (`XWA2NewsletterDirectorySearchInput`): `search_text`,
 *     `categories` (null, or a one-element list with the category name),
 *     `limit`, `start_cursor` (null to start), optional `session_fields`
 *     (app analytics; not sent here — Baileys has no such session).
 *   - list `input`: `filters: { categories, country_codes }` (each null or
 *     a one-element list), `limit`, `start_cursor`, `use_personalization`
 *     (app: on unless the user disabled it), `view` (see below).
 *   - both queries also carry top-level `fetch_*` flags, exactly as the
 *     app sets them (`C6ip.A09(r, false)` + `C6in.A0X(r, false)`):
 *     `fetch_state: false`, `fetch_creation_time/name/preview/invite/
 *     followers_count/verification: true`, `fetch_image/description/handle/
 *     viewer_metadata/settings/wamo_sub/pinned_messages: false`, and
 *     `fetch_status_metadata` / `fetch_refresh_after_interval`, which the
 *     app overrides from its status-infra config (`C6in.A0k`) — the fork
 *     defaults both to false (see `fetchStatusMetadata` option).
 * - Response, from the generated models (`C6v7`/`C6v1` -> `C6v6`/`C6v0` ->
 *   `C6v5`, `C6v2`/`C6v3`/`C6v4`, `C02696vc`, `C6vZ`) and the flatbuffer
 *   (`XWA2NewsletterSearchResponse`): the data path is
 *   `xwa2_newsletters_directory_search` / `xwa2_newsletters_directory_list`,
 *   holding `{ page_info: { endCursor }, result: [...],
 *   vertical_metadata: [...] }`. Each `result` entry is a newsletter:
 *   `id`, `thread_metadata` (`name`/`description` as `{ text }`,
 *   `followers_count` + `creation_time` as strings, `handle`, `invite`,
 *   `picture`/`preview` as `{ direct_path, id }`, `verification`),
 *   `viewer_metadata` (`role`), `state` (`type`), `status_metadata`
 *   (`last_status_sent_time`, `last_status_server_id`),
 *   `refresh_after_interval_sec`. A `vertical_metadata` entry is
 *   `{ vertical, vertical_title, newsletter_ids }`.
 * - Categories (`EnumC08147Tk`): BUSINESS, ENTERTAINMENT, LIFESTYLE, NEWS,
 *   ORGANIZATIONS, PEOPLE, SPORTS, SPECIAL_EVENTS, SPECIAL_EVENTS_2..5,
 *   EXPLORE. List views (`EnumC08077Td`): FEATURED, NEW, POPULAR,
 *   RECOMMENDED, TRENDING.
 *
 * Caveats — read before trusting this live:
 * - Query ids rotate server-side when the query text changes (username.ts
 *   already notes this). These ids are from the APK on the dev VM; the
 *   fork's older newsletter ids do NOT match this APK's registry for the
 *   same operations (e.g. NewsletterCreate: fork `8823471724422422` vs this
 *   APK `27009199332109318` — only UsernameSet/UsernamePinSet match), so
 *   the ids here are the currently-registered Android ones and the
 *   `w:mex` gateway accepting them from a Web socket still needs a live
 *   check. If the server rejects them, patch at runtime with
 *   `setNewsletterDirectoryQueryIds` (same pattern as username.ts) instead
 *   of waiting for a release.
 * - `limit` has no fixed value in the app (it comes from an ab-prop), so
 *   the fork defaults to 50; pass `limit` to page differently.
 * - Not built here: `NewsletterDirectoryCategoryPreview` (doc id
 *   `27432651036395658`) and the recommended feed
 *   `NewsletterRecommended` (`GetDirectoryNewslettersGraphqlJob`, doc id
 *   `29094080403564923`, default limit 500) — same mechanism, separate
 *   functions if the directory UI needs them.
 */
/** Directory categories, exactly as the app's `EnumC08147Tk`. */
export declare const NEWSLETTER_DIRECTORY_CATEGORIES: readonly ["BUSINESS", "ENTERTAINMENT", "LIFESTYLE", "NEWS", "ORGANIZATIONS", "PEOPLE", "SPORTS", "SPECIAL_EVENTS", "SPECIAL_EVENTS_2", "SPECIAL_EVENTS_3", "SPECIAL_EVENTS_4", "SPECIAL_EVENTS_5", "EXPLORE"];
export type NewsletterDirectoryCategory = (typeof NEWSLETTER_DIRECTORY_CATEGORIES)[number];
/** List views, exactly as the app's `EnumC08077Td`. */
export declare const NEWSLETTER_DIRECTORY_VIEWS: readonly ["FEATURED", "NEW", "POPULAR", "RECOMMENDED", "TRENDING"];
export type NewsletterDirectoryView = (typeof NEWSLETTER_DIRECTORY_VIEWS)[number];
/**
 * Persisted GraphQL query ids for the directory operations, from this APK's
 * `whatsapp-android-mex_client_persist_ids.json` (`doc_id`).
 * WhatsApp rotates these server-side, so they can go stale.
 * Patch them at runtime with setNewsletterDirectoryQueryIds (see below).
 */
export declare const NEWSLETTER_DIRECTORY_QUERY_IDS: {
    SEARCH: string;
    LIST: string;
};
export type NewsletterDirectoryQueryIds = typeof NEWSLETTER_DIRECTORY_QUERY_IDS;
/** MEX data paths for the directory operations (see the header comment). */
export declare const NEWSLETTER_DIRECTORY_DATA_PATHS: {
    readonly SEARCH: "xwa2_newsletters_directory_search";
    readonly LIST: "xwa2_newsletters_directory_list";
};
/** Default page size. The app takes it from an ab-prop; 50 is the fork's choice. */
export declare const NEWSLETTER_DIRECTORY_DEFAULT_LIMIT = 50;
/** Default list view. */
export declare const NEWSLETTER_DIRECTORY_DEFAULT_VIEW: NewsletterDirectoryView;
/** Replace one or more directory query IDs at runtime (they rotate server-side). */
export declare const setNewsletterDirectoryQueryIds: (ids: Partial<NewsletterDirectoryQueryIds>) => {
    SEARCH: string;
    LIST: string;
};
/** Deps for the directory calls, same query-based shape as channelStatus.ts. */
export type NewsletterDirectoryDeps = {
    query: (node: BinaryNode) => Promise<BinaryNode>;
    generateMessageTag: () => string;
};
export type NewsletterDirectorySearchOptions = {
    /** Narrow the search to one category. */
    category?: NewsletterDirectoryCategory;
    /** Page size (positive integer, default 50). */
    limit?: number;
    /** Cursor from a previous page's `endCursor`; omit for the first page. */
    startCursor?: string;
    /**
     * Ask for `status_metadata` on each entry (`fetch_status_metadata` and
     * `fetch_refresh_after_interval`). The app takes this from its
     * status-infra config; the fork defaults it to false.
     */
    fetchStatusMetadata?: boolean;
};
export type NewsletterDirectoryListOptions = {
    /** Which browse view to list (default FEATURED). */
    view?: NewsletterDirectoryView;
    /** Narrow the list to one category. */
    category?: NewsletterDirectoryCategory;
    /** ISO country code (e.g. 'KE'); omit for the global list. */
    countryCode?: string;
    /** Page size (positive integer, default 50). */
    limit?: number;
    /** Cursor from a previous page's `endCursor`; omit for the first page. */
    startCursor?: string;
    /**
     * Personalise the list for this account (app default: on unless the
     * user disabled it — the `channelsPersonalisedRecommendation` setting).
     */
    usePersonalization?: boolean;
    /** See NewsletterDirectorySearchOptions.fetchStatusMetadata. */
    fetchStatusMetadata?: boolean;
};
/** One channel in a directory search/list page. */
export type NewsletterDirectoryEntry = {
    /** Channel JID, e.g. '120363331321673219@newsletter'. */
    id: string;
    name?: string;
    description?: string;
    /** The channel's @handle, when it has one. */
    handle?: string;
    invite?: string;
    followersCount?: number;
    creationTime?: number;
    verification?: string;
    picture?: {
        id?: string;
        directPath?: string;
        url?: string;
    };
    preview?: {
        id?: string;
        directPath?: string;
    };
    /** This account's role in the channel (e.g. 'GUEST', 'SUBSCRIBER'). */
    viewerRole?: string;
    /** Channel state type, when the server returns one. */
    state?: string;
    refreshAfterIntervalSec?: number;
    lastStatusSentTime?: number;
    lastStatusServerId?: string;
};
/** One vertical (grouping) in a directory page. */
export type NewsletterDirectoryVertical = {
    vertical: string;
    title?: string;
    newsletterIds: string[];
};
/** One page of directory results. */
export type NewsletterDirectoryResult = {
    entries: NewsletterDirectoryEntry[];
    /** Cursor for the next page; absent when there is no next page. */
    endCursor?: string;
    verticals: NewsletterDirectoryVertical[];
};
/** Parse one raw directory entry (see the header comment for the shape). */
export declare const parseNewsletterDirectoryEntry: (raw: unknown) => NewsletterDirectoryEntry | null;
/** Parse a raw directory page (`page_info` / `result` / `vertical_metadata`). */
export declare const parseNewsletterDirectoryResult: (raw: unknown) => NewsletterDirectoryResult;
/**
 * Search the channel directory by text, like the app's Channels > Explore
 * search. Page with `startCursor` from the previous result's `endCursor`.
 */
export declare const newsletterDirectorySearch: (query: string, options: NewsletterDirectorySearchOptions | undefined, deps: NewsletterDirectoryDeps) => Promise<NewsletterDirectoryResult>;
/**
 * Browse (list) the channel directory — the Explore page — for one view
 * (FEATURED / NEW / POPULAR / RECOMMENDED / TRENDING), optionally narrowed
 * by category and/or country. Page with `startCursor` from the previous
 * result's `endCursor`.
 */
export declare const newsletterDirectoryList: (options: NewsletterDirectoryListOptions | undefined, deps: NewsletterDirectoryDeps) => Promise<NewsletterDirectoryResult>;
//# sourceMappingURL=newsletterDirectory.d.ts.map