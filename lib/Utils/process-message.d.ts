import { proto } from '../../WAProto/index.js';
import type { AuthenticationCreds, BaileysEventEmitter, CacheStore, SignalKeyStoreWithTransaction, SignalRepositoryWithLIDStore, SocketConfig, WAMessage, WAMessageKey } from '../Types/index.js';
import { type BinaryNode } from '../WABinary/index.js';
import type { ILogger } from './logger.js';
type ProcessMessageContext = {
    shouldProcessHistoryMsg: boolean;
    placeholderResendCache?: CacheStore;
    creds: AuthenticationCreds;
    keyStore: SignalKeyStoreWithTransaction;
    ev: BaileysEventEmitter;
    logger?: ILogger;
    options: RequestInit;
    signalRepository: SignalRepositoryWithLIDStore;
    getMessage: SocketConfig['getMessage'];
    upsertType?: string;
    getMediaHost?: () => string | undefined;
    messageSecretStore?: {
        forget(keys: WAMessageKey[]): void;
        rememberMessages(messages: WAMessage[]): void;
    };
};
/** Cleans a received message to further processing */
export declare const cleanMessage: (message: WAMessage, meId: string, meLid: string) => void;
export declare const isRealMessage: (message: WAMessage) => boolean;
export declare const shouldIncrementChatUnread: (message: WAMessage) => boolean;
/**
 * Get the ID of the chat from the given key.
 * Typically -- that'll be the remoteJid, but for broadcasts, it'll be the participant
 */
export declare const getChatId: ({ remoteJid, participant, fromMe }: WAMessageKey) => string;
type PollContext = {
    /** normalised jid of the person that created the poll */
    pollCreatorJid: string;
    /** ID of the poll creation message */
    pollMsgId: string;
    /** poll creation message enc key */
    pollEncKey: Uint8Array;
    /** jid of the person that voted */
    voterJid: string;
};
type EventContext = {
    /** normalised jid of the person that created the event */
    eventCreatorJid: string;
    /** ID of the event creation message */
    eventMsgId: string;
    /** event creation message enc key */
    eventEncKey: Uint8Array;
    /** jid of the person that responded */
    responderJid: string;
};
/**
 * Decrypt a poll vote
 * @param vote encrypted vote
 * @param ctx additional info about the poll required for decryption
 * @returns list of SHA256 options
 */
export declare function decryptPollVote({ encPayload, encIv }: proto.Message.IPollEncValue, { pollCreatorJid, pollMsgId, pollEncKey, voterJid }: PollContext): proto.Message.PollVoteMessage;
/**
 * Encrypt a poll vote using the poll creation secret and voter identity.
 * Selected option values must be SHA-256 hashes of the option names.
 */
export declare function encryptPollVote({ selectedOptions }: {
    selectedOptions: Uint8Array[];
}, { pollCreatorJid, pollMsgId, pollEncKey, voterJid }: PollContext): proto.Message.IPollEncValue;
/**
 * Build the raw option-hash nodes used by channel (newsletter) polls.
 * Unlike group poll votes, newsletter votes are not AES-GCM encrypted.
 */
export declare function buildNewsletterPollVotes(optionNames: string[]): BinaryNode[];
/**
 * Select the voter identity used by group poll encryption. LID-addressed
 * polls must use the account LID when available; other polls use its PN.
 */
export declare function getPollVoteVoterJid(pollCreatorJid: string, pollKey: Pick<WAMessageKey, 'participant' | 'addressingMode'>, mePnJid: string, meLidJid?: string): string;
/**
 * Decrypt an event response
 * @param response encrypted event response
 * @param ctx additional info about the event required for decryption
 * @returns event response message
 */
export declare function decryptEventResponse({ encPayload, encIv }: proto.Message.IPollEncValue, { eventCreatorJid, eventMsgId, eventEncKey, responderJid }: EventContext): proto.Message.EventResponseMessage;
/**
 * Decrypt an edit delivered as a `secretEncryptedMessage` envelope and emit it
 * on `messages.update`, in the same shape a plaintext edit produces.
 *
 * The envelope addresses the chat from the EDITOR's side, so its
 * `targetMessageKey.remoteJid` is the recipient's JID, not the chat the edited
 * message lives in; the chat recorded with the message secret is authoritative.
 */
export declare const handleSecretEncryptedEdit: ({ message, envelope, ev, meId, meLid, logger }: {
    message: WAMessage;
    envelope: proto.Message.ISecretEncryptedMessage;
    ev: BaileysEventEmitter;
    meId?: string;
    meLid?: string;
    logger?: ILogger;
}) => void;
declare const processMessage: (message: WAMessage, { shouldProcessHistoryMsg, placeholderResendCache, ev, creds, signalRepository, keyStore, logger, options, getMessage, upsertType, getMediaHost, messageSecretStore }: ProcessMessageContext) => Promise<void>;
export default processMessage;
//# sourceMappingURL=process-message.d.ts.map