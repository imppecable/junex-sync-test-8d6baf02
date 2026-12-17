import type { WAMessageKey } from '../Types/index.js';
import { proto } from '../../WAProto/index.js';
import type { WAMessage } from '../Types/index.js';
import type { WAMediaUploadFunction } from '../Types/Message.js';
import type { ILogger } from '../Utils/logger.js';
export type GroupHistoryDeps = {
    relayMessage: (jid: string, message: proto.IMessage, opts: {
        messageId: string;
    }) => Promise<unknown>;
    waUploadToServer: WAMediaUploadFunction;
    userJid?: string;
    logger?: ILogger;
};
export type SendGroupHistoryOptions = {
    /**
     * send the MessageHistoryNotice to the whole group after the bundle is acknowledged,
     * so other members know these receivers already got the history (default true, as WA Web)
     */
    sendNotice?: boolean;
    /** maximum number of messages in the bundle (default and WA Web limit: 100; larger values are capped) */
    limit?: number;
    /** only share messages newer than this many seconds (default and WA Web limit: 30 days; larger values are capped) */
    timeLimitSeconds?: number;
    /** timeout for the bundle upload */
    mediaUploadTimeoutMs?: number;
    /**
     * messages currently pinned in the group, most recently pinned first. A pin older than the
     * time window goes in as an out-of-window pin, as WA Web does (text-like messages only).
     */
    pinnedMessages?: WAMessage[];
    /**
     * comments on the shared messages, sent in the bundle's `commentMessages` (WA Web does not fill this yet).
     * Comments whose `commentMetadata.commentParentKey` is not a bundled message are left out.
     */
    commentMessages?: WAMessage[];
    /** the chat theme message, sent as the bundle's `themeMessage` (WA Web does not fill this yet) */
    themeMessage?: WAMessage;
    /**
     * options added to shared polls: messages with `pollAddOption` and a
     * `messageContextInfo.messageAssociation.parentMessageKey` pointing at the poll.
     * They go into the bundle's poll add-option lists.
     */
    pollAddOptionMessages?: WAMessage[];
    /** earliest message timestamp in the selection window (fork extension) */
    oldestMessageTimestamp?: number;
};
/** result of `sock.sendGroupHistory` */
export type SendGroupHistoryResult = {
    /** the MessageHistoryBundle message, sent only to the receivers and my other devices */
    bundle: WAMessage;
    /** the MessageHistoryNotice message sent to the group, unless `sendNotice` was false or it failed */
    notice?: WAMessage;
    /**
     * set when the server accepted the bundle but relaying the notice failed. Only errors seen
     * while relaying are reported; the notice's own server ack is not awaited
     */
    noticeError?: Error;
    /**
     * keys of the in-window messages that went into the bundle, newest first. Out-of-window pins,
     * comments, the theme and poll add-option messages are not listed.
     */
    sharedMessageKeys?: WAMessageKey[];
    /** number of messages in the bundle (fork extension) */
    messageCount?: number;
};
/**
 * Share a group's recent message history with new members — the native
 * `messageHistoryBundle` flow WhatsApp's own client uses when an admin adds
 * someone (last 25–100 messages, E2EE).
 *
 * Builds the encrypted bundle file (Ft1 protobuf of the given messages),
 * uploads it as group-history media, sends the `messageHistoryBundle` message
 * into the group, then the `messageHistoryNotice` record. The receivers'
 * clients download, decrypt and import the bundle.
 *
 * NOTE: a standalone `messageHistoryNotice` without the bundle is dropped
 * by the server — the bundle file is the actual history.
 */
export declare const sendGroupHistory: (jid: string, receivers: string[], messages: proto.IWebMessageInfo[], deps: GroupHistoryDeps, options?: SendGroupHistoryOptions) => Promise<SendGroupHistoryResult>;
//# sourceMappingURL=groupHistory.d.ts.map