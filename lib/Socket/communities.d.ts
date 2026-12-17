import { proto } from '../../WAProto/index.js';
import { type GroupMetadata, type ParticipantAction, type SocketConfig, type WAMessageKey } from '../Types/index.js';
import { type BinaryNode } from '../WABinary/index.js';
export declare const makeCommunitiesSocket: (config: SocketConfig) => {
    user: any;
    status: any;
    communityMetadata: (jid: string) => Promise<GroupMetadata>;
    communityCreate: (subject: string, body: string) => Promise<GroupMetadata | null>;
    communityCreateGroup: (subject: string, participants: string[], parentCommunityJid: string) => Promise<GroupMetadata | null>;
    communityLeave: (id: string) => Promise<void>;
    communityUpdateSubject: (jid: string, subject: string) => Promise<void>;
    communityLinkGroup: (groupJid: string, parentCommunityJid: string) => Promise<void>;
    communityUnlinkGroup: (groupJid: string, parentCommunityJid: string) => Promise<void>;
    communityFetchLinkedGroups: (jid: string) => Promise<{
        communityJid: string;
        isCommunity: boolean;
        linkedGroups: {
            id: string | undefined;
            subject: string;
            creation: number | undefined;
            owner: string | undefined;
            size: number | undefined;
        }[];
    }>;
    communityRequestParticipantsList: (jid: string) => Promise<{
        [key: string]: string;
    }[]>;
    communityRequestParticipantsUpdate: (jid: string, participants: string[], action: "approve" | "reject") => Promise<{
        status: string;
        jid: string | undefined;
    }[]>;
    communityParticipantsUpdate: (jid: string, participants: string[], action: ParticipantAction) => Promise<{
        status: string;
        jid: string | undefined;
        content: BinaryNode;
    }[]>;
    communityUpdateDescription: (jid: string, description?: string) => Promise<void>;
    communityInviteCode: (jid: string) => Promise<string | undefined>;
    communityRevokeInvite: (jid: string) => Promise<string | undefined>;
    communityAcceptInvite: (code: string) => Promise<string | undefined>;
    /**
     * revoke a v4 invite for someone
     * @param communityJid community jid
     * @param invitedJid jid of person you invited
     * @returns true if successful
     */
    communityRevokeInviteV4: (communityJid: string, invitedJid: string) => Promise<boolean>;
    /**
     * accept a CommunityInviteMessage
     * @param key the key of the invite message, or optionally only provide the jid of the person who sent the invite
     * @param inviteMessage the message to accept
     */
    communityAcceptInviteV4: (key: string | WAMessageKey, inviteMessage: proto.Message.IGroupInviteMessage) => Promise<any>;
    communityGetInviteInfo: (code: string) => Promise<GroupMetadata>;
    communityToggleEphemeral: (jid: string, ephemeralExpiration: number) => Promise<void>;
    communitySettingUpdate: (jid: string, setting: "announcement" | "not_announcement" | "locked" | "unlocked") => Promise<void>;
    communityMemberAddMode: (jid: string, mode: "admin_add" | "all_member_add") => Promise<void>;
    communityJoinApprovalMode: (jid: string, mode: "on" | "off") => Promise<void>;
    communityFetchAllParticipating: () => Promise<{
        [_: string]: GroupMetadata;
    }>;
    logger: import("../Utils/logger.js").ILogger;
    getOrderDetails: (orderId: string, tokenBase64: string) => Promise<import("../Types/index.js").OrderDetails>;
    getCatalog: ({ jid, limit, cursor }: import("../Types/index.js").GetCatalogOptions) => Promise<{
        products: import("../Types/index.js").Product[];
        nextPageCursor: string | undefined;
    }>;
    getCollections: (jid?: string, limit?: number) => Promise<{
        collections: import("../Types/index.js").CatalogCollection[];
    }>;
    productCreate: (create: import("../Types/index.js").ProductCreate) => Promise<import("../Types/index.js").Product>;
    productDelete: (productIds: string[]) => Promise<{
        deleted: number;
    }>;
    productUpdate: (productId: string, update: import("../Types/index.js").ProductUpdate) => Promise<import("../Types/index.js").Product>;
    updateBussinesProfile: (args: import("../Types/Bussines.js").UpdateBussinesProfileProps) => Promise<any>;
    updateCoverPhoto: (photo: import("../Types/index.js").WAMediaUpload) => Promise<number>;
    removeCoverPhoto: (id: string) => Promise<any>;
    sendArticleCard: (jid: string, card: import("../Types/index.js").ArticleCardOptions) => Promise<import("../Types/index.js").WAMessage | undefined>;
    sendMessageAck: (node: BinaryNode, errorCode?: number) => Promise<void>;
    sendRetryRequest: (node: BinaryNode, forceIncludeKeys?: boolean, statusSessionMode?: 0 | 2 | 1 | 3 | undefined, decodedStatusKind?: import("../Types/index.js").WAMessage["statusKind"]) => Promise<void>;
    rejectCall: (callId: string, callFrom: string) => Promise<void>;
    fetchMessageHistory: (count: number, oldestMsgKey: WAMessageKey, oldestMsgTimestamp: number | import("long").default) => Promise<string>;
    requestPlaceholderResend: (messageKey: WAMessageKey, msgData?: Partial<import("../Types/index.js").WAMessage>) => Promise<string | undefined>;
    messageRetryManager: import("../Utils/index.js").MessageRetryManager | null;
    userDevicesCache: import("../Types/index.js").PossiblyExtendedCacheStore | import("@cacheable/node-cache").NodeCache<import("../WABinary/index.js").JidWithDevice[]>;
    devicesMutex: {
        mutex<T>(code: () => Promise<T> | T): Promise<T>;
    };
    issuePrivacyTokens: (jids: string[], timestamp?: number) => Promise<any>;
    assertSessions: (jids: string[], force?: boolean) => Promise<boolean>;
    relayMessage: (jid: string, message: proto.IMessage, options: import("../Types/index.js").MessageRelayOptions) => Promise<string>;
    resetGroupSenderKeyMemory: (jid: string) => Promise<void>;
    downloadMediaMessage: <Type extends "buffer" | "stream">(message: import("../Types/index.js").WAMessage, type: Type, options: import("../Utils/index.js").MediaDownloadOptions, ctx?: {
        reuploadRequest: (msg: import("../Types/index.js").WAMessage) => Promise<import("../Types/index.js").WAMessage>;
        logger: import("../Utils/logger.js").ILogger;
    } | undefined) => Promise<Type extends "buffer" ? Buffer<ArrayBufferLike> : import("stream").Transform>;
    downloadContentFromMessage: ({ mediaKey, directPath, url }: import("../Types/index.js").DownloadableMessage, type: import("../index.js").MediaType, opts?: import("../Utils/index.js").MediaDownloadOptions) => Promise<import("stream").Transform>;
    reportSpam: {
        (messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions): Promise<import("../Types/index.js").SpamReportResult[]>;
        (jid: string, options?: import("../Types/index.js").SpamReportOptions): Promise<import("../Types/index.js").SpamReportTargetResult>;
    };
    reportContact: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
    reportGroup: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
    reportStatus: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
    reportNewsletter: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
    reportChannelStatus: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
    reportEvent: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
    reportAndBlock: (jid: string, messages: import("../Types/index.js").WAMessage[], options?: import("../Types/index.js").SpamReportOptions) => Promise<import("../Types/index.js").SpamReportResult[]>;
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
    requestPayment: (jid: string, options: import("../Types/index.js").RequestPaymentOptions) => Promise<import("../Types/index.js").PaymentResult>;
    sendPayment: (jid: string, options: import("../Types/index.js").SendPaymentOptions) => Promise<import("../Types/index.js").PaymentResult>;
    declinePaymentRequest: (jid: string, key: WAMessageKey) => Promise<import("../Types/index.js").PaymentResult>;
    cancelPaymentRequest: (jid: string, key: WAMessageKey) => Promise<import("../Types/index.js").PaymentResult>;
    sendPaymentInvite: (jid: string, options?: import("../Types/index.js").PaymentInviteOptions) => Promise<import("../Types/index.js").PaymentResult>;
    sendGroupHistory: (jid: string, receivers: string[], messages: proto.IWebMessageInfo[], options?: import("./groupHistory.js").SendGroupHistoryOptions) => Promise<import("./groupHistory.js").SendGroupHistoryResult>;
    sendChannelStatus: (jid: string, content: import("../Types/index.js").AnyMessageContent, options?: import("./channelStatus.js").ChannelStatusOptions) => Promise<import("./channelStatus.js").ChannelStatusSent>;
    newsletterSendStatus: (jid: string, content: import("./channelStatus.js").ChannelStatusContent, options?: import("./channelStatus.js").ChannelStatusOptions) => Promise<import("./channelStatus.js").NewsletterStatusSent>;
    newsletterReactStatus: (jid: string, serverId: string, reaction: string | null) => Promise<void>;
    newsletterRevokeStatus: (jid: string, statusId: string) => Promise<BinaryNode>;
    newsletterFetchStatus: (jid: string, options: import("./channelStatus.js").ChannelStatusFetchOptions) => Promise<import("./channelStatus.js").ChannelStatusFetchResult>;
    newsletterFetchStatusResponses: (jid: string, serverId: string, options: import("./channelStatus.js").ChannelStatusResponsesOptions) => Promise<import("./channelStatus.js").ChannelStatusResponsesResult>;
    newsletterSendStatusViewReceipt: (jid: string, receiptStanzaId: string, sortId: number) => Promise<void>;
    newsletterScheduleChannelPost: (jid: string, content: import("../Types/index.js").AnyMessageContent, publishAtMs: number, options?: import("./channelSchedule.js").ChannelScheduleOptions) => Promise<import("./channelSchedule.js").ChannelScheduledPost>;
    newsletterRescheduleChannelPost: (jid: string, clientId: string, content: import("../Types/index.js").AnyMessageContent, publishAtMs: number, options?: import("./channelSchedule.js").ChannelScheduleOptions) => Promise<import("./channelSchedule.js").ChannelScheduledPost>;
    newsletterSendChannelPostNow: (jid: string, clientId: string, content: import("../Types/index.js").AnyMessageContent, options?: import("./channelSchedule.js").ChannelScheduleOptions) => Promise<import("./channelSchedule.js").ChannelScheduledPost>;
    newsletterCancelChannelPost: (jid: string, clientId: string) => Promise<BinaryNode>;
    newsletterFetchChannelScheduledPosts: (jid: string, options: import("./channelSchedule.js").ChannelScheduleFetchOptions) => Promise<import("./channelSchedule.js").ChannelScheduleFetchResult>;
    newsletterDirectorySearch: (searchText: string, options?: import("./newsletterDirectory.js").NewsletterDirectorySearchOptions) => Promise<import("./newsletterDirectory.js").NewsletterDirectoryResult>;
    newsletterDirectoryList: (options?: import("./newsletterDirectory.js").NewsletterDirectoryListOptions) => Promise<import("./newsletterDirectory.js").NewsletterDirectoryResult>;
    sendGroupStatus: (jid: string, content: import("../Types/index.js").AnyMessageContent, options?: {}) => Promise<import("../Types/index.js").WAMessage>;
    sendStickerPack: (jid: string, pack: import("../Types/index.js").StickerPack) => Promise<import("../Types/index.js").StickerPackResult>;
    checkUsername: (username: string, includeSuggestions?: boolean, sessionId?: string) => Promise<import("../Types/index.js").UsernameCheckResult>;
    checkUsernameMulti: (usernames: string[]) => Promise<unknown>;
    setUsername: (username: string, options?: import("../Types/index.js").SetUsernameOptions) => Promise<unknown>;
    deleteUsername: () => Promise<unknown>;
    getMyUsername: () => Promise<string | null>;
    getUsernameRecommendations: (source?: import("../Types/index.js").UsernameSource | null) => Promise<unknown>;
    setUsernamePin: (pin: string | null) => Promise<unknown>;
    findUserByUsername: (username: string, pin?: string) => Promise<import("../Types/index.js").UsernameUser | null>;
    fetchContactUsernames: (...jids: string[]) => Promise<import("../index.js").USyncQueryResultList[]>;
    setUsernameQueryIds: (ids: Partial<import("./username.js").UsernameQueryIds>) => {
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
    sendReceipt: (jid: string, participant: string | undefined, messageIds: string[], type: import("../Types/index.js").MessageReceiptType, receiptClass?: "status") => Promise<void>;
    sendReceipts: (keys: WAMessageKey[], type: import("../Types/index.js").MessageReceiptType) => Promise<void>;
    readMessages: (keys: WAMessageKey[]) => Promise<void>;
    refreshMediaConn: any;
    getMediaHost: () => string;
    waUploadToServer: import("../Types/index.js").WAMediaUploadFunction;
    getPNForLID: (lid: string) => Promise<string | null>;
    getPNsForLIDs: (lids: string[]) => Promise<import("../Types/index.js").LIDMapping[] | null>;
    getLIDForPN: (pn: string) => Promise<string | null>;
    getLIDsForPNs: (pns: string[]) => Promise<import("../Types/index.js").LIDMapping[] | null>;
    fetchPrivacySettings: (force?: boolean) => Promise<{
        [_: string]: string;
    }>;
    sendPeerDataOperationMessage: (pdoMessage: proto.Message.IPeerDataOperationRequestMessage) => Promise<string>;
    requestAppStateSyncKey: (keyIds: string[]) => Promise<string>;
    createParticipantNodes: (recipientJids: string[], message: proto.IMessage, extraAttrs?: BinaryNode["attrs"], dsmMessage?: proto.IMessage, optional?: boolean) => Promise<{
        nodes: BinaryNode[];
        shouldIncludeDeviceIdentity: boolean;
    }>;
    getUSyncDevices: (jids: string[], useCache: boolean, ignoreZeroDevices: boolean) => Promise<(import("../WABinary/index.js").JidWithDevice & {
        jid: string;
    })[]>;
    messageSecretStore: any;
    updateMemberLabel: (jid: string, memberLabel: string) => Promise<string>;
    updateMediaMessage: (message: import("../Types/index.js").WAMessage) => Promise<import("../Types/index.js").WAMessage>;
    sendStickerReaction(jid: string, target: import("../Types/index.js").WAMessage, sticker: import("../Types/index.js").WAMediaUpload, options?: import("../Types/index.js").MiscMessageGenerationOptions): Promise<import("../Types/index.js").WAMessage | undefined>;
    sendCloseFriendsStatus(content: import("../Types/index.js").AnyMessageContent, closeFriendJids: string[], options?: import("../Types/index.js").MiscMessageGenerationOptions): Promise<import("../Types/index.js").WAMessage | undefined>;
    markStatusViewed(key: WAMessageKey, participant?: string): Promise<void>;
    reactToStatus(jid: string, key: WAMessageKey, emoji: string, statusJidList?: string[]): Promise<import("../Types/index.js").WAMessage | undefined>;
    sendPersonalStatus(content: import("../Types/index.js").AnyMessageContent, options?: import("../Types/index.js").MiscMessageGenerationOptions): Promise<import("../Types/index.js").WAMessage | undefined>;
    pinMessage(jid: string, key: WAMessageKey, duration?: 86400 | 604800 | 2592000): Promise<import("../Types/index.js").WAMessage | undefined>;
    unpinMessage(jid: string, key: WAMessageKey): Promise<import("../Types/index.js").WAMessage | undefined>;
    sendPollVote(jid: string, pollCreationMessageKey: WAMessageKey, options: string | string[], pollInfo: {
        messageSecret: Uint8Array;
        creatorJid?: string;
    }): Promise<import("../Types/index.js").WAMessage | undefined>;
    newsletterSendPollVote: (jid: string, parentServerId: string | number, options: string | string[]) => Promise<{
        id: string;
    }>;
    sendMessage: (jid: string, content: import("../Types/index.js").AnyMessageContent, options?: import("../Types/index.js").MiscMessageGenerationOptions) => Promise<import("../Types/index.js").WAMessage | undefined>;
    newsletterCreate: (name: string, description?: string) => Promise<import("../Types/index.js").NewsletterMetadata>;
    newsletterUpdate: (jid: string, updates: import("../Types/index.js").NewsletterUpdate) => Promise<unknown>;
    newsletterSubscribers: (jid: string) => Promise<{
        subscribers: number;
    }>;
    newsletterMetadata: (type: "invite" | "jid", key: string) => Promise<import("../Types/index.js").NewsletterMetadata | null>;
    newsletterFollow: (jid: string) => Promise<unknown>;
    newsletterUnfollow: (jid: string) => Promise<unknown>;
    newsletterMute: (jid: string) => Promise<unknown>;
    newsletterUnmute: (jid: string) => Promise<unknown>;
    newsletterUpdateName: (jid: string, name: string) => Promise<unknown>;
    newsletterUpdateDescription: (jid: string, description: string) => Promise<unknown>;
    newsletterUpdatePicture: (jid: string, content: import("../Types/index.js").WAMediaUpload) => Promise<unknown>;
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
    groupMetadata: (jid: string) => Promise<GroupMetadata>;
    groupCreate: (subject: string, participants: string[]) => Promise<GroupMetadata>;
    groupLeave: (id: string) => Promise<void>;
    groupUpdateSubject: (jid: string, subject: string) => Promise<void>;
    groupRequestParticipantsList: (jid: string) => Promise<{
        [key: string]: string;
    }[]>;
    groupRequestParticipantsUpdate: (jid: string, participants: string[], action: "approve" | "reject") => Promise<{
        status: string;
        jid: string | undefined;
    }[]>;
    groupParticipantsUpdate: (jid: string, participants: string[], action: ParticipantAction) => Promise<{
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
    groupGetInviteInfo: (code: string) => Promise<GroupMetadata>;
    groupToggleEphemeral: (jid: string, ephemeralExpiration: number) => Promise<void>;
    groupSettingUpdate: (jid: string, setting: "announcement" | "not_announcement" | "locked" | "unlocked") => Promise<void>;
    groupMemberAddMode: (jid: string, mode: "admin_add" | "all_member_add") => Promise<void>;
    groupJoinApprovalMode: (jid: string, mode: "on" | "off") => Promise<void>;
    groupFetchAllParticipating: () => Promise<{
        [_: string]: GroupMetadata;
    }>;
    serverProps: {
        privacyTokenOn1to1: boolean;
        profilePicPrivacyToken: boolean;
        lidTrustedTokenIssueToLid: boolean;
    };
    createCallLink: (type: "audio" | "video", event?: {
        startTime: number;
    }, timeoutMs?: number) => Promise<string | undefined>;
    getBotListV2: () => Promise<import("../Types/index.js").BotListInfo[]>;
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
    upsertMessage: (msg: import("../Types/index.js").WAMessage, type: import("../Types/index.js").MessageUpsertType) => Promise<void>;
    appPatch: (patchCreate: import("../Types/index.js").WAPatchCreate) => Promise<void>;
    sendPresenceUpdate: (type: import("../Types/index.js").WAPresence, toJid?: string) => Promise<void>;
    presenceSubscribe: (toJid: string) => Promise<void>;
    profilePictureUrl: (jid: string, type?: "preview" | "image", timeoutMs?: number) => Promise<string | undefined>;
    fetchBlocklist: () => Promise<(string | undefined)[]>;
    fetchStatus: (...jids: string[]) => Promise<import("../index.js").USyncQueryResultList[] | undefined>;
    fetchDisappearingDuration: (...jids: string[]) => Promise<import("../index.js").USyncQueryResultList[] | undefined>;
    updateProfilePicture: (jid: string, content: import("../Types/index.js").WAMediaUpload, dimensions?: {
        width: number;
        height: number;
    }) => Promise<void>;
    removeProfilePicture: (jid: string) => Promise<void>;
    updateProfileStatus: (status: string) => Promise<void>;
    updateProfileName: (name: string) => Promise<void>;
    updateBlockStatus: (jid: string, action: "block" | "unblock") => Promise<void>;
    updateDisableLinkPreviewsPrivacy: (isPreviewsDisabled: boolean) => Promise<void>;
    updateCallPrivacy: (value: import("../Types/index.js").WAPrivacyCallValue) => Promise<void>;
    updateMessagesPrivacy: (value: import("../Types/index.js").WAPrivacyMessagesValue) => Promise<void>;
    updatePrivacySettings: (settings: import("../Types/index.js").PrivacySettingsUpdate) => Promise<void>;
    updateStatusDistributionMode: (mode: proto.SyncActionValue.StatusPrivacyAction.StatusDistributionMode, userJids?: string[]) => Promise<void>;
    updateLastSeenPrivacy: (value: import("../Types/index.js").WAPrivacyValue) => Promise<void>;
    updateOnlinePrivacy: (value: import("../Types/index.js").WAPrivacyOnlineValue) => Promise<void>;
    updateProfilePicturePrivacy: (value: import("../Types/index.js").WAPrivacyValue) => Promise<void>;
    updateStatusPrivacy: (value: import("../Types/index.js").WAPrivacyValue) => Promise<void>;
    updateReadReceiptsPrivacy: (value: import("../Types/index.js").WAReadReceiptsValue) => Promise<void>;
    updateGroupsAddPrivacy: (value: import("../Types/index.js").WAPrivacyGroupAddValue) => Promise<void>;
    updateDefaultDisappearingMode: (duration: number) => Promise<void>;
    getBusinessProfile: (jid: string) => Promise<import("../Types/index.js").WABusinessProfile | void>;
    resyncAppState: (collections: readonly ("critical_unblock_low" | "regular_high" | "regular_low" | "critical_block" | "regular")[], isInitialSync: boolean) => Promise<void>;
    chatModify: (mod: import("../Types/index.js").ChatModification, jid: string) => Promise<void>;
    pinChat: (jid: string, pin?: boolean) => Promise<void>;
    cleanDirtyBits: (type: "account_sync" | "groups", fromTimestamp?: number | string) => Promise<void>;
    addOrEditContact: (jid: string, contact: proto.SyncActionValue.IContactAction) => Promise<void>;
    removeContact: (jid: string) => Promise<void>;
    placeholderResendCache: import("../Types/index.js").CacheStore;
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
    getStatus: () => import("../Types/index.js").SocketStatus;
    destroy: () => Promise<void>;
    type: "md";
    ws: import("./Client/websocket.js").WebSocketClient;
    ev: import("../Types/index.js").BaileysEventEmitter & {
        process(handler: (events: Partial<import("../Types/index.js").BaileysEventMap>) => void | Promise<void>): () => void;
        buffer(): void;
        createBufferedFunction<A extends any[], T>(work: (...args: A) => Promise<T>): (...args: A) => Promise<T>;
        flush(): boolean;
        isBuffering(): boolean;
        destroy(): void;
    };
    authState: {
        creds: import("../Types/index.js").AuthenticationCreds;
        keys: import("../Types/index.js").SignalKeyStoreWithTransaction;
    };
    signalRepository: import("../Types/index.js").SignalRepositoryWithLIDStore;
    generateMessageTag: () => string;
    query: (node: BinaryNode, timeoutMs?: number) => Promise<any>;
    waitForMessage: <T>(msgId: string, timeoutMs?: number | undefined) => Promise<T>;
    waitForSocketOpen: () => Promise<void>;
    sendRawMessage: (data: Uint8Array | Buffer) => Promise<void>;
    sendNode: (frame: BinaryNode) => Promise<void>;
    logout: (msg?: string) => Promise<void>;
    end: (error: Error | undefined) => Promise<void>;
    registerSocketEndHandler: (handler: (error: Error | undefined) => void | Promise<void>) => void;
    onUnexpectedError: (err: Error | import("@hapi/boom").Boom, msg: string) => void;
    uploadPreKeys: (count?: number) => Promise<void>;
    uploadPreKeysToServerIfRequired: () => Promise<void>;
    digestKeyBundle: () => Promise<void>;
    rotateSignedPreKey: () => Promise<void>;
    requestPairingCode: (phoneNumber: string, customPairingCode?: string) => Promise<string>;
    updateServerTimeOffset: ({ attrs }: BinaryNode) => void;
    sendUnifiedSession: () => Promise<void>;
    wamBuffer: import("../index.js").BinaryInfo;
    waitForConnectionUpdate: (check: (u: Partial<import("../Types/index.js").ConnectionState>) => Promise<boolean | undefined>, timeoutMs?: number) => Promise<void>;
    sendWAMBuffer: (wamBuffer: Buffer) => Promise<any>;
    executeUSyncQuery: (usyncQuery: import("../index.js").USyncQuery) => Promise<import("../index.js").USyncQueryResult | undefined>;
    onWhatsApp: (...phoneNumber: string[]) => Promise<{
        jid: string;
        exists: boolean;
    }[] | undefined>;
    fetchAccountReachoutTimelock: () => Promise<import("../Types/index.js").ReachoutTimelockState>;
    fetchNewChatMessageCap: () => Promise<import("../Types/index.js").NewChatMessageCapInfo>;
};
export declare const extractCommunityMetadata: (result: BinaryNode) => GroupMetadata;
//# sourceMappingURL=communities.d.ts.map