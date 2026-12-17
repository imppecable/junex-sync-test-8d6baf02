import { LRUCache } from 'lru-cache';
import type { SendGroupHistoryResult } from './groupHistory.js';
import NodeCache from '@cacheable/node-cache';
import { Boom } from '@hapi/boom';
import { proto } from '../../WAProto/index.js';
import type { AnyMessageContent, MessageReceiptType, MessageRelayOptions, MiscMessageGenerationOptions, SocketConfig, WAMediaUpload, WAMessage, WAMessageKey } from '../Types/index.js';
import type { PaymentInviteOptions, RequestPaymentOptions, SendPaymentOptions } from '../Types/Payment.js';
import type { SpamReportOptions, SpamReportResult, SpamReportTargetResult } from '../Types/Report.js';
import type { StickerPack } from '../Types/StickerPack.js';
import type { SetUsernameOptions, UsernameSource } from '../Types/Username.js';
import { type MediaDownloadOptions, MessageRetryManager } from '../Utils/index.js';
import { type BinaryNode, type BinaryNodeAttributes, type JidWithDevice } from '../WABinary/index.js';
import { USyncQuery } from '../WAUSync/index.js';
import { type ChannelScheduleFetchOptions, type ChannelScheduleOptions } from './channelSchedule.js';
import { type ChannelStatusContent, type ChannelStatusFetchOptions, type ChannelStatusOptions, type NewsletterStatusSent, type ChannelStatusResponsesOptions } from './channelStatus.js';
import { type SendGroupHistoryOptions } from './groupHistory.js';
import { type NewsletterDirectoryListOptions, type NewsletterDirectorySearchOptions } from './newsletterDirectory.js';
import { type UsernameQueryIds } from './username.js';
/**
 * Add close-friends audience metadata to any content, so the status is only
 * shared with the listed JIDs. Existing contextInfo (mentions etc.) is kept.
 * Exported for testing; the socket wrapper is sendCloseFriendsStatus.
 */
export declare const closeFriendsStatusContent: (content: AnyMessageContent) => AnyMessageContent;
/**
 * Receipt key used to mark a status as viewed: read as someone else's message
 * (fromMe: false) with the status author as participant.
 * Exported for testing; the socket wrapper is markStatusViewed.
 */
export declare const buildStatusViewKey: (key: WAMessageKey, participant: string | undefined) => WAMessageKey;
/**
 * Whether a device JID is one of our own devices. A LID device is compared with
 * our LID and any other device with our PN: areJidsSameUser compares only the
 * user part, and a PN can share its digits with our LID.
 */
export declare const isOwnDeviceJid: (jid: string, meId: string, meLid: string | undefined) => boolean;
/**
 * Stanza addressing for a resend to a single device (a retry). A resend to one
 * of our own devices must name the chat as `recipient`; that device is
 * addressed by LID as well as by PN.
 */
export declare const buildRetryResendAddressing: (destinationJid: string, participantJid: string, meId: string, meLid: string | undefined) => BinaryNodeAttributes;
export type PendingNewsletterAck = {
    mutation: boolean;
    result: Promise<BinaryNode | Boom>;
    finish: (ack?: BinaryNode | Boom) => void;
    cancelExpiry?: () => void;
    /** Callers currently waiting for this ACK. Retention does not end the entry while one is waiting. */
    waiters?: number;
    /** Retention ran out while someone was waiting; the last waiter to leave ends the entry. */
    expired?: boolean;
};
export declare const newsletterAckKey: (jid: string, id: string) => string;
export declare const messageAckKey: (jid: string, id: string) => string;
export declare const makeMessagesSocket: (config: SocketConfig, pendingMessageAcks?: Map<string, PendingNewsletterAck>, newsletterServerIds?: LRUCache<string, string>) => {
    user: any;
    status: any;
    userDevicesCache: import("../index.js").PossiblyExtendedCacheStore | NodeCache<JidWithDevice[]>;
    devicesMutex: {
        mutex<T>(code: () => Promise<T> | T): Promise<T>;
    };
    issuePrivacyTokens: (jids: string[], timestamp?: number) => Promise<any>;
    assertSessions: (jids: string[], force?: boolean) => Promise<boolean>;
    relayMessage: (jid: string, message: proto.IMessage, options: MessageRelayOptions) => Promise<string>;
    resetGroupSenderKeyMemory: (jid: string) => Promise<void>;
    downloadMediaMessage: <Type extends "buffer" | "stream">(message: WAMessage, type: Type, options: MediaDownloadOptions, ctx?: {
        reuploadRequest: (msg: WAMessage) => Promise<WAMessage>;
        logger: import("../Utils/logger.js").ILogger;
    } | undefined) => Promise<Type extends "buffer" ? Buffer<ArrayBufferLike> : import("stream").Transform>;
    downloadContentFromMessage: ({ mediaKey, directPath, url }: import("../index.js").DownloadableMessage, type: import("../index.js").MediaType, opts?: MediaDownloadOptions) => Promise<import("stream").Transform>;
    reportSpam: {
        (messages: WAMessage[], options?: SpamReportOptions): Promise<SpamReportResult[]>;
        (jid: string, options?: SpamReportOptions): Promise<SpamReportTargetResult>;
    };
    reportContact: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    reportGroup: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    reportStatus: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    reportNewsletter: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    reportChannelStatus: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    reportEvent: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    reportAndBlock: (jid: string, messages: WAMessage[], options?: SpamReportOptions) => Promise<SpamReportResult[]>;
    SPAM_FLOWS: {
        readonly CHAT: "chat";
        readonly MESSAGE_MENU: "message_menu";
        readonly OVERFLOW_MENU: "overflow_menu_report";
        readonly ACCOUNT_INFO: "account_info_report";
        readonly ONE_TO_ONE_SPAM_BANNER: "1_1_spam_banner_report";
        readonly GROUP_INFO: "group_info_report";
        readonly GROUP_SPAM_BANNER: "group_spam_banner_report";
        readonly STATUS_POST: "status_post_report";
        readonly NEWSLETTER_INFO: "newsletter_info_report";
        readonly WAMO_CHANNEL: "wamo_channel_report";
        readonly CHANNEL_STATUS: "channel_status_report";
        readonly EVENT_INFO: "event_info_report";
        readonly EVENT_HOME: "event_home_report";
        readonly ACCOUNT_INFO_REPORT_AS_GUEST_USER: "account_info_report_as_guest_user";
        readonly ALBUM_MEDIA_MENU_REPORT: "album_media_menu_report";
        readonly CALL_DETAIL_OVERFLOW_REPORT: "call_detail_overflow_report";
        readonly CALL_DETAIL_SAFETY_TOOLS_REPORT: "call_detail_safety_tools_report";
        readonly CALL_SPAM_DIALOG_REPORT: "call_spam_dialog_report";
        readonly CHAT_FMX_CARD_REPORT_AS_GUEST_USER: "chat_fmx_card_report_as_guest_user";
        readonly CHAT_FMX_CARD_SAFETY_TOOLS_REPORT: "chat_fmx_card_safety_tools_report";
        readonly CHAT_FMX_CARD_SAFETY_TOOLS_REPORT_SUSPICIOUS: "chat_fmx_card_safety_tools_report_suspicious";
        readonly CHAT_LIST_SWIPE_DELETE_REPORT_UPSELL: "chat_list_swipe_delete_report_upsell";
        readonly CHAT_THEME_SCREEN_OVERFLOW_MENU_REPORT: "chat_theme_screen_overflow_menu_report";
        readonly DEPENDANT_CHAT_REQUEST_BANNER_DECLINE_REPORT_UPSELL: "dependant_chat_request_banner_decline_report_upsell";
        readonly EXTENSION_MENU_REPORT: "extension_menu_report";
        readonly GROUP_CHATLIST_LEAVE_REPORT_UPSELL: "group_chatlist_leave_report_upsell";
        readonly GROUP_CHATLIST_SWIPE_LEAVE_REPORT_UPSELL: "group_chatlist_swipe_leave_report_upsell";
        readonly GROUP_INFO_LEAVE_REPORT_UPSELL: "group_info_leave_report_upsell";
        readonly GROUP_OVERFLOW_MENU_LEAVE_REPORT_UPSELL: "group_overflow_menu_leave_report_upsell";
        readonly GUEST_CALL_PARTICIPANT_REPORT: "guest_call_participant_report";
        readonly GUEST_CALL_REPORT: "guest_call_report";
        readonly IAB_MENU_REPORT: "iab_menu_report";
        readonly LEFT_GROUP_SPAM_BANNER_REPORT: "left_group_spam_banner_report";
        readonly NEWSLETTER_QUESTION_RESPONSE_REPORT: "newsletter_question_response_report";
        readonly OVERFLOW_MENU_COMMUNITY_REPORT: "overflow_menu_community_report";
        readonly PAYMENT_TRANSACTION_REPORT: "payment_transaction_report";
        readonly USER_INITIATED_CHAT_FMX_CARD_SAFETY_TOOLS_REPORT: "user_initiated_chat_fmx_card_safety_tools_report";
        readonly USER_INITIATED_CHAT_SUSPICIOUS_BANNER_SAFETY_TOOLS_REPORT: "user_initiated_chat_suspicious_banner_safety_tools_report";
        readonly ACCOUNT_INFO_SCREEN: "account_info";
        readonly GROUP_INFO_SCREEN: "group_info";
        readonly OVERFLOW_MENU_SCREEN: "overflow_menu";
        readonly CALL_LOG: "call_log";
        readonly MEDIA_VIEWER: "media_viewer";
        readonly COMMUNITY_HOME: "community_home";
        readonly ENT_CLIENT: "ent_client";
        readonly FRX: "frx";
        readonly STATUS_QUESTION_ANSWER: "status_question_answer";
        readonly VIEW_ONCE_VIEWER: "view_once_viewer";
        readonly COMMENT_ACTIONS_BOTTOM_SHEET: "comment_actions_bottom_sheet";
        readonly Chat: "chat";
        readonly MessageMenu: "message_menu";
        readonly OverflowMenuReport: "overflow_menu_report";
        readonly AccountInfoReport: "account_info_report";
        readonly ContactInfo: "account_info_report";
        readonly ChatInfoReport: "account_info_report";
        readonly OneToOneSpamBannerReport: "1_1_spam_banner_report";
        readonly GroupInfoReport: "group_info_report";
        readonly GroupSpamBannerReport: "group_spam_banner_report";
        readonly StatusPostReport: "status_post_report";
        readonly StatusReport: "status_post_report";
        readonly NewsletterInfoReport: "newsletter_info_report";
        readonly WamoChannelReport: "wamo_channel_report";
        readonly ChannelStatusReport: "channel_status_report";
        readonly EventInfoReport: "event_info_report";
        readonly EventHomeReport: "event_home_report";
    };
    SPAM_REPORT_REASONS: {
        readonly NO_LONGER_INTERESTED: 1;
        readonly NO_SIGN_UP: 2;
        readonly SPAM: 3;
        readonly OFFENSIVE_MESSAGES: 4;
        readonly OTP_DID_NOT_REQUEST: 5;
        readonly SCAM_OR_FRAUD: 6;
    };
    requestPayment: (jid: string, options: RequestPaymentOptions) => Promise<import("../index.js").PaymentResult>;
    sendPayment: (jid: string, options: SendPaymentOptions) => Promise<import("../index.js").PaymentResult>;
    declinePaymentRequest: (jid: string, key: WAMessageKey) => Promise<import("../index.js").PaymentResult>;
    cancelPaymentRequest: (jid: string, key: WAMessageKey) => Promise<import("../index.js").PaymentResult>;
    sendPaymentInvite: (jid: string, options?: PaymentInviteOptions) => Promise<import("../index.js").PaymentResult>;
    sendGroupHistory: (jid: string, receivers: string[], messages: proto.IWebMessageInfo[], options?: SendGroupHistoryOptions) => Promise<SendGroupHistoryResult>;
    sendChannelStatus: (jid: string, content: AnyMessageContent, options?: ChannelStatusOptions) => Promise<import("./channelStatus.js").ChannelStatusSent>;
    newsletterSendStatus: (jid: string, content: ChannelStatusContent, options?: ChannelStatusOptions) => Promise<NewsletterStatusSent>;
    newsletterReactStatus: (jid: string, serverId: string, reaction: string | null) => Promise<void>;
    newsletterRevokeStatus: (jid: string, statusId: string) => Promise<BinaryNode>;
    newsletterFetchStatus: (jid: string, options: ChannelStatusFetchOptions) => Promise<import("./channelStatus.js").ChannelStatusFetchResult>;
    newsletterFetchStatusResponses: (jid: string, serverId: string, options: ChannelStatusResponsesOptions) => Promise<import("./channelStatus.js").ChannelStatusResponsesResult>;
    newsletterSendStatusViewReceipt: (jid: string, receiptStanzaId: string, sortId: number) => Promise<void>;
    newsletterScheduleChannelPost: (jid: string, content: AnyMessageContent, publishAtMs: number, options?: ChannelScheduleOptions) => Promise<import("./channelSchedule.js").ChannelScheduledPost>;
    newsletterRescheduleChannelPost: (jid: string, clientId: string, content: AnyMessageContent, publishAtMs: number, options?: ChannelScheduleOptions) => Promise<import("./channelSchedule.js").ChannelScheduledPost>;
    newsletterSendChannelPostNow: (jid: string, clientId: string, content: AnyMessageContent, options?: ChannelScheduleOptions) => Promise<import("./channelSchedule.js").ChannelScheduledPost>;
    newsletterCancelChannelPost: (jid: string, clientId: string) => Promise<BinaryNode>;
    newsletterFetchChannelScheduledPosts: (jid: string, options: ChannelScheduleFetchOptions) => Promise<import("./channelSchedule.js").ChannelScheduleFetchResult>;
    newsletterDirectorySearch: (searchText: string, options?: NewsletterDirectorySearchOptions) => Promise<import("./newsletterDirectory.js").NewsletterDirectoryResult>;
    newsletterDirectoryList: (options?: NewsletterDirectoryListOptions) => Promise<import("./newsletterDirectory.js").NewsletterDirectoryResult>;
    sendGroupStatus: (jid: string, content: AnyMessageContent, options?: {}) => Promise<WAMessage>;
    sendStickerPack: (jid: string, pack: StickerPack) => Promise<import("../index.js").StickerPackResult>;
    checkUsername: (username: string, includeSuggestions?: boolean, sessionId?: string) => Promise<import("../index.js").UsernameCheckResult>;
    checkUsernameMulti: (usernames: string[]) => Promise<unknown>;
    setUsername: (username: string, options?: SetUsernameOptions) => Promise<unknown>;
    deleteUsername: () => Promise<unknown>;
    getMyUsername: () => Promise<string | null>;
    getUsernameRecommendations: (source?: UsernameSource | null) => Promise<unknown>;
    setUsernamePin: (pin: string | null) => Promise<unknown>;
    findUserByUsername: (username: string, pin?: string) => Promise<import("../index.js").UsernameUser | null>;
    fetchContactUsernames: (...jids: string[]) => Promise<import("../index.js").USyncQueryResultList[]>;
    setUsernameQueryIds: (ids: Partial<UsernameQueryIds>) => {
        CHECK: string;
        CHECK_MULTI: string;
        SET: string;
        GET: string;
        GET_RECOMMENDATIONS: string;
        PIN_SET: string;
    };
    USERNAME_QUERY_IDS: {
        CHECK: string;
        CHECK_MULTI: string;
        SET: string;
        GET: string;
        GET_RECOMMENDATIONS: string;
        PIN_SET: string;
    };
    USERNAME_CHECK_RESULT: {
        readonly SUCCESS: "SUCCESS";
        readonly INVALID: "INVALID";
    };
    USERNAME_SOURCE: {
        readonly FB: "FB";
        readonly IG: "IG";
        readonly USER_INPUT: "USER_INPUT";
        readonly SUGGESTION: "SUGGESTION";
    };
    sendReceipt: (jid: string, participant: string | undefined, messageIds: string[], type: MessageReceiptType, receiptClass?: "status") => Promise<void>;
    sendReceipts: (keys: WAMessageKey[], type: MessageReceiptType) => Promise<void>;
    readMessages: (keys: WAMessageKey[]) => Promise<void>;
    refreshMediaConn: any;
    getMediaHost: () => string;
    waUploadToServer: import("../index.js").WAMediaUploadFunction;
    getPNForLID: (lid: string) => Promise<string | null>;
    getPNsForLIDs: (lids: string[]) => Promise<import("../index.js").LIDMapping[] | null>;
    getLIDForPN: (pn: string) => Promise<string | null>;
    getLIDsForPNs: (pns: string[]) => Promise<import("../index.js").LIDMapping[] | null>;
    fetchPrivacySettings: (force?: boolean) => Promise<{
        [_: string]: string;
    }>;
    sendPeerDataOperationMessage: (pdoMessage: proto.Message.IPeerDataOperationRequestMessage) => Promise<string>;
    requestAppStateSyncKey: (keyIds: string[]) => Promise<string>;
    createParticipantNodes: (recipientJids: string[], message: proto.IMessage, extraAttrs?: BinaryNode["attrs"], dsmMessage?: proto.IMessage, optional?: boolean) => Promise<{
        nodes: BinaryNode[];
        shouldIncludeDeviceIdentity: boolean;
    }>;
    getUSyncDevices: (jids: string[], useCache: boolean, ignoreZeroDevices: boolean) => Promise<(JidWithDevice & {
        jid: string;
    })[]>;
    messageRetryManager: MessageRetryManager | null;
    messageSecretStore: any;
    updateMemberLabel: (jid: string, memberLabel: string) => Promise<string>;
    updateMediaMessage: (message: WAMessage) => Promise<WAMessage>;
    /**
     * Send a sticker as a reply to a message. WhatsApp's native reaction
     * payload only accepts text, so this is a quoted sticker reply rather
     * than a sticker displayed in the native reaction row.
     */
    sendStickerReaction(jid: string, target: WAMessage, sticker: WAMediaUpload, options?: MiscMessageGenerationOptions): Promise<WAMessage | undefined>;
    sendCloseFriendsStatus(content: AnyMessageContent, closeFriendJids: string[], options?: MiscMessageGenerationOptions): Promise<WAMessage | undefined>;
    /**
     * Mark a status as viewed. `key` is the status message key — group statuses
     * carry the group JID, personal ones 'status@broadcast'. `participant` is the
     * status author and defaults to your own JID.
     */
    markStatusViewed(key: WAMessageKey, participant?: string): Promise<void>;
    /**
     * React to a status (group or personal). `jid` is the group JID, or
     * 'status@broadcast' for a personal status — pass `statusJidList` there,
     * since the reaction is fanned out to that list.
     */
    reactToStatus(jid: string, key: WAMessageKey, emoji: string, statusJidList?: string[]): Promise<WAMessage | undefined>;
    sendPersonalStatus(content: AnyMessageContent, options?: MiscMessageGenerationOptions): Promise<WAMessage | undefined>;
    pinMessage(jid: string, key: WAMessageKey, duration?: 86400 | 604800 | 2592000): Promise<WAMessage | undefined>;
    unpinMessage(jid: string, key: WAMessageKey): Promise<WAMessage | undefined>;
    sendPollVote(jid: string, pollCreationMessageKey: WAMessageKey, options: string | string[], pollInfo: {
        messageSecret: Uint8Array;
        creatorJid?: string;
    }): Promise<WAMessage | undefined>;
    newsletterSendPollVote: (jid: string, parentServerId: string | number, options: string | string[]) => Promise<{
        id: string;
    }>;
    sendMessage: (jid: string, content: AnyMessageContent, options?: MiscMessageGenerationOptions) => Promise<WAMessage | undefined>;
    newsletterCreate: (name: string, description?: string) => Promise<import("../index.js").NewsletterMetadata>;
    newsletterUpdate: (jid: string, updates: import("../index.js").NewsletterUpdate) => Promise<unknown>;
    newsletterSubscribers: (jid: string) => Promise<{
        subscribers: number;
    }>;
    newsletterMetadata: (type: "invite" | "jid", key: string) => Promise<import("../index.js").NewsletterMetadata | null>;
    newsletterFollow: (jid: string) => Promise<unknown>;
    newsletterUnfollow: (jid: string) => Promise<unknown>;
    newsletterMute: (jid: string) => Promise<unknown>;
    newsletterUnmute: (jid: string) => Promise<unknown>;
    newsletterUpdateName: (jid: string, name: string) => Promise<unknown>;
    newsletterUpdateDescription: (jid: string, description: string) => Promise<unknown>;
    newsletterUpdatePicture: (jid: string, content: WAMediaUpload) => Promise<unknown>;
    newsletterRemovePicture: (jid: string) => Promise<unknown>;
    newsletterReactMessage: (jid: string, serverId: string, reaction?: string) => Promise<void>;
    newsletterFetchMessages: (jid: string, count: number, since: number, after: number) => Promise<any>;
    subscribeNewsletterUpdates: (jid: string) => Promise<{
        duration: string;
    } | null>;
    newsletterAdminCount: (jid: string) => Promise<number>;
    newsletterChangeOwner: (jid: string, newOwnerJid: string) => Promise<void>;
    newsletterDemote: (jid: string, userJid: string) => Promise<void>;
    newsletterDelete: (jid: string) => Promise<void>;
    groupMetadata: (jid: string) => Promise<import("../index.js").GroupMetadata>;
    groupCreate: (subject: string, participants: string[]) => Promise<import("../index.js").GroupMetadata>;
    groupLeave: (id: string) => Promise<void>;
    groupUpdateSubject: (jid: string, subject: string) => Promise<void>;
    groupRequestParticipantsList: (jid: string) => Promise<{
        [key: string]: string;
    }[]>;
    groupRequestParticipantsUpdate: (jid: string, participants: string[], action: "approve" | "reject") => Promise<{
        status: string;
        jid: string | undefined;
    }[]>;
    groupParticipantsUpdate: (jid: string, participants: string[], action: import("../index.js").ParticipantAction) => Promise<{
        status: string;
        jid: string | undefined;
        content: BinaryNode;
    }[]>;
    groupUpdateDescription: (jid: string, description?: string) => Promise<void>;
    groupInviteCode: (jid: string) => Promise<string | undefined>;
    groupRevokeInvite: (jid: string) => Promise<string | undefined>;
    groupAcceptInvite: (code: string) => Promise<string | undefined>;
    groupRevokeInviteV4: (groupJid: string, invitedJid: string) => Promise<boolean>;
    groupAcceptInviteV4: (key: string | WAMessageKey, inviteMessage: proto.Message.IGroupInviteMessage) => Promise<any>;
    groupGetInviteInfo: (code: string) => Promise<import("../index.js").GroupMetadata>;
    groupToggleEphemeral: (jid: string, ephemeralExpiration: number) => Promise<void>;
    groupSettingUpdate: (jid: string, setting: "announcement" | "not_announcement" | "locked" | "unlocked") => Promise<void>;
    groupMemberAddMode: (jid: string, mode: "admin_add" | "all_member_add") => Promise<void>;
    groupJoinApprovalMode: (jid: string, mode: "on" | "off") => Promise<void>;
    groupFetchAllParticipating: () => Promise<{
        [_: string]: import("../index.js").GroupMetadata;
    }>;
    serverProps: {
        privacyTokenOn1to1: boolean;
        profilePicPrivacyToken: boolean;
        lidTrustedTokenIssueToLid: boolean;
    };
    createCallLink: (type: "audio" | "video", event?: {
        startTime: number;
    }, timeoutMs?: number) => Promise<string | undefined>;
    getBotListV2: () => Promise<import("../index.js").BotListInfo[]>;
    messageMutex: import("../Utils/make-mutex.js").KeyedMutex;
    receiptMutex: {
        mutex<T>(code: () => Promise<T> | T): Promise<T>;
    };
    appStatePatchMutex: {
        mutex<T>(code: () => Promise<T> | T): Promise<T>;
    };
    notificationMutex: {
        mutex<T>(code: () => Promise<T> | T): Promise<T>;
    };
    upsertMessage: (msg: WAMessage, type: import("../index.js").MessageUpsertType) => Promise<void>;
    appPatch: (patchCreate: import("../index.js").WAPatchCreate) => Promise<void>;
    sendPresenceUpdate: (type: import("../index.js").WAPresence, toJid?: string) => Promise<void>;
    presenceSubscribe: (toJid: string) => Promise<void>;
    profilePictureUrl: (jid: string, type?: "preview" | "image", timeoutMs?: number) => Promise<string | undefined>;
    fetchBlocklist: () => Promise<(string | undefined)[]>;
    fetchStatus: (...jids: string[]) => Promise<import("../index.js").USyncQueryResultList[] | undefined>;
    fetchDisappearingDuration: (...jids: string[]) => Promise<import("../index.js").USyncQueryResultList[] | undefined>;
    updateProfilePicture: (jid: string, content: WAMediaUpload, dimensions?: {
        width: number;
        height: number;
    }) => Promise<void>;
    removeProfilePicture: (jid: string) => Promise<void>;
    updateProfileStatus: (status: string) => Promise<void>;
    updateProfileName: (name: string) => Promise<void>;
    updateBlockStatus: (jid: string, action: "block" | "unblock") => Promise<void>;
    updateDisableLinkPreviewsPrivacy: (isPreviewsDisabled: boolean) => Promise<void>;
    updateCallPrivacy: (value: import("../index.js").WAPrivacyCallValue) => Promise<void>;
    updateMessagesPrivacy: (value: import("../index.js").WAPrivacyMessagesValue) => Promise<void>;
    updatePrivacySettings: (settings: import("../index.js").PrivacySettingsUpdate) => Promise<void>;
    updateStatusDistributionMode: (mode: proto.SyncActionValue.StatusPrivacyAction.StatusDistributionMode, userJids?: string[]) => Promise<void>;
    updateLastSeenPrivacy: (value: import("../index.js").WAPrivacyValue) => Promise<void>;
    updateOnlinePrivacy: (value: import("../index.js").WAPrivacyOnlineValue) => Promise<void>;
    updateProfilePicturePrivacy: (value: import("../index.js").WAPrivacyValue) => Promise<void>;
    updateStatusPrivacy: (value: import("../index.js").WAPrivacyValue) => Promise<void>;
    updateReadReceiptsPrivacy: (value: import("../index.js").WAReadReceiptsValue) => Promise<void>;
    updateGroupsAddPrivacy: (value: import("../index.js").WAPrivacyGroupAddValue) => Promise<void>;
    updateDefaultDisappearingMode: (duration: number) => Promise<void>;
    getBusinessProfile: (jid: string) => Promise<import("../index.js").WABusinessProfile | void>;
    resyncAppState: (collections: readonly ("critical_unblock_low" | "regular_high" | "regular_low" | "critical_block" | "regular")[], isInitialSync: boolean) => Promise<void>;
    chatModify: (mod: import("../index.js").ChatModification, jid: string) => Promise<void>;
    pinChat: (jid: string, pin?: boolean) => Promise<void>;
    cleanDirtyBits: (type: "account_sync" | "groups", fromTimestamp?: number | string) => Promise<void>;
    addOrEditContact: (jid: string, contact: proto.SyncActionValue.IContactAction) => Promise<void>;
    removeContact: (jid: string) => Promise<void>;
    placeholderResendCache: import("../index.js").CacheStore;
    addLabel: (jid: string, labels: import("../Types/Label.js").LabelActionBody) => Promise<void>;
    addChatLabel: (jid: string, labelId: string) => Promise<void>;
    removeChatLabel: (jid: string, labelId: string) => Promise<void>;
    addMessageLabel: (jid: string, messageId: string, labelId: string) => Promise<void>;
    removeMessageLabel: (jid: string, messageId: string, labelId: string) => Promise<void>;
    star: (jid: string, messages: {
        id: string;
        fromMe?: boolean;
    }[], star: boolean) => Promise<void>;
    addOrEditQuickReply: (quickReply: import("../Types/Bussines.js").QuickReplyAction) => Promise<void>;
    removeQuickReply: (timestamp: string) => Promise<void>;
    connect: () => Promise<void>;
    disconnect: (error?: Error) => Promise<void>;
    registerConnectionEndHandler: (handler: (error: Error | undefined) => void | Promise<void>) => void;
    getStatus: () => import("../index.js").SocketStatus;
    destroy: () => Promise<void>;
    type: "md";
    ws: import("./Client/index.js").WebSocketClient;
    ev: import("../index.js").BaileysEventEmitter & {
        process(handler: (events: Partial<import("../index.js").BaileysEventMap>) => void | Promise<void>): () => void;
        buffer(): void;
        createBufferedFunction<A extends any[], T>(work: (...args: A) => Promise<T>): (...args: A) => Promise<T>;
        flush(): boolean;
        isBuffering(): boolean;
        destroy(): void;
    };
    authState: {
        creds: import("../index.js").AuthenticationCreds;
        keys: import("../index.js").SignalKeyStoreWithTransaction;
    };
    signalRepository: import("../index.js").SignalRepositoryWithLIDStore;
    generateMessageTag: () => string;
    query: (node: BinaryNode, timeoutMs?: number) => Promise<any>;
    waitForMessage: <T>(msgId: string, timeoutMs?: number | undefined) => Promise<T>;
    waitForSocketOpen: () => Promise<void>;
    sendRawMessage: (data: Uint8Array | Buffer) => Promise<void>;
    sendNode: (frame: BinaryNode) => Promise<void>;
    logout: (msg?: string) => Promise<void>;
    end: (error: Error | undefined) => Promise<void>;
    registerSocketEndHandler: (handler: (error: Error | undefined) => void | Promise<void>) => void;
    onUnexpectedError: (err: Error | Boom, msg: string) => void;
    uploadPreKeys: (count?: number) => Promise<void>;
    uploadPreKeysToServerIfRequired: () => Promise<void>;
    digestKeyBundle: () => Promise<void>;
    rotateSignedPreKey: () => Promise<void>;
    requestPairingCode: (phoneNumber: string, customPairingCode?: string) => Promise<string>;
    updateServerTimeOffset: ({ attrs }: BinaryNode) => void;
    sendUnifiedSession: () => Promise<void>;
    wamBuffer: import("../index.js").BinaryInfo;
    waitForConnectionUpdate: (check: (u: Partial<import("../index.js").ConnectionState>) => Promise<boolean | undefined>, timeoutMs?: number) => Promise<void>;
    sendWAMBuffer: (wamBuffer: Buffer) => Promise<any>;
    executeUSyncQuery: (usyncQuery: USyncQuery) => Promise<import("../index.js").USyncQueryResult | undefined>;
    onWhatsApp: (...phoneNumber: string[]) => Promise<{
        jid: string;
        exists: boolean;
    }[] | undefined>;
    fetchAccountReachoutTimelock: () => Promise<import("../index.js").ReachoutTimelockState>;
    fetchNewChatMessageCap: () => Promise<import("../index.js").NewChatMessageCapInfo>;
};
//# sourceMappingURL=messages-send.d.ts.map