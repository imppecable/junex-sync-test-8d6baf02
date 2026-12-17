import type { Readable } from 'stream';
import type { URL } from 'url';
import { proto } from '../../WAProto/index.js';
import type { MediaType } from '../Defaults/index.js';
import type { BinaryNode } from '../WABinary/index.js';
import type { GroupMetadata } from './GroupMetadata.js';
import type { CacheStore } from './Socket.js';
export { proto as WAProto };
export type WAMessage = proto.IWebMessageInfo & {
    statusKind?: 'personal' | 'group' | 'channel';
    /** group-status flag (upstream status world) */
    isGroupStatus?: boolean;
    /** poll add-option payload */
    pollAddOption?: any;
    key: WAMessageKey;
    messageStubParameters?: any;
    category?: string;
    retryCount?: number;
};
export type WAMessageContent = proto.IMessage;
export type WAContactMessage = proto.Message.IContactMessage;
export type WAContactsArrayMessage = proto.Message.IContactsArrayMessage;
export type WAMessageKey = proto.IMessageKey & {
    remoteJidAlt?: string;
    remoteJidUsername?: string;
    participantAlt?: string;
    participantUsername?: string;
    server_id?: string;
    addressingMode?: string;
    isViewOnce?: boolean;
};
export type WATextMessage = proto.Message.IExtendedTextMessage;
export type WAContextInfo = proto.IContextInfo;
export type WALocationMessage = proto.Message.ILocationMessage;
export type WAGenericMediaMessage = proto.Message.IVideoMessage | proto.Message.IImageMessage | proto.Message.IAudioMessage | proto.Message.IDocumentMessage | proto.Message.IStickerMessage;
export declare const WAMessageStubType: typeof proto.WebMessageInfo.StubType;
export declare const WAMessageStatus: typeof proto.WebMessageInfo.Status;
import type { ILogger } from '../Utils/logger.js';
export type WAMediaPayloadURL = {
    url: URL | string;
};
export type WAMediaPayloadStream = {
    stream: Readable;
};
export type WAMediaUpload = Buffer | WAMediaPayloadStream | WAMediaPayloadURL;
/** Set of message types that are supported by the library */
export type MessageType = keyof proto.Message;
export declare enum WAMessageAddressingMode {
    PN = "pn",
    LID = "lid"
}
export type MessageWithContextInfo = 'imageMessage' | 'contactMessage' | 'locationMessage' | 'extendedTextMessage' | 'documentMessage' | 'audioMessage' | 'videoMessage' | 'call' | 'contactsArrayMessage' | 'liveLocationMessage' | 'templateMessage' | 'stickerMessage' | 'groupInviteMessage' | 'templateButtonReplyMessage' | 'productMessage' | 'listMessage' | 'orderMessage' | 'listResponseMessage' | 'buttonsMessage' | 'buttonsResponseMessage' | 'interactiveMessage' | 'interactiveResponseMessage' | 'pollCreationMessage' | 'requestPhoneNumberMessage' | 'messageHistoryBundle' | 'eventMessage' | 'newsletterAdminInviteMessage' | 'albumMessage' | 'stickerPackMessage' | 'pollResultSnapshotMessage' | 'messageHistoryNotice';
export type DownloadableMessage = {
    mediaKey?: Uint8Array | null;
    directPath?: string | null;
    url?: string | null;
};
export type MessageReceiptType = 'read' | 'read-self' | 'hist_sync' | 'peer_msg' | 'sender' | 'inactive' | 'played' | undefined;
export type MediaConnInfo = {
    auth: string;
    ttl: number;
    hosts: {
        hostname: string;
        maxContentLengthBytes: number;
    }[];
    fetchDate: Date;
};
export interface WAUrlInfo {
    'canonical-url': string;
    'matched-text': string;
    title: string;
    description?: string;
    jpegThumbnail?: Buffer;
    highQualityThumbnail?: proto.Message.IImageMessage;
    originalThumbnailUrl?: string;
}
type Mentionable = {
    /** list of jids that are mentioned in the accompanying text */
    mentions?: string[];
    /** mention all */
    mentionAll?: boolean;
};
type Contextable = {
    /** add contextInfo to the message */
    contextInfo?: proto.IContextInfo;
};
type ViewOnce = {
    viewOnce?: boolean;
};
type ViewOnceV2 = {
    /** Send a view-once message using WhatsApp's V2 envelope. */
    viewOnceV2?: boolean;
    /** Use the V2 envelope variant that supports voice notes. */
    viewOnceV2Extension?: boolean;
};
type Editable = {
    edit?: WAMessageKey;
};
type WithDimensions = {
    width?: number;
    height?: number;
};
export type PollMessageOptions = {
    name: string;
    selectableCount?: number;
    /** Alias matching the protobuf field name; takes precedence over selectableCount. */
    selectableOptionsCount?: number;
    values: string[];
    /** 32 byte message secret to encrypt poll selections */
    messageSecret?: Uint8Array;
    toAnnouncementGroup?: boolean;
    /** Regular poll or quiz; defaults to POLL. */
    pollType?: proto.Message.PollType;
    /** Correct option for quiz polls; must occur in values. */
    correctAnswer?: string;
    /** Unix seconds when the poll closes. */
    endTime?: number;
    hideParticipantName?: boolean;
    allowAddOption?: boolean;
};
/** Add one option to an existing poll. */
export type PollAddOptionOptions = {
    pollCreationMessageKey: WAMessageKey;
    option: string;
};
export type EventMessageOptions = {
    name: string;
    description?: string;
    startDate: Date;
    endDate?: Date;
    location?: WALocationMessage;
    call?: 'audio' | 'video';
    isCancelled?: boolean;
    isScheduleCall?: boolean;
    extraGuestsAllowed?: boolean;
    messageSecret?: Uint8Array<ArrayBufferLike>;
};
export type ArticleCardOptions = {
    /** Text displayed above the card. */
    text?: string;
    title: string;
    body?: string;
    url: string;
    thumbnailUrl?: string;
    mediaType?: proto.ContextInfo.ExternalAdReplyInfo.MediaType;
    containsAutoReply?: boolean;
    renderLargerThumbnail?: boolean;
    showAdAttribution?: boolean;
};
export type AlbumMessageOptions = {
    /** Number of images expected in the album */
    expectedImageCount?: number;
    /** Number of videos expected in the album */
    expectedVideoCount?: number;
};
type SharePhoneNumber = {
    sharePhoneNumber: boolean;
};
type RequestPhoneNumber = {
    requestPhoneNumber: boolean;
};
export type AnyMediaMessageContent = (({
    image: WAMediaUpload;
    caption?: string;
    jpegThumbnail?: string;
} & Mentionable & Contextable & WithDimensions) | ({
    video: WAMediaUpload;
    caption?: string;
    gifPlayback?: boolean;
    jpegThumbnail?: string;
    /** if set to true, will send as a `video note` */
    ptv?: boolean;
} & Mentionable & Contextable & WithDimensions) | {
    audio: WAMediaUpload;
    /** if set to true, will send as a `voice note` */
    ptt?: boolean;
    /** optionally tell the duration of the audio */
    seconds?: number;
} | ({
    sticker: WAMediaUpload;
    isAnimated?: boolean;
} & WithDimensions) | ({
    document: WAMediaUpload;
    mimetype: string;
    fileName?: string;
    caption?: string;
} & Contextable)) & {
    mimetype?: string;
} & Editable & {
    /** key of the parent albumMessage to associate this media with */
    albumParentKey?: WAMessageKey;
};
export type AudioStickerContent = {
    /** Animated WebP sticker media; encode to WhatsApp-compatible sticker constraints before sending. */
    sticker: WAMediaUpload;
    /** Short audio clip embedded in the sticker (WhatsApp sound stickers support clips up to 10 seconds). */
    audio: WAMediaUpload;
    /** Optional duration in seconds; when omitted JuneX reads it from the supplied audio file. */
    seconds?: number;
    emojis?: string;
    accessibilityLabel?: string;
    contextInfo?: proto.IContextInfo;
};
export type ButtonReplyInfo = {
    displayText: string;
    id: string;
    index: number;
};
export type GroupInviteInfo = {
    inviteCode: string;
    inviteExpiration: number;
    text: string;
    jid: string;
    subject: string;
};
export type WASendableProduct = Omit<proto.Message.ProductMessage.IProductSnapshot, 'productImage'> & {
    productImage: WAMediaUpload;
};
export type NativeFlowSection = {
    /** Section heading shown above its rows. */
    title?: string;
    rows: {
        id: string;
        title: string;
        description?: string;
        header?: string;
    }[];
};
/**
 * One native-flow button, as authored by the caller.
 * Shorthand keys map to a native-flow row: `id` -> quick_reply,
 * `copy` -> cta_copy, `url` -> cta_url, `call` -> cta_call,
 * `sections` -> single_select. `text`/`buttonText` is the display text,
 * `icon` is upper-cased automatically, `useWebview` opens a cta_url in a
 * webview instead of the browser.
 */
export type NativeFlowButtonShorthand = {
    id?: string;
    copy?: string;
    url?: string;
    call?: string;
    sections?: NativeFlowSection[];
    text?: string;
    buttonText?: string;
    icon?: string;
    useWebview?: boolean;
};
/** An already-shaped native-flow row, passed through untouched. */
export type NativeFlowButtonRow = {
    name: string;
    buttonParamsJson: string;
};
export type NativeFlowButton = NativeFlowButtonShorthand | NativeFlowButtonRow;
export type AnyRegularMessageContent = (({
    /** Native-flow interactive buttons (cta_url, cta_copy, quick_reply, single_select, cta_call). */
    nativeFlow?: NativeFlowButton[] | {
        buttons: NativeFlowButton[];
    };
    /** Alias for `nativeFlow` (gifted-btns style). */
    interactiveButtons?: NativeFlowButton[] | {
        buttons: NativeFlowButton[];
    };
    /** Body text of the interactive message. */
    text?: string;
    /** Caption used as the body when a media header is attached. */
    caption?: string;
    /** Footer text. */
    footer?: string;
    /** Header title (media header only). */
    title?: string;
    /** Header subtitle (media header only). */
    subtitle?: string;
    /** Audio footer (voice note attached as the footer). */
    audioFooter?: WAMediaUpload;
    /** Business JID for a collection (catalog) header. */
    bizJid?: string;
    /** Storefront surface for a shop header. */
    shopSurface?: string;
    /** Template / collection id. */
    id?: string;
    /** Limited-time-offer banner text. */
    offerText?: string;
    offerUrl?: string;
    offerCode?: string;
    offerExpiration?: number;
    /** Bottom-sheet entry point text. */
    optionText?: string;
    optionTitle?: string;
    /** Media for the interactive header (image / video / document / location / product). `audio` is NOT valid here — it is rejected with a Boom 400. */
    image?: WAMediaUpload;
    video?: WAMediaUpload;
    document?: WAMediaUpload;
    location?: WALocationMessage;
    product?: WASendableProduct;
    audio?: WAMediaUpload;
    ptt?: boolean;
    seconds?: number;
    jpegThumbnail?: string;
    mimetype?: string;
} & Mentionable & Contextable & Editable) | ({
    text: string;
    linkPreview?: WAUrlInfo | null;
} & Mentionable & Contextable & Editable) | AnyMediaMessageContent | {
    audioSticker: AudioStickerContent;
} | {
    event: EventMessageOptions;
} | ({
    poll: PollMessageOptions;
} & Mentionable & Contextable & Editable) | ({
    album: AlbumMessageOptions;
} & Contextable & Mentionable) | {
    contacts: {
        displayName?: string;
        contacts: proto.Message.IContactMessage[];
    };
} | ({
    /** Markdown containing one or more pipe tables to render natively. */
    markdownTable: string;
    /** Optional title shown above the first native table. */
    tableTitle?: string;
} & Contextable) | {
    location: WALocationMessage;
} | {
    react: proto.Message.IReactionMessage;
} | {
    buttonReply: ButtonReplyInfo;
    type: 'template' | 'plain';
} | {
    groupInvite: GroupInviteInfo;
} | {
    listReply: Omit<proto.Message.IListResponseMessage, 'contextInfo'>;
} | {
    pin: WAMessageKey;
    type: proto.PinInChat.Type;
    /**
     * 24 hours, 7 days, 30 days
     */
    time?: 86400 | 604800 | 2592000;
} | {
    product: WASendableProduct;
    businessOwnerJid?: string;
    body?: string;
    footer?: string;
} | SharePhoneNumber | RequestPhoneNumber) & ViewOnce & ViewOnceV2;
export type AnyMessageContent = AnyRegularMessageContent | {
    forward: WAMessage;
    force?: boolean;
} | {
    /** Delete your message or anyone's message in a group (admin required) */
    delete: WAMessageKey;
} | {
    disappearingMessagesInChat: boolean | number;
} | {
    limitSharing: boolean;
} | {
    pollAddOption: PollAddOptionOptions;
} | {
    pollAddOptionMessage: proto.Message.IPollAddOptionMessage;
} | {
    pollUpdateMessage: proto.Message.IPollUpdateMessage;
};
export type GroupMetadataParticipants = Pick<GroupMetadata, 'participants'>;
type MinimalRelayOptions = {
    /** override the message ID with a custom provided string */
    messageId?: string;
    /** should we use group metadata cache, or fetch afresh from the server; default assumed to be "true" */
    useCachedGroupMetadata?: boolean;
};
export type MessageRelayOptions = MinimalRelayOptions & {
    /** force-attach the biz binary node (secureMetaServiceLabel) */
    addBizAttributes?: boolean;
    /** only send to a specific participant; used when a message decryption fails for a single user */
    participant?: {
        jid: string;
        count: number;
    };
    /** additional attributes to add to the WA binary node */
    additionalAttributes?: {
        [_: string]: string;
    };
    additionalNodes?: BinaryNode[];
    /** should we use the devices cache, or fetch afresh from the server; default assumed to be "true" */
    useUserDevicesCache?: boolean;
    /** jid list of participants for status@broadcast */
    statusJidList?: string[];
    /** mark the stanza as a group status (`<meta is_group_status="true">`); the jid must be a group */
    groupStatus?: boolean;
    /** newsletter subscriber-only gate */
    newsletterSubscriberOnly?: boolean;
    /** newsletter mutation kind */
    newsletterMutation?: 'edit' | 'revoke';
    /** newsletter message being relayed */
    newsletterMessage?: WAMessage;
    /** newsletter reaction server id */
    newsletterReactionServerId?: string;
    /** the reacted post's message ID */
    newsletterReactionTargetId?: string;
    /** direct fanout receivers */
    groupDirectReceivers?: string[];
    /** resolve only after the server ack */
    awaitServerAck?: boolean;
    /** track parent acks for addon messages */
    trackParentAck?: boolean;
};
export type MiscMessageGenerationOptions = MinimalRelayOptions & {
    /** newsletter subscriber-only post */
    newsletterSubscriberOnly?: boolean;
    /** mark the message as a group status */
    groupStatus?: boolean;
    /** mentions for a status post */
    statusMentions?: string[];
    /** album/association parent info */
    association?: any;
    /** album parent key */
    albumParentKey?: any;
    /** optional, if you want to manually set the timestamp of the message */
    timestamp?: Date;
    /** the message you want to quote */
    quoted?: WAMessage;
    /** disappearing messages settings */
    ephemeralExpiration?: number | string;
    /** timeout for media upload to WA server */
    mediaUploadTimeoutMs?: number;
    /** jid list of participants for status@broadcast */
    statusJidList?: string[];
    /** backgroundcolor for status */
    backgroundColor?: string;
    /** font type for status */
    font?: number;
    /** if it is broadcast */
    broadcast?: boolean;
};
export type MessageGenerationOptionsFromContent = MiscMessageGenerationOptions & {
    userJid: string;
};
export type WAMediaUploadFunction = (encFilePath: string, opts: {
    fileEncSha256B64: string;
    mediaType: MediaType;
    timeoutMs?: number;
    newsletter?: boolean;
}) => Promise<{
    mediaUrl: string | undefined;
    directPath: string;
    /** newsletter raw-upload handle for the publish stanza */
    handle?: string;
    meta_hmac?: string;
    ts?: number;
    fbid?: number;
    thumbnailDirectPath?: string;
    thumbnailSha256?: string;
}>;
export type MediaGenerationOptions = {
    logger?: ILogger;
    mediaTypeOverride?: MediaType;
    upload: WAMediaUploadFunction;
    /** cache media so it does not have to be uploaded again */
    mediaCache?: CacheStore;
    mediaUploadTimeoutMs?: number;
    options?: RequestInit;
    backgroundColor?: string;
    font?: number;
};
export type MessageContentGenerationOptions = MediaGenerationOptions & {
    getUrlInfo?: (text: string) => Promise<WAUrlInfo | undefined>;
    getProfilePicUrl?: (jid: string, type: 'image' | 'preview') => Promise<string | undefined>;
    getCallLink?: (type: 'audio' | 'video', event?: {
        startTime: number;
    }) => Promise<string | undefined>;
    jid?: string;
};
export type MessageGenerationOptions = MessageContentGenerationOptions & MessageGenerationOptionsFromContent;
/**
 * Type of message upsert
 * 1. notify => notify the user, this message was just received
 * 2. append => append the message to the chat history, no notification required
 */
export type MessageUpsertType = 'append' | 'notify';
export type MessageUserReceipt = proto.IUserReceipt;
export type WAMessageUpdate = {
    update: Partial<WAMessage>;
    key: WAMessageKey;
};
export type WAMessageCursor = {
    before: WAMessageKey | undefined;
} | {
    after: WAMessageKey | undefined;
};
export type MessageUserReceiptUpdate = {
    key: WAMessageKey;
    receipt: MessageUserReceipt;
};
export type MediaDecryptionKeyInfo = {
    iv: Uint8Array;
    cipherKey: Uint8Array;
    macKey?: Uint8Array;
};
export type MinimalMessage = Pick<WAMessage, 'key' | 'messageTimestamp'>;
export type PollAddOptionMessage = any;
//# sourceMappingURL=Message.d.ts.map