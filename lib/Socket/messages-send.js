import { getMessageSecret } from '../Utils/message-secret-store.js';
import { LRUCache } from 'lru-cache';
import { getContentType } from '../Utils/index.js';
import { DisconnectReason, WAMessageStatus } from '../Types/index.js';
import { isSameNewsletterUpload, newsletterMediaHandles } from '../Utils/newsletter-media.js';
import { issueTcTokenIfNeeded } from '../Utils/tc-token-utils.js';
import { assertNodeErrorFree, isJidBroadcast, isJidNewsletter, isJidStatusBroadcast } from '../WABinary/index.js';
import { downloadContentFromMessage, downloadMediaMessage, generateWAMessageFromContent, promiseTimeout, runDetached, toNumber } from '../Utils/index.js';
import { GROUP_HISTORY_MAX_DOWNLOAD_BYTES, GROUP_HISTORY_MAX_INFLATED_BYTES, GROUP_HISTORY_MAX_RECORDS, GROUP_HISTORY_MIMETYPE, GROUP_HISTORY_TIME_LIMIT_SECONDS, buildGroupHistoryReportingNode, buildPollAddOptionLists, compressGroupHistory, encodeGroupHistory, generateGroupHistoryReportingTokens, isExpiredDisappearingMessage, selectGroupHistoryMessages, selectOutOfWindowPinnedMessages, toGroupHistoryWebMessageInfo } from '../Utils/group-history.js';
import { encryptedStream } from '../Utils/messages-media.js';
import { promises as fs } from 'fs';
import { randomBytes } from 'crypto';
import { messageAssociationTypes } from '../Types/MessageAssociation.js';
import NodeCache from '@cacheable/node-cache';
import { Boom } from '@hapi/boom';
import { proto } from '../../WAProto/index.js';
import { DEFAULT_CACHE_TTLS, WA_DEFAULT_EPHEMERAL } from '../Defaults/index.js';
import { SPAM_FLOWS, SPAM_REPORT_REASONS } from '../Types/Report.js';
import { aggregateMessageKeysNotFromMe, assertMediaContent, assertMeId, bindWaitForEvent, decryptMediaRetryData, DEF_MEDIA_HOST, encodeNewsletterMessage, encodeSignedDeviceIdentity, encodeWAMessage, encryptMediaRetryRequest, encryptPollVote, extractDeviceJids, generateMessageIDV2, generateParticipantHashV2, generateWAMessage, getKeyAuthor, rememberMessageSecret, getPollVoteVoterJid, getStatusCodeForMediaRetry, getUrlFromDirectPath, getWAUploadToServer, isViewOnceMessage, MessageRetryManager, normalizeMessageContent, parseAndInjectE2ESessions, sha256, unixTimestampSeconds, shouldIncludeBizBinaryNode } from '../Utils/index.js';
import { hasGroupStatusWrapper, MAX_STATUS_MENTIONS } from '../Utils/group-status.js';
import { getUrlInfo } from '../Utils/link-preview.js';
import { makeKeyedMutex, makeMutex } from '../Utils/make-mutex.js';
import { getMessageReportingToken, shouldIncludeReportingToken } from '../Utils/reporting-utils.js';
import { buildMergedTcTokenIndexWrite, isTcTokenExpired, resolveIssuanceJid, resolveTcTokenJid, shouldSendNewTcToken, storeTcTokensFromIqResult } from '../Utils/tc-token-utils.js';
import { areJidsSameUser, getBinaryNodeChild, getBinaryNodeChildren, isHostedLidUser, isHostedPnUser, isJidBot, isJidGroup, isJidMetaAI, isLidUser, isPnUser, jidDecode, jidEncode, jidNormalizedUser, PSA_WID, S_WHATSAPP_NET, getBizBinaryNode } from '../WABinary/index.js';
import { USyncQuery, USyncUser } from '../WAUSync/index.js';
import { newsletterSendPollVote as sendNewsletterPollVote } from './channelPollVote.js';
import { cancelChannelPost, fetchChannelScheduledPosts, rescheduleChannelPost, scheduleChannelPost, sendChannelPostNow } from './channelSchedule.js';
import { CHANNEL_STATUS_ECHO_TIMEOUT_MS, fetchChannelStatuses, fetchChannelStatusResponses, reactChannelStatus, revokeChannelStatus, sendChannelStatus, sendChannelStatusViewReceipt } from './channelStatus.js';
import { sendGroupStatus } from './groupStatus.js';
import { sendGroupHistory } from './groupHistory.js';
import { cancelPaymentRequest, declinePaymentRequest, requestPayment, sendPayment, sendPaymentInvite } from './payment.js';
import { reportAndBlock, reportChannelStatus, reportContact, reportEvent, reportGroup, reportNewsletter, reportSpam, reportStatus, reportTarget } from './report.js';
import { makeNewsletterSocket } from './newsletter.js';
import { newsletterDirectoryList as listNewsletterDirectory, newsletterDirectorySearch as searchNewsletterDirectory } from './newsletterDirectory.js';
import { sendStickerPack } from './stickerPack.js';
import { checkUsername, checkUsernameMulti, deleteUsername, fetchContactUsernames, findUserByUsername, getMyUsername, getUsernameRecommendations, setUsername, setUsernamePin, setUsernameQueryIds, USERNAME_CHECK_RESULT, USERNAME_QUERY_IDS, USERNAME_SOURCE } from './username.js';
/**
 * Add close-friends audience metadata to any content, so the status is only
 * shared with the listed JIDs. Existing contextInfo (mentions etc.) is kept.
 * Exported for testing; the socket wrapper is sendCloseFriendsStatus.
 */
export const closeFriendsStatusContent = (content) => {
    const existing = 'contextInfo' in content ? content.contextInfo : undefined;
    return {
        ...content,
        contextInfo: {
            ...existing,
            statusAudienceMetadata: {
                audienceType: proto.ContextInfo.StatusAudienceMetadata.AudienceType.CLOSE_FRIENDS
            }
        }
    };
};
/**
 * Receipt key used to mark a status as viewed: read as someone else's message
 * (fromMe: false) with the status author as participant.
 * Exported for testing; the socket wrapper is markStatusViewed.
 */
export const buildStatusViewKey = (key, participant) => ({
    ...key,
    fromMe: false,
    participant
});
/**
 * Whether a device JID is one of our own devices. A LID device is compared with
 * our LID and any other device with our PN: areJidsSameUser compares only the
 * user part, and a PN can share its digits with our LID.
 */
export const isOwnDeviceJid = (jid, meId, meLid) => isLidUser(jid) || isHostedLidUser(jid) ? !!meLid && areJidsSameUser(jid, meLid) : areJidsSameUser(jid, meId);
/**
 * Stanza addressing for a resend to a single device (a retry). A resend to one
 * of our own devices must name the chat as `recipient`; that device is
 * addressed by LID as well as by PN.
 */
export const buildRetryResendAddressing = (destinationJid, participantJid, meId, meLid) => {
    if (isJidGroup(destinationJid)) {
        return { to: destinationJid, participant: participantJid };
    }
    if (isOwnDeviceJid(participantJid, meId, meLid)) {
        return { to: participantJid, recipient: destinationJid };
    }
    return { to: participantJid };
};
const { AssociationType } = proto.MessageAssociation;
const NEWSLETTER_MEDIA_TYPES = new Set([
    'audio',
    'collection',
    'document',
    'gif',
    'image',
    'ptt',
    'ptv',
    'sticker',
    'url',
    'vcard',
    'video'
]);
// The channel delivery schema defines the HD values. WA Web currently publishes this attribute for media polls.
const newsletterAssociationTypes = {
    [AssociationType.MEDIA_POLL]: 'media_poll',
    [AssociationType.HD_IMAGE_DUAL_UPLOAD]: 'hd_image_dual_upload',
    [AssociationType.HD_VIDEO_DUAL_UPLOAD]: 'hd_video_dual_upload',
    [AssociationType.HEVC_VIDEO_DUAL_UPLOAD]: 'hevc_video_dual_upload'
};
const HIDDEN_SECRET_ENC_TYPES = new Set([
    proto.Message.SecretEncryptedMessage.SecretEncType.EVENT_EDIT,
    proto.Message.SecretEncryptedMessage.SecretEncType.MESSAGE_EDIT
]);
const HIDDEN_PROTOCOL_TYPES = new Set([
    proto.Message.ProtocolMessage.Type.EPHEMERAL_SYNC_RESPONSE,
    proto.Message.ProtocolMessage.Type.REQUEST_WELCOME_MESSAGE,
    proto.Message.ProtocolMessage.Type.GROUP_MEMBER_LABEL_CHANGE
]);
/**
 * Whether a recipient that cannot decrypt this message should hide it instead of
 * showing a "waiting for this message" placeholder. Follows WA Web's
 * decryptFailAttributeFromProtobuf (WAWebE2EProtoUtils) for the types this proto knows.
 */
const shouldHideDecryptFail = (message) => {
    const content = normalizeMessageContent(message);
    if (!content) {
        return false;
    }
    const protocol = content.protocolMessage;
    return !!(content.reactionMessage ||
        content.encReactionMessage ||
        content.pollUpdateMessage?.vote ||
        content.keepInChatMessage ||
        content.editedMessage ||
        content.pinInChatMessage ||
        content.botInvokeMessage?.message?.protocolMessage?.type ===
            proto.Message.ProtocolMessage.Type.REQUEST_WELCOME_MESSAGE ||
        content.encEventResponseMessage ||
        (typeof content.secretEncryptedMessage?.secretEncType === 'number' &&
            HIDDEN_SECRET_ENC_TYPES.has(content.secretEncryptedMessage.secretEncType)) ||
        content.messageHistoryNotice ||
        content.statusNotificationMessage ||
        (protocol &&
            (protocol.editedMessage || (typeof protocol.type === 'number' && HIDDEN_PROTOCOL_TYPES.has(protocol.type)))));
};
/** Whether the content is view once media; a view once wrapper around anything else does not count */
const isViewOnceMedia = (message) => {
    const inner = message.ephemeralMessage?.message ?? message;
    const wrapped = (inner.viewOnceMessage || inner.viewOnceMessageV2 || inner.viewOnceMessageV2Extension)?.message;
    return !!(wrapped?.imageMessage || wrapped?.videoMessage || wrapped?.ptvMessage || wrapped?.audioMessage);
};
/** Guards the recursive unwrap below against a maliciously deep message */
const MAX_ENC_MEDIA_TYPE_DEPTH = 10;
/**
 * The `mediatype` attribute of `<enc>`, following WA Web's mediaTypeFromProtobuf
 * (WAWebBackendJobsCommon). WA Web passes it the whole message and unwraps view once,
 * ephemeral, document with caption and the other containers before picking the type.
 * viewOnceMessageV2 and liveLocationMessage are not in WA Web's list, which never sends
 * them; they are kept here because Baileys can send them. WA Web also tags link previews
 * as `url`, but sends them with stanza type `media`; that pair is left for a separate change.
 */
const getEncMediaType = (message, depth = 0) => {
    if (!message || depth > MAX_ENC_MEDIA_TYPE_DEPTH) {
        return undefined;
    }
    const wrapped = message.deviceSentMessage ||
        message.ephemeralMessage ||
        message.groupMentionedMessage ||
        message.viewOnceMessageV2Extension ||
        message.viewOnceMessage ||
        message.viewOnceMessageV2 ||
        message.documentWithCaptionMessage ||
        message.spoilerMessage ||
        message.botInvokeMessage ||
        message.associatedChildMessage ||
        message.pollCreationOptionImageMessage;
    if (wrapped) {
        return getEncMediaType(wrapped.message, depth + 1);
    }
    if (message.imageMessage)
        return 'image';
    if (message.instantImageMessage)
        return 'instant_image';
    if (message.instantVideoMessage)
        return 'instant_video';
    if (message.stickerMessage)
        return 'sticker';
    if (message.stickerPackMessage || message.audioStickerPackMessage)
        return 'sticker_pack';
    if (message.lottieStickerMessage || message.audioStickerMessage)
        return 'sticker';
    if (message.locationMessage)
        return message.locationMessage.isLive ? 'livelocation' : 'location';
    if (message.liveLocationMessage)
        return 'livelocation';
    if (message.contactMessage)
        return 'vcard';
    if (message.contactsArrayMessage)
        return 'contact_array';
    if (message.documentMessage)
        return 'document';
    if (message.audioMessage)
        return message.audioMessage.ptt ? 'ptt' : 'audio';
    if (message.videoMessage)
        return message.videoMessage.gifPlayback ? 'gif' : 'video';
    if (message.ptvMessage)
        return 'ptv';
    if (message.buttonsResponseMessage)
        return 'buttons_response';
    if (message.listMessage)
        return 'list';
    if (message.listResponseMessage)
        return 'list_response';
    if (message.orderMessage)
        return 'order';
    if (message.productMessage)
        return 'product';
    if (message.groupInviteMessage || message.eventInviteMessage)
        return 'url';
    if (message.interactiveResponseMessage)
        return 'native_flow_response';
    // EncMediaType.GroupHistory
    if (message.messageHistoryBundle)
        return 'group_history';
    if (message.musicMessage)
        return 'music';
    if (message.albumMessage)
        return 'collection';
    const container = message.questionMessage || message.questionReplyMessage || message.newsletterAdminProfileMessage;
    return container ? getEncMediaType(container.message, depth + 1) : undefined;
};
const getNewsletterMediaPayload = (message) => {
    const key = getContentType(message);
    const payload = key && message[key];
    return payload && typeof payload === 'object' ? payload : undefined;
};
const associateMessage = (message, associationType, parentKey, isNewsletterMutation, jid) => {
    const edit = message.message?.protocolMessage;
    // Legacy album associations are written on the outer message, including for edits.
    const attachToEdit = associationType !== AssociationType.MEDIA_ALBUM &&
        (isNewsletterMutation || (associationType === AssociationType.MEDIA_POLL && !!edit?.editedMessage));
    const child = attachToEdit ? edit?.editedMessage : message.message;
    if (!child)
        return;
    const { messageContextInfo, ...payload } = child;
    const childContext = {
        ...messageContextInfo,
        messageAssociation: { associationType, parentMessageKey: parentKey }
    };
    if (associationType === AssociationType.MEDIA_POLL) {
        const wrapped = { pollCreationOptionImageMessage: { message: payload }, messageContextInfo: childContext };
        if (attachToEdit && edit) {
            edit.editedMessage = wrapped;
        }
        else {
            message.message = wrapped;
        }
    }
    else if (associationType === AssociationType.HD_IMAGE_DUAL_UPLOAD && !isJidNewsletter(jid)) {
        // WA Web wraps HD images so clients that do not recognize the association skip the child.
        message.message = { associatedChildMessage: { message: payload }, messageContextInfo: childContext };
    }
    else {
        child.messageContextInfo = childContext;
    }
};
export const newsletterAckKey = (jid, id) => JSON.stringify([jid, id]);
export const messageAckKey = (jid, id) => newsletterAckKey(isJidNewsletter(jid) ? jid : jidNormalizedUser(jid), id);
export const makeMessagesSocket = (config, pendingMessageAcks = new Map(), newsletterServerIds) => {
    const { logger, linkPreviewImageThumbnailWidth, generateHighQualityLinkPreview, options: httpRequestOptions, patchMessageBeforeSending, cachedGroupMetadata, enableRecentMessageCache, maxMsgRetryCount } = config;
    const sock = makeNewsletterSocket(config);
    const { ev, authState, messageMutex, signalRepository, upsertMessage, query, generateMessageTag, fetchPrivacySettings, sendNode, groupMetadata, groupToggleEphemeral, registerSocketEndHandler } = sock;
    const getLIDForPN = signalRepository.lidMapping.getLIDForPN.bind(signalRepository.lidMapping);
    /**
     * Set of tctoken storage JIDs with a fire-and-forget `issuePrivacyTokens` IQ in flight.
     * Prevents duplicate IQs from rapid back-to-back sends before `senderTimestamp` persists.
     * Entries are always removed in `.finally()`, so the set is bounded by concurrency.
     */
    const inFlightTcTokenIssuance = new Set();
    const userDevicesCache = config.userDevicesCache ||
        new NodeCache({
            stdTTL: DEFAULT_CACHE_TTLS.USER_DEVICES, // 5 minutes
            useClones: false
        });
    /** Serializes writes to userDevicesCache across USync refresh and device-notification handling. */
    const devicesMutex = makeMutex();
    // Initialize message retry manager if enabled
    const messageRetryManager = enableRecentMessageCache ? new MessageRetryManager(logger, maxMsgRetryCount) : null;
    const bridgeMessageSecretStore = {
        forget: (_keys) => { },
        get: (key) => getMessageSecret(key) ?? undefined,
        remember: (_key, message, _ts) => rememberMessageSecret(message),
        rememberMessages: (messages) => {
            for (const m of messages)
                rememberMessageSecret(m);
        }
    };
    const messageSecretStore = sock.messageSecretStore ?? bridgeMessageSecretStore;
    // Prevent race conditions in Signal session encryption by user
    const encryptionMutex = makeKeyedMutex();
    let mediaConn;
    /** Per-socket media host; updated whenever media_conn is fetched. Defaults to the public WhatsApp host. */
    let mediaHost = DEF_MEDIA_HOST;
    const localRefreshMediaConn = async (forceGet = false) => {
        const media = await mediaConn;
        if (!media || forceGet || new Date().getTime() - media.fetchDate.getTime() > media.ttl * 1000) {
            mediaConn = (async () => {
                const result = await query({
                    tag: 'iq',
                    attrs: {
                        type: 'set',
                        xmlns: 'w:m',
                        to: S_WHATSAPP_NET
                    },
                    content: [{ tag: 'media_conn', attrs: {} }]
                });
                const mediaConnNode = getBinaryNodeChild(result, 'media_conn');
                // TODO: explore full length of data that whatsapp provides
                const node = {
                    hosts: getBinaryNodeChildren(mediaConnNode, 'host').map(({ attrs }) => ({
                        hostname: attrs.hostname,
                        maxContentLengthBytes: +attrs.maxContentLengthBytes
                    })),
                    auth: mediaConnNode.attrs.auth,
                    ttl: +mediaConnNode.attrs.ttl,
                    fetchDate: new Date()
                };
                logger.debug('fetched media conn');
                if (node.hosts[0]) {
                    mediaHost = node.hosts[0].hostname;
                }
                return node;
            })();
        }
        return mediaConn;
    };
    /**
     * generic send receipt function
     * used for receipts of phone call, read, delivery etc.
     * */
    const sendReceipt = async (jid, participant, messageIds, type, 
    /** `class` attribute; WA Web sends `status` on delivery receipts for statuses (WAWebDeliveryReceiptClassUtils) */
    receiptClass) => {
        if (!messageIds || messageIds.length === 0) {
            throw new Boom('missing ids in receipt');
        }
        const node = {
            tag: 'receipt',
            attrs: {
                ...(receiptClass ? { class: receiptClass } : {}),
                id: messageIds[0]
            }
        };
        const isReadReceipt = type === 'read' || type === 'read-self';
        if (isReadReceipt) {
            node.attrs.t = unixTimestampSeconds().toString();
        }
        if (type === 'sender' && (isPnUser(jid) || isLidUser(jid) || isHostedPnUser(jid) || isHostedLidUser(jid))) {
            node.attrs.recipient = jidNormalizedUser(jid);
            node.attrs.to = participant;
        }
        else {
            node.attrs.to = jid;
            if (participant) {
                node.attrs.participant = participant;
            }
        }
        if (type) {
            node.attrs.type = type;
        }
        const remainingMessageIds = messageIds.slice(1);
        if (remainingMessageIds.length) {
            node.content = [
                {
                    tag: 'list',
                    attrs: {},
                    content: remainingMessageIds.map(id => ({
                        tag: 'item',
                        attrs: { id }
                    }))
                }
            ];
        }
        logger.debug({ attrs: node.attrs, messageIds }, 'sending receipt for messages');
        await sendNode(node);
    };
    /** Correctly bulk send receipts to multiple chats, participants */
    const sendReceipts = async (keys, type) => {
        const recps = aggregateMessageKeysNotFromMe(keys);
        for (const { jid, participant, messageIds } of recps) {
            await sendReceipt(jid, participant, messageIds, type);
        }
    };
    /** Bulk read messages. Keys can be from different chats & participants */
    const readMessages = async (keys) => {
        const privacySettings = await fetchPrivacySettings();
        // based on privacy settings, we have to change the read type
        const readType = privacySettings.readreceipts === 'all' ? 'read' : 'read-self';
        await sendReceipts(keys, readType);
    };
    /** Fetch all the devices we've to send a message to */
    const getUSyncDevices = async (jids, useCache, ignoreZeroDevices) => {
        const deviceResults = [];
        if (!useCache) {
            logger.debug('not using cache for devices');
        }
        const toFetch = [];
        const jidsWithUser = jids
            .map(jid => {
            const decoded = jidDecode(jid);
            const user = decoded?.user;
            const device = decoded?.device;
            const isExplicitDevice = typeof device === 'number' && device >= 0;
            if (isExplicitDevice && user) {
                deviceResults.push({
                    user,
                    device,
                    jid
                });
                return null;
            }
            jid = jidNormalizedUser(jid);
            return { jid, user };
        })
            .filter(jid => jid !== null);
        let mgetDevices;
        if (useCache && userDevicesCache.mget) {
            const usersToFetch = jidsWithUser.map(j => j?.user).filter(Boolean);
            mgetDevices = await userDevicesCache.mget(usersToFetch);
        }
        for (const { jid, user } of jidsWithUser) {
            if (useCache) {
                const devices = mgetDevices?.[user] ||
                    (userDevicesCache.mget ? undefined : (await userDevicesCache.get(user)));
                if (devices) {
                    const devicesWithJid = devices.map(d => ({
                        ...d,
                        jid: jidEncode(d.user, d.server, d.device)
                    }));
                    deviceResults.push(...devicesWithJid);
                    logger.trace({ user }, 'using cache for devices');
                }
                else {
                    toFetch.push(jid);
                }
            }
            else {
                toFetch.push(jid);
            }
        }
        if (!toFetch.length) {
            return deviceResults;
        }
        const requestedLidUsers = new Set();
        for (const jid of toFetch) {
            if (isLidUser(jid) || isHostedLidUser(jid)) {
                const user = jidDecode(jid)?.user;
                if (user)
                    requestedLidUsers.add(user);
            }
        }
        const query = new USyncQuery().withContext('message').withDeviceProtocol().withLIDProtocol();
        for (const jid of toFetch) {
            query.withUser(new USyncUser().withId(jid)); // todo: investigate - the idea here is that <user> should have an inline lid field with the lid being the pn equivalent
        }
        const result = await sock.executeUSyncQuery(query);
        if (result) {
            // TODO: LID MAP this stuff (lid protocol will now return lid with devices)
            const lidResults = result.list.filter(a => !!a.lid);
            if (lidResults.length > 0) {
                logger.trace('Storing LID maps from device call');
                await signalRepository.lidMapping.storeLIDPNMappings(lidResults.map(a => ({ lid: a.lid, pn: a.id })));
                // Force-refresh sessions for newly mapped LIDs to align identity addressing
                try {
                    const lids = lidResults.map(a => a.lid);
                    if (lids.length) {
                        await assertSessions(lids, true);
                    }
                }
                catch (e) {
                    logger.warn({ e, count: lidResults.length }, 'failed to assert sessions for newly mapped LIDs');
                }
            }
            const extracted = extractDeviceJids(result?.list, authState.creds.me.id, authState.creds.me.lid, ignoreZeroDevices);
            const deviceMap = {};
            for (const item of extracted) {
                deviceMap[item.user] = deviceMap[item.user] || [];
                deviceMap[item.user]?.push(item);
            }
            // Process each user's devices as a group for bulk LID migration
            for (const [user, userDevices] of Object.entries(deviceMap)) {
                const isLidUser = requestedLidUsers.has(user);
                // Process all devices for this user
                for (const item of userDevices) {
                    const finalJid = isLidUser
                        ? jidEncode(user, item.server, item.device)
                        : jidEncode(item.user, item.server, item.device);
                    deviceResults.push({
                        ...item,
                        jid: finalJid
                    });
                    logger.debug({
                        user: item.user,
                        device: item.device,
                        finalJid,
                        usedLid: isLidUser
                    }, 'Processed device with LID priority');
                }
            }
            await devicesMutex.mutex(async () => {
                if (userDevicesCache.mset) {
                    // if the cache supports mset, we can set all devices in one go
                    await userDevicesCache.mset(Object.entries(deviceMap).map(([key, value]) => ({ key, value })));
                }
                else {
                    for (const key in deviceMap) {
                        if (deviceMap[key])
                            await userDevicesCache.set(key, deviceMap[key]);
                    }
                }
            });
            const userDeviceUpdates = {};
            for (const [userId, devices] of Object.entries(deviceMap)) {
                if (devices && devices.length > 0) {
                    userDeviceUpdates[userId] = devices.map(d => d.device?.toString() || '0');
                }
            }
            if (Object.keys(userDeviceUpdates).length > 0) {
                try {
                    await authState.keys.set({ 'device-list': userDeviceUpdates });
                    logger.debug({ userCount: Object.keys(userDeviceUpdates).length }, 'stored user device lists for bulk migration');
                }
                catch (error) {
                    logger.warn({ error }, 'failed to store user device lists');
                }
            }
        }
        return deviceResults;
    };
    /**
     * Update Member Label
     */
    const updateMemberLabel = (jid, memberLabel) => {
        return relayMessage(jid, {
            protocolMessage: {
                type: proto.Message.ProtocolMessage.Type.GROUP_MEMBER_LABEL_CHANGE,
                memberLabel: {
                    label: memberLabel?.slice(0, 30),
                    labelTimestamp: unixTimestampSeconds()
                }
            }
        }, {
            additionalNodes: [
                {
                    tag: 'meta',
                    attrs: {
                        tag_reason: 'user_update',
                        appdata: 'member_tag'
                    },
                    content: undefined
                }
            ]
        });
    };
    const assertSessions = async (jids, force) => {
        let didFetchNewSession = false;
        const uniqueJids = [...new Set(jids)];
        const jidsRequiringFetch = [];
        logger.debug({ jids }, 'assertSessions call with jids');
        for (const jid of uniqueJids) {
            if (!force) {
                const sessionValidation = await signalRepository.validateSession(jid);
                if (sessionValidation.exists) {
                    continue;
                }
            }
            jidsRequiringFetch.push(jid);
        }
        if (jidsRequiringFetch.length) {
            // LID if mapped, otherwise original
            const wireJids = [
                ...jidsRequiringFetch.filter(jid => !!isLidUser(jid) || !!isHostedLidUser(jid)),
                ...((await signalRepository.lidMapping.getLIDsForPNs(jidsRequiringFetch.filter(jid => !!isPnUser(jid) || !!isHostedPnUser(jid)))) || []).map(a => a.lid)
            ];
            logger.debug({ jidsRequiringFetch, wireJids }, 'fetching sessions');
            const result = await query({
                tag: 'iq',
                attrs: {
                    xmlns: 'encrypt',
                    type: 'get',
                    to: S_WHATSAPP_NET
                },
                content: [
                    {
                        tag: 'key',
                        attrs: {},
                        content: wireJids.map(jid => {
                            const attrs = { jid };
                            if (force)
                                attrs.reason = 'identity';
                            return { tag: 'user', attrs };
                        })
                    }
                ]
            });
            await parseAndInjectE2ESessions(result, signalRepository);
            didFetchNewSession = true;
        }
        return didFetchNewSession;
    };
    /**
     * Send a protocol message to our own JID (the phone answers some of them).
     * On-demand history sync must carry privacy_sensitive: '1' or the server
     * drops the request silently.
     */
    const sendPeerMessage = async (protocolMessage) => {
        if (!authState.creds.me?.id) {
            throw new Boom('Not authenticated');
        }
        const meJid = jidNormalizedUser(authState.creds.me.id);
        const isHistorySync = protocolMessage?.peerDataOperationRequestMessage?.peerDataOperationRequestType ===
            proto.Message.PeerDataOperationRequestType.HISTORY_SYNC_ON_DEMAND;
        return relayMessage(meJid, { protocolMessage }, {
            additionalAttributes: {
                category: 'peer',
                push_priority: 'high_force',
                ...(isHistorySync ? { privacy_sensitive: '1' } : {})
            },
            additionalNodes: [{ tag: 'meta', attrs: { appdata: 'default' } }]
        });
    };
    /**
     * Ask the phone for app-state sync keys we are missing (e.g. a rotated key
     * the server now encrypts chat state with). Mirrors whatsmeow's
     * requestAppStateKeys: an APP_STATE_SYNC_KEY_REQUEST peer message to our own
     * JID; the phone answers with APP_STATE_SYNC_KEY_SHARE, which is already
     * handled on the receive side. Throttle to one request per key per 24h.
     */
    const requestAppStateSyncKey = async (keyIds) => {
        if (!keyIds?.length) {
            throw new Boom('At least one app state sync key ID is required', { statusCode: 400 });
        }
        const msgId = await sendPeerMessage({
            type: proto.Message.ProtocolMessage.Type.APP_STATE_SYNC_KEY_REQUEST,
            appStateSyncKeyRequest: {
                keyIds: keyIds.map(keyId => ({ keyId: Buffer.from(keyId, 'base64') }))
            }
        });
        logger.info({ keyIds, msgId }, 'requested app state sync keys from phone');
        return msgId;
    };
    const sendPeerDataOperationMessage = async (pdoMessage) => {
        if (!authState.creds.me?.id) {
            throw new Boom('Not authenticated');
        }
        const protocolMessage = {
            protocolMessage: {
                peerDataOperationRequestMessage: pdoMessage,
                type: proto.Message.ProtocolMessage.Type.PEER_DATA_OPERATION_REQUEST_MESSAGE
            }
        };
        const meJid = jidNormalizedUser(authState.creds.me.id);
        const msgId = await relayMessage(meJid, protocolMessage, {
            additionalAttributes: {
                category: 'peer',
                push_priority: 'high_force'
            },
            additionalNodes: [
                {
                    tag: 'meta',
                    attrs: { appdata: 'default' }
                }
            ]
        });
        return msgId;
    };
    const createParticipantNodes = async (recipientJids, message, extraAttrs, dsmMessage, 
    /** Return no nodes instead of throwing when none of the recipients can be encrypted for */
    optional = false) => {
        if (!recipientJids.length) {
            return { nodes: [], shouldIncludeDeviceIdentity: false };
        }
        const patched = await patchMessageBeforeSending(message, recipientJids);
        const patchedMessages = Array.isArray(patched)
            ? patched
            : recipientJids.map(jid => ({ recipientJid: jid, message: patched }));
        let shouldIncludeDeviceIdentity = false;
        const meId = authState.creds.me.id;
        const meLid = authState.creds.me?.lid;
        const meLidUser = meLid ? jidDecode(meLid)?.user : null;
        const encryptionPromises = patchedMessages.map(async ({ recipientJid: jid, message: patchedMessage }) => {
            try {
                if (!jid)
                    return null;
                let msgToEncrypt = patchedMessage;
                if (dsmMessage) {
                    const { user: targetUser } = jidDecode(jid);
                    const { user: ownPnUser } = jidDecode(meId);
                    const ownLidUser = meLidUser;
                    const isOwnUser = targetUser === ownPnUser || (ownLidUser && targetUser === ownLidUser);
                    const isExactSenderDevice = jid === meId || (meLid && jid === meLid);
                    if (isOwnUser && !isExactSenderDevice) {
                        msgToEncrypt = dsmMessage;
                        logger.debug({ jid, targetUser }, 'Using DSM for own device');
                    }
                }
                const bytes = encodeWAMessage(msgToEncrypt);
                const mutexKey = jid;
                const node = await encryptionMutex.mutex(mutexKey, async () => {
                    const { type, ciphertext } = await signalRepository.encryptMessage({ jid, data: bytes });
                    if (type === 'pkmsg') {
                        shouldIncludeDeviceIdentity = true;
                    }
                    return {
                        tag: 'to',
                        attrs: { jid },
                        content: [
                            {
                                tag: 'enc',
                                attrs: { v: '2', type, ...(extraAttrs || {}) },
                                content: ciphertext
                            }
                        ]
                    };
                });
                return node;
            }
            catch (err) {
                logger.error({ jid, err }, 'Failed to encrypt for recipient');
                return null;
            }
        });
        const nodes = (await Promise.all(encryptionPromises)).filter(node => node !== null);
        if (recipientJids.length > 0 && nodes.length === 0) {
            throw new Boom('All encryptions failed', { statusCode: 500 });
        }
        return { nodes, shouldIncludeDeviceIdentity };
    };
    const groupRelayMutex = makeKeyedMutex();
    const resolveGroupDirectRecipients = (receivers, participants) => {
        const result = new Set();
        for (const receiver of receivers) {
            const participant = participants.find(p => areJidsSameUser(p.id, receiver) ||
                (!!p.lid && areJidsSameUser(p.lid, receiver)) ||
                (!!p.phoneNumber && areJidsSameUser(p.phoneNumber, receiver)));
            if (participant) {
                result.add(jidNormalizedUser(participant.id));
            }
        }
        return [...result];
    };
    const assertSessionsForSend = async (jids) => {
        try {
            await assertSessions(jids);
            return undefined;
        }
        catch (err) {
            logger.warn({ err, count: jids.length }, 'could not fetch every session, sending to the devices that have one');
            return err;
        }
    };
    const isOwnDevice = (deviceJid) => {
        const meLid = authState.creds.me?.lid;
        return isLidUser(deviceJid) || isHostedLidUser(deviceJid)
            ? !!meLid && areJidsSameUser(deviceJid, meLid)
            : areJidsSameUser(deviceJid, authState.creds.me.id);
    };
    const refreshMediaConn = sock.refreshMediaConn ?? localRefreshMediaConn;
    const getMediaHost = () => undefined;
    const relayMessageInternal = async (jid, message, { messageId: msgId, participant, additionalAttributes, additionalNodes, addBizAttributes, useUserDevicesCache, useCachedGroupMetadata, statusJidList, groupStatus, newsletterSubscriberOnly, newsletterMutation, newsletterMessage, newsletterReactionServerId, newsletterReactionTargetId, groupDirectReceivers, awaitServerAck }) => {
        const meId = assertMeId(authState.creds);
        const meLid = authState.creds.me?.lid;
        const isRetryResend = Boolean(participant?.jid);
        let isGroupStatusSend = false;
        let shouldIncludeDeviceIdentity = isRetryResend;
        const statusJid = 'status@broadcast';
        const { user, server } = jidDecode(jid);
        const isGroup = server === 'g.us';
        const isStatus = jid === statusJid;
        const isLid = server === 'lid';
        const isNewsletter = server === 'newsletter';
        const isGroupOrStatus = isGroup || isStatus;
        const finalJid = jid;
        msgId = msgId || generateMessageIDV2(meId);
        useUserDevicesCache = useUserDevicesCache !== false;
        useCachedGroupMetadata = useCachedGroupMetadata !== false && !isStatus;
        const participants = [];
        const destinationJid = !isStatus ? finalJid : statusJid;
        const binaryNodeContent = [];
        const devices = [];
        let reportingMessage;
        // stored before the send so a fast addon reply (vote, bot answer) already finds it
        if (!isRetryResend) {
            messageSecretStore.remember({ remoteJid: destinationJid, fromMe: true, id: msgId }, message, unixTimestampSeconds());
        }
        // the target of a revoke, cleaned up once the revoke has been sent
        const normalizedMsg = normalizeMessageContent(message);
        const statusReactionKey = isStatus
            ? (normalizedMsg?.reactionMessage?.key ?? normalizedMsg?.encReactionMessage?.targetMessageKey ?? undefined)
            : undefined;
        const isStatusReaction = isStatus && Boolean(normalizedMsg?.reactionMessage || normalizedMsg?.encReactionMessage);
        const protocolMsg = normalizedMsg?.protocolMessage;
        const revokedKey = !isRetryResend && protocolMsg?.type === proto.Message.ProtocolMessage.Type.REVOKE && protocolMsg.key?.id
            ? protocolMsg.key
            : undefined;
        const meMsg = {
            deviceSentMessage: {
                destinationJid,
                message
            },
            messageContextInfo: message.messageContextInfo
        };
        const extraAttrs = {};
        let senderKeyMemoryUpdate;
        // a retry is encrypted once, in the retry block below (WAWebSendMsgCreateDeviceStanza builds one <enc>);
        // adding the requester to the fan-out too encrypts it twice and the server rejects the stanza with 479
        if (participant && !isGroup && !isStatus) {
            additionalAttributes = { ...additionalAttributes, device_fanout: 'false' };
        }
        // H0 fix: NO outer `keys.transaction` here. Wrapping relayMessage in an
        // outer legacy transaction makes every inner `transactWith` (e.g. the
        // per-session lock in `encryptMessage`) NESTED. Nested transactWiths
        // release their per-record lock when `work()` returns but defer the
        // durable commit to the outermost transaction. While the outer is still
        // running between encrypt-release and outer-commit, a concurrent inbound
        // decrypt for the same wireJid can acquire `session:wireJid`, load the
        // pre-commit state from durable storage, advance its receiving chain,
        // and commit — clobbering the sending-chain advance the encrypt was
        // going to commit later. The bench trace shows this directly: same
        // `wireJid`, encrypt stages `BacNgC: N+1`, concurrent decrypt's commit
        // lands with `BacNgC: N` (the pre-encrypt value), and the next encrypt
        // re-emits counter N → peer reports "old counter N+1 / N".
        //
        // The inner `transactWith({ records: [{ type: 'session', id: wireJid }] })`
        // in `signalRepository.encryptMessage` is the correct serialization
        // scope: it commits atomically per encrypt and naturally serializes
        // against inbound decrypts on the same wireJid.
        await (async () => {
            const associationType = message.messageContextInfo?.messageAssociation?.associationType;
            const trackParentAck = !isRetryResend && !additionalAttributes?.edit && !newsletterMutation;
            if (isNewsletter) {
                const originalPayload = getNewsletterMediaPayload(normalizeMessageContent(message) ?? message);
                const patched = newsletterMutation === 'revoke'
                    ? {}
                    : (patchMessageBeforeSending ? await patchMessageBeforeSending(message, []) : message);
                const normalizedMessage = normalizeMessageContent(patched) ?? patched;
                if (!newsletterMutation && normalizedMessage.reactionMessage) {
                    const reactionKey = normalizedMessage.reactionMessage.key;
                    if (typeof reactionKey?.remoteJid === 'string' &&
                        jidNormalizedUser(reactionKey.remoteJid) !== jidNormalizedUser(jid)) {
                        throw new Boom('Channel reaction key must match the destination channel', { statusCode: 400 });
                    }
                    // patchMessageBeforeSending may change the target, so the saved server ID only applies to the original one
                    const savedServerId = newsletterReactionServerId && reactionKey?.id === newsletterReactionTargetId
                        ? newsletterReactionServerId
                        : undefined;
                    const serverId = reactionKey?.server_id ||
                        savedServerId ||
                        (reactionKey?.id ? newsletterServerIds?.get(newsletterAckKey(jid, reactionKey.id)) : undefined);
                    if (!serverId) {
                        throw new Boom('Channel reactions require the original server ID (server_id). Wait for the ACK or use the key from messages.update.', { statusCode: 400 });
                    }
                    const reaction = normalizedMessage.reactionMessage.text;
                    // WASmaxMessagePublishNewsletterRPC: reactions use <reaction code="..."/> (and edit="7" when revoking), not <plaintext>
                    const stanza = {
                        tag: 'message',
                        attrs: {
                            to: jid,
                            id: msgId,
                            type: 'reaction',
                            server_id: serverId,
                            ...(reaction ? {} : { edit: '7' }),
                            ...(additionalAttributes || {})
                        },
                        content: [
                            {
                                tag: 'reaction',
                                attrs: reaction ? { code: reaction } : {}
                            }
                        ]
                    };
                    logger.debug({ msgId, serverId }, `sending newsletter reaction to ${jid}`);
                    await sendWithAckTracking(stanza, true, false);
                    // the server accepted it. The reaction keeps its own key: server_id belongs to the post.
                    if (newsletterMessage) {
                        newsletterMessage.status = WAMessageStatus.SERVER_ACK;
                    }
                    return;
                }
                const mediaType = normalizedMessage.extendedTextMessage?.matchedText?.trim()
                    ? 'url'
                    : normalizedMessage.ptvMessage
                        ? 'ptv'
                        : getMediaType(normalizedMessage);
                const isMedia = NEWSLETTER_MEDIA_TYPES.has(mediaType);
                // A hook can clone a media payload or replace its upload in place,
                // so the handle is used only while the sent payload still points at its upload.
                const payload = getNewsletterMediaPayload(normalizedMessage);
                const entry = (payload && newsletterMediaHandles.get(payload)) ||
                    (originalPayload && newsletterMediaHandles.get(originalPayload));
                const handle = entry && payload && isSameNewsletterUpload(entry, payload) ? entry.handle : undefined;
                const pollCreation = normalizedMessage.pollCreationMessage ??
                    normalizedMessage.pollCreationMessageV2 ??
                    normalizedMessage.pollCreationMessageV3 ??
                    normalizedMessage.pollCreationMessageV5 ??
                    normalizedMessage.pollCreationMessageV6;
                const isPollResult = !!(normalizedMessage.pollResultSnapshotMessage || normalizedMessage.pollResultSnapshotMessageV3);
                const type = isMedia
                    ? 'media'
                    : newsletterMutation
                        ? 'text'
                        : pollCreation || isPollResult
                            ? 'poll'
                            : getMessageType(patched);
                // WA Web merges every meta attribute into one <meta> child.
                const meta = {};
                if (!newsletterMutation && pollCreation) {
                    meta.polltype = 'creation';
                    meta.contenttype = pollCreation.pollContentType === proto.Message.PollContentType.IMAGE ? 'image' : 'text';
                }
                else if (!newsletterMutation && isPollResult) {
                    meta.polltype = 'result_snapshot';
                }
                const associationType = patched.messageContextInfo?.messageAssociation?.associationType;
                const wireAssociation = typeof associationType === 'number' ? newsletterAssociationTypes[associationType] : undefined;
                if (!newsletterMutation && isMedia && wireAssociation) {
                    meta.message_association_type = wireAssociation;
                }
                if (newsletterSubscriberOnly === true && (type === 'text' || isMedia || pollCreation || isPollResult)) {
                    meta.is_wamo_sub = 'true';
                }
                if (Object.keys(meta).length) {
                    binaryNodeContent.push({ tag: 'meta', attrs: meta });
                }
                binaryNodeContent.push({
                    tag: 'plaintext',
                    attrs: isMedia ? { mediatype: mediaType } : {},
                    ...(newsletterMutation === 'revoke' ? {} : { content: encodeNewsletterMessage(patched) })
                });
                const stanza = {
                    tag: 'message',
                    attrs: {
                        to: jid,
                        id: msgId,
                        type,
                        ...(!newsletterMutation && isMedia && handle ? { media_id: handle } : {}),
                        ...(newsletterMutation ? { edit: newsletterMutation === 'edit' ? '3' : '8' } : {}),
                        ...(additionalAttributes || {})
                    },
                    content: binaryNodeContent
                };
                logger.debug({ msgId }, `sending newsletter message to ${jid}`);
                const serverId = await sendWithAckTracking(stanza, !!newsletterMutation, trackParentAck);
                if (serverId && newsletterMessage) {
                    newsletterMessage.key.server_id = serverId;
                    newsletterMessage.status = WAMessageStatus.SERVER_ACK;
                }
                return;
            }
            const mediaType = getEncMediaType(message);
            if (associationType === AssociationType.HD_IMAGE_DUAL_UPLOAD) {
                binaryNodeContent.push({ tag: 'meta', attrs: { message_association_type: 'hd_image_dual_upload' } });
            }
            // WA Web marks view once media on the stanza too, not only in the protobuf (WAWebSendMsgMetaNode)
            if (isViewOnceMedia(message)) {
                binaryNodeContent.push({ tag: 'meta', attrs: { view_once: 'true' } });
            }
            if (mediaType) {
                extraAttrs['mediatype'] = mediaType;
            }
            // WA Web tags native flow responses so the receiver can match them to the flow (WAWebBackendJobsCommon)
            const nativeFlowResponseName = normalizeMessageContent(message)?.interactiveResponseMessage?.nativeFlowResponseMessage?.name;
            if (nativeFlowResponseName) {
                extraAttrs['native_flow_name'] = nativeFlowResponseName;
            }
            if (shouldHideDecryptFail(message)) {
                extraAttrs['decrypt-fail'] = 'hide';
            }
            if (isGroupOrStatus && !isRetryResend) {
                const [groupData, senderKeyMap] = await Promise.all([
                    (async () => {
                        // a group direct send checks its receivers against the live roster, not a cache that can lag
                        let groupData = !groupDirectReceivers && useCachedGroupMetadata && cachedGroupMetadata
                            ? await cachedGroupMetadata(jid)
                            : undefined; // todo: should we rely on the cache specially if the cache is outdated and the metadata has new fields?
                        if (groupData && Array.isArray(groupData?.participants)) {
                            logger.trace({ jid, participants: groupData.participants.length }, 'using cached group metadata');
                        }
                        else if (!isStatus) {
                            groupData = await groupMetadata(jid); // TODO: start storing group participant list + addr mode in Signal & stop relying on this
                        }
                        return groupData;
                    })(),
                    (async () => {
                        if (!participant && !isStatus) {
                            // what if sender memory is less accurate than the cached metadata
                            // on participant change in group, we should do sender memory manipulation
                            const result = await authState.keys.get('sender-key-memory', [jid]); // TODO: check out what if the sender key memory doesn't include the LID stuff now?
                            return { ...(result[jid] || {}) };
                        }
                        return {};
                    })()
                ]);
                const participantsList = groupData ? groupData.participants.map(p => p.id) : [];
                if (groupData?.ephemeralDuration && groupData.ephemeralDuration > 0) {
                    additionalAttributes = {
                        ...additionalAttributes,
                        expiration: groupData.ephemeralDuration.toString()
                    };
                }
                if (isStatus && statusJidList) {
                    participantsList.push(...statusJidList);
                }
                if (isGroup) {
                    additionalAttributes = {
                        ...additionalAttributes,
                        addressing_mode: groupData?.addressingMode || 'lid'
                    };
                }
                if (isGroup && groupDirectReceivers) {
                    const groupAddressingMode = additionalAttributes?.['addressing_mode'] || 'lid';
                    const meForGroup = jidNormalizedUser(groupAddressingMode === 'lid' && meLid ? meLid : meId);
                    // WAWebGroupHistorySendGroupMsgJobUtils: only receivers that are participants, plus me
                    const groupParticipants = groupData?.participants || [];
                    // the bundle and its notice already name every receiver, so one that left in the meantime fails the send
                    const departed = groupDirectReceivers.filter(receiver => !resolveGroupDirectRecipients([receiver], groupParticipants).length);
                    if (departed.length) {
                        throw new Boom('some receivers are no longer participants of the group', {
                            statusCode: 409,
                            data: { receivers: departed }
                        });
                    }
                    const recipients = resolveGroupDirectRecipients(groupDirectReceivers, groupParticipants);
                    if (!recipients.length) {
                        throw new Boom('no receivers given for a group direct send', { statusCode: 400 });
                    }
                    const groupDevices = await getUSyncDevices([...recipients, meForGroup], !!useUserDevicesCache, false);
                    const { user: mePnUser } = jidDecode(meId);
                    const meLidUser = meLid ? jidDecode(meLid).user : undefined;
                    const meRecipients = [];
                    const otherRecipients = [];
                    for (const device of groupDevices) {
                        if (device.jid === meId || device.jid === meLid || isJidBot(device.jid)) {
                            continue;
                        }
                        if (device.user === mePnUser || device.user === meLidUser) {
                            meRecipients.push(device.jid);
                        }
                        else {
                            otherRecipients.push(device.jid);
                        }
                    }
                    const sessionError = await assertSessionsForSend([...meRecipients, ...otherRecipients]);
                    const [meResult, otherResult] = await Promise.all([
                        // our other devices only get a copy, unless they are the destination
                        createParticipantNodes(meRecipients, meMsg, extraAttrs, undefined, !!otherRecipients.length),
                        createParticipantNodes(otherRecipients, message, extraAttrs)
                    ]).catch((err) => {
                        throw sessionError ?? err;
                    });
                    // every receiver needs at least one device node, or the bundle would name a receiver it never reached
                    const deliveredUsers = new Set(otherResult.nodes.map(node => jidDecode(node.attrs.jid)?.user));
                    const undelivered = recipients.filter(recipient => {
                        const recipientUser = jidDecode(recipient)?.user;
                        return recipientUser !== mePnUser && recipientUser !== meLidUser && !deliveredUsers.has(recipientUser);
                    });
                    if (undelivered.length) {
                        throw new Boom('could not encrypt the message for every receiver', {
                            statusCode: 500,
                            data: { receivers: undelivered }
                        });
                    }
                    participants.push(...meResult.nodes, ...otherResult.nodes);
                    shouldIncludeDeviceIdentity =
                        shouldIncludeDeviceIdentity ||
                            meResult.shouldIncludeDeviceIdentity ||
                            otherResult.shouldIncludeDeviceIdentity;
                    // a bundle carries per-message tokens instead (WAWebReportingTokenUtils.genReportingTokenBodyForStanza)
                    reportingMessage = undefined;
                    // WAWebSendMsgCreateFanoutStanza adds an empty skmsg <enc> to group direct sends
                    binaryNodeContent.push({ tag: 'enc', attrs: { v: '2', type: 'skmsg', ...extraAttrs } });
                }
                else if (isStatusReaction) {
                    // WAWebSendStatusReactionAction + WAWebEncryptAndSendStatusMsg.encryptAndSendStatusDirectMsg:
                    // status reactions/likes fan out pairwise (GROUP_DIRECT) to the status poster and our own
                    // other devices with an empty skmsg <enc>, never via sender-key broadcast.
                    const meForStatus = jidNormalizedUser(meLid || meId);
                    const rawTargets = [];
                    if (statusReactionKey?.participant) {
                        rawTargets.push(statusReactionKey.participant);
                    }
                    else if (statusReactionKey?.fromMe) {
                        rawTargets.push(meForStatus);
                    }
                    else if (statusJidList?.length) {
                        rawTargets.push(...statusJidList);
                    }
                    if (!rawTargets.length) {
                        throw new Boom('Status reaction requires the status participant in key.participant or statusJidList', {
                            statusCode: 400
                        });
                    }
                    // WAWebLidStatusMigrationUtils.matWidConvert: resolve PN targets to LID when mapped, else keep PN
                    const resolvedTargets = await Promise.all(rawTargets.map(async (target) => {
                        const normalized = jidNormalizedUser(target);
                        if (isOwnDevice(normalized)) {
                            return meForStatus;
                        }
                        if (isPnUser(normalized)) {
                            const lid = await getLIDForPN(normalized).catch(() => null);
                            if (lid) {
                                return jidNormalizedUser(lid);
                            }
                        }
                        return normalized;
                    }));
                    const targetUsers = [...new Set([...resolvedTargets, meForStatus])];
                    const statusDevices = await getUSyncDevices(targetUsers, !!useUserDevicesCache, false);
                    const meRecipients = [];
                    const otherRecipients = [];
                    const seenDevices = new Set();
                    for (const device of statusDevices) {
                        const deviceJid = device.jid;
                        if (seenDevices.has(deviceJid) ||
                            deviceJid === meId ||
                            (meLid && deviceJid === meLid) ||
                            isJidBot(deviceJid) ||
                            isHostedLidUser(deviceJid) ||
                            isHostedPnUser(deviceJid) ||
                            device.device === 99) {
                            continue;
                        }
                        seenDevices.add(deviceJid);
                        if (isOwnDevice(deviceJid)) {
                            meRecipients.push(deviceJid);
                        }
                        else {
                            otherRecipients.push(deviceJid);
                        }
                    }
                    const sessionError = await assertSessionsForSend([...meRecipients, ...otherRecipients]);
                    const [meResult, otherResult] = await Promise.all([
                        createParticipantNodes(meRecipients, meMsg, extraAttrs, undefined, !!otherRecipients.length),
                        createParticipantNodes(otherRecipients, message, extraAttrs)
                    ]).catch((err) => {
                        throw sessionError ?? err;
                    });
                    participants.push(...meResult.nodes, ...otherResult.nodes);
                    shouldIncludeDeviceIdentity =
                        shouldIncludeDeviceIdentity ||
                            meResult.shouldIncludeDeviceIdentity ||
                            otherResult.shouldIncludeDeviceIdentity;
                    reportingMessage = undefined;
                    // WAWebSendMsgCreateFanoutStanza / WAWebStatusPublishRequestArgs: empty skmsg <enc>
                    binaryNodeContent.push({ tag: 'enc', attrs: { v: '2', type: 'skmsg' } });
                }
                else {
                    const additionalDevices = await getUSyncDevices(participantsList, !!useUserDevicesCache, false);
                    devices.push(...additionalDevices);
                    const patched = await patchMessageBeforeSending(message);
                    if (Array.isArray(patched)) {
                        throw new Boom('Per-jid patching is not supported in groups');
                    }
                    const bytes = encodeWAMessage(patched);
                    reportingMessage = patched;
                    const groupAddressingMode = additionalAttributes?.['addressing_mode'] || groupData?.addressingMode || 'lid';
                    const groupSenderIdentity = groupAddressingMode === 'lid' && meLid ? meLid : meId;
                    const { ciphertext, senderKeyDistributionMessage } = await signalRepository.encryptGroupMessage({
                        group: destinationJid,
                        data: bytes,
                        meId: groupSenderIdentity
                    });
                    const senderKeyRecipients = [];
                    const anyDeviceHasKey = devices.some(device => !!senderKeyMap[device.jid]);
                    for (const device of devices) {
                        const deviceJid = device.jid;
                        const hasKey = !!senderKeyMap[deviceJid];
                        if ((!hasKey || !!participant) &&
                            !isHostedLidUser(deviceJid) &&
                            !isHostedPnUser(deviceJid) &&
                            device.device !== 99) {
                            //todo: revamp all this logic
                            // the goal is to follow with what I said above for each group, and instead of a true false map of ids, we can set an array full of those the app has already sent pkmsgs
                            senderKeyRecipients.push(deviceJid);
                            senderKeyMap[deviceJid] = true;
                        }
                    }
                    if (senderKeyRecipients.length) {
                        logger.debug({ senderKeyJids: senderKeyRecipients }, 'sending new sender key');
                        const senderKeyMsg = {
                            senderKeyDistributionMessage: {
                                axolotlSenderKeyDistributionMessage: senderKeyDistributionMessage,
                                groupId: destinationJid
                            }
                        };
                        const sessionError = await assertSessionsForSend(senderKeyRecipients);
                        // devices that got no sender key stay out of sender-key-memory, so a later send keys them
                        const result = await createParticipantNodes(senderKeyRecipients, senderKeyMsg, extraAttrs).catch((err) => {
                            // with no device able to decrypt the skmsg, the send has failed
                            if (!anyDeviceHasKey) {
                                throw sessionError ?? err;
                            }
                            logger.warn({ err, count: senderKeyRecipients.length }, 'could not send the sender key to any new device');
                            return { nodes: [], shouldIncludeDeviceIdentity: false };
                        });
                        shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || result.shouldIncludeDeviceIdentity;
                        participants.push(...result.nodes);
                        senderKeyMemoryUpdate = result.nodes.length
                            ? Object.fromEntries(result.nodes.map(node => [node.attrs.jid, true]))
                            : undefined;
                    }
                    binaryNodeContent.push({
                        tag: 'enc',
                        attrs: { v: '2', type: 'skmsg', ...extraAttrs },
                        content: ciphertext
                    });
                }
            }
            else {
                // ADDRESSING CONSISTENCY: Match own identity to conversation context
                // TODO: investigate if this is true
                let ownId = meId;
                if (isLid && meLid) {
                    ownId = meLid;
                    logger.debug({ to: jid, ownId }, 'Using LID identity for @lid conversation');
                }
                else {
                    logger.debug({ to: jid, ownId }, 'Using PN identity for @s.whatsapp.net conversation');
                }
                const { user: ownUser } = jidDecode(ownId);
                if (!participant) {
                    const patchedForReporting = await patchMessageBeforeSending(message, [jid]);
                    reportingMessage = Array.isArray(patchedForReporting)
                        ? patchedForReporting.find(item => item.recipientJid === jid) || patchedForReporting[0]
                        : patchedForReporting;
                }
                if (!isRetryResend) {
                    const targetUserServer = isLid ? 'lid' : 's.whatsapp.net';
                    devices.push({
                        user,
                        device: 0,
                        jid: jidEncode(user, targetUserServer, 0) // rajeh, todo: this entire logic is convoluted and weird.
                    });
                    if (user !== ownUser) {
                        const ownUserServer = isLid ? 'lid' : 's.whatsapp.net';
                        const ownUserForAddressing = isLid && meLid ? jidDecode(meLid).user : jidDecode(meId).user;
                        devices.push({
                            user: ownUserForAddressing,
                            device: 0,
                            jid: jidEncode(ownUserForAddressing, ownUserServer, 0)
                        });
                    }
                    if (additionalAttributes?.['category'] !== 'peer') {
                        // Clear placeholders and enumerate actual devices
                        devices.length = 0;
                        // Use conversation-appropriate sender identity
                        const senderIdentity = isLid && meLid
                            ? jidEncode(jidDecode(meLid)?.user, 'lid', undefined)
                            : jidEncode(jidDecode(meId)?.user, 's.whatsapp.net', undefined);
                        // Enumerate devices for sender and target with consistent addressing
                        const sessionDevices = await getUSyncDevices([senderIdentity, jid], true, false);
                        devices.push(...sessionDevices);
                        logger.debug({
                            deviceCount: devices.length,
                            devices: devices.map(d => `${d.user}:${d.device}@${jidDecode(d.jid)?.server}`)
                        }, 'Device enumeration complete with unified addressing');
                    }
                }
                const allRecipients = [];
                const meRecipients = [];
                const otherRecipients = [];
                for (const { jid } of devices) {
                    const isExactSenderDevice = jid === meId || (meLid && jid === meLid);
                    if (isExactSenderDevice) {
                        logger.debug({ jid, meId, meLid }, 'Skipping exact sender device (whatsmeow pattern)');
                        continue;
                    }
                    if (isOwnDevice(jid)) {
                        meRecipients.push(jid);
                    }
                    else {
                        otherRecipients.push(jid);
                    }
                    allRecipients.push(jid);
                }
                const sessionError = await assertSessionsForSend(allRecipients);
                const [{ nodes: meNodes, shouldIncludeDeviceIdentity: s1 }, { nodes: otherNodes, shouldIncludeDeviceIdentity: s2 }] = await Promise.all([
                    // For own devices: use DSM if available (1:1 chats only).
                    // They only get a copy, unless they are the destination.
                    createParticipantNodes(meRecipients, meMsg || message, extraAttrs, undefined, !!otherRecipients.length),
                    createParticipantNodes(otherRecipients, message, extraAttrs, meMsg)
                ]).catch((err) => {
                    throw sessionError ?? err;
                });
                participants.push(...meNodes);
                participants.push(...otherNodes);
                if (meRecipients.length > 0 || otherRecipients.length > 0) {
                    extraAttrs['phash'] = generateParticipantHashV2([...meRecipients, ...otherRecipients]);
                }
                shouldIncludeDeviceIdentity = shouldIncludeDeviceIdentity || s1 || s2;
            }
            if (isRetryResend) {
                const isMe = isOwnDevice(participant.jid);
                let messageToSend = message;
                if (isGroupOrStatus && !isStatusReaction) {
                    let groupSenderIdentity;
                    if (meLid && (await signalRepository.hasSenderKey({ group: destinationJid, meId: meLid }))) {
                        groupSenderIdentity = meLid;
                    }
                    else if (await signalRepository.hasSenderKey({ group: destinationJid, meId })) {
                        groupSenderIdentity = meId;
                    }
                    if (groupSenderIdentity) {
                        try {
                            const skdm = await signalRepository.getSenderKeyDistributionMessage({
                                group: destinationJid,
                                meId: groupSenderIdentity
                            });
                            messageToSend = {
                                ...message,
                                senderKeyDistributionMessage: {
                                    groupId: destinationJid,
                                    axolotlSenderKeyDistributionMessage: skdm
                                }
                            };
                        }
                        catch (err) {
                            logger.warn({ err, jid: destinationJid }, 'failed to build SKDM for retry, sending without it');
                        }
                    }
                }
                const encodedMessageToSend = isMe
                    ? encodeWAMessage({
                        deviceSentMessage: {
                            destinationJid,
                            message: messageToSend
                        }
                    })
                    : encodeWAMessage(messageToSend);
                // WAWebHandleRetryRequest ensures the requester's session before resending
                await assertSessions([participant.jid]);
                const { type, ciphertext: encryptedContent } = await signalRepository.encryptMessage({
                    data: encodedMessageToSend,
                    jid: participant.jid
                });
                binaryNodeContent.push({
                    tag: 'enc',
                    attrs: {
                        v: '2',
                        type,
                        count: participant.count.toString(),
                        // the same enc attributes as the first send; phash describes a fan-out, not this resend
                        ...(extraAttrs['mediatype'] ? { mediatype: extraAttrs['mediatype'] } : {}),
                        ...(extraAttrs['decrypt-fail'] ? { 'decrypt-fail': extraAttrs['decrypt-fail'] } : {})
                    },
                    content: encryptedContent
                });
            }
            if (participants.length) {
                if (additionalAttributes?.['category'] === 'peer') {
                    const peerNode = participants[0]?.content?.[0];
                    if (peerNode) {
                        binaryNodeContent.push(peerNode); // push only enc
                    }
                }
                else {
                    binaryNodeContent.push({
                        tag: 'participants',
                        attrs: {},
                        content: participants
                    });
                }
            }
            const stanza = {
                tag: 'message',
                attrs: {
                    id: msgId,
                    to: destinationJid,
                    type: getMessageType(message),
                    ...(additionalAttributes || {})
                },
                content: binaryNodeContent
            };
            // if the participant to send to is explicitly specified (generally retry recp)
            // ensure the message is only sent to that person
            // if a retry receipt is sent to everyone -- it'll fail decryption for everyone else who received the msg
            if (participant) {
                if (isJidGroup(destinationJid) || isStatusReaction) {
                    stanza.attrs.to = destinationJid;
                    stanza.attrs.participant = participant.jid;
                }
                else if (isOwnDevice(participant.jid)) {
                    // our other devices learn the chat from recipient, whether they are addressed by PN or LID
                    stanza.attrs.to = participant.jid;
                    stanza.attrs.recipient = destinationJid;
                }
                else {
                    stanza.attrs.to = participant.jid;
                }
            }
            else {
                stanza.attrs.to = destinationJid;
            }
            if (shouldIncludeDeviceIdentity) {
                ;
                stanza.content.push({
                    tag: 'device-identity',
                    attrs: {},
                    content: encodeSignedDeviceIdentity(authState.creds.account, true)
                });
                logger.debug({ jid }, 'adding device identity');
            }
            if (!isNewsletter &&
                !isRetryResend &&
                reportingMessage?.messageContextInfo?.messageSecret &&
                shouldIncludeReportingToken(reportingMessage)) {
                try {
                    const encoded = encodeWAMessage(reportingMessage);
                    const reportingKey = {
                        id: msgId,
                        fromMe: true,
                        remoteJid: destinationJid,
                        participant: participant?.jid
                    };
                    const reportingNode = await getMessageReportingToken(encoded, reportingMessage, reportingKey);
                    if (reportingNode) {
                        ;
                        stanza.content.push(reportingNode);
                        logger.trace({ jid }, 'added reporting token to message');
                    }
                }
                catch (error) {
                    logger.warn({ jid, trace: error?.stack }, 'failed to attach reporting token');
                }
            }
            // WA Web never attaches tctoken to peer (AppStateSync) messages — server rejects with 479
            const isPeerMessage = additionalAttributes?.['category'] === 'peer';
            const is1on1Send = !isGroup && !isRetryResend && !isStatus && !isNewsletter && !isPeerMessage;
            // Resolve destination to LID for tctoken storage — matches Signal session key pattern
            const tcTokenJid = is1on1Send ? await resolveTcTokenJid(destinationJid, getLIDForPN) : destinationJid;
            const contactTcTokenData = is1on1Send ? await authState.keys.get('tctoken', [tcTokenJid]) : {};
            const existingTokenEntry = contactTcTokenData[tcTokenJid];
            let tcTokenBuffer = existingTokenEntry?.token;
            // Treat expired tokens the same as missing — clear from cache
            if (tcTokenBuffer?.length && isTcTokenExpired(existingTokenEntry?.timestamp)) {
                logger.debug({ jid: destinationJid, timestamp: existingTokenEntry?.timestamp }, 'tctoken expired, clearing');
                tcTokenBuffer = undefined;
                // Preserve senderTimestamp so the fire-and-forget issuance dedupe survives cleanup.
                const cleared = existingTokenEntry?.senderTimestamp !== undefined
                    ? { token: Buffer.alloc(0), senderTimestamp: existingTokenEntry.senderTimestamp }
                    : null;
                try {
                    await authState.keys.set({ tctoken: { [tcTokenJid]: cleared } });
                }
                catch (err) {
                    logger.debug({ jid: destinationJid, err: err?.message }, 'failed to persist tctoken expiry cleanup');
                }
            }
            if (tcTokenBuffer?.length && sock.serverProps.privacyTokenOn1to1) {
                ;
                stanza.content.push({
                    tag: 'tctoken',
                    attrs: {},
                    content: tcTokenBuffer
                });
            }
            let alreadyHasBizNode = false;
            if (additionalNodes && additionalNodes.length > 0) {
                ;
                stanza.content.push(...additionalNodes);
                alreadyHasBizNode = !addBizAttributes && additionalNodes.some(node => node.tag === 'biz');
            }
            // Biz binary node: required for buttons/list/template/native-flow messages
            // to render, and for the secureMetaServiceLabel biz shelf.
            const normalizedMsg = normalizeMessageContent(message);
            if (normalizedMsg &&
                ((!alreadyHasBizNode && shouldIncludeBizBinaryNode(normalizedMsg)) || addBizAttributes)) {
                ;
                stanza.content.push(getBizBinaryNode(normalizedMsg));
            }
            // Retries resend the stored post, so the wrapper alone also marks it (WAWebHandleRetryRequest)
            isGroupStatusSend = isGroup && (!!groupStatus || hasGroupStatusWrapper(message));
            if (isGroupStatusSend) {
                const content = stanza.content;
                const meta = content.find(node => node.tag === 'meta');
                if (meta) {
                    meta.attrs.is_group_status = 'true';
                }
                else {
                    content.push({ tag: 'meta', attrs: { is_group_status: 'true' } });
                }
            }
            // WAWebSendMsgMetaNode / WAWebStatusPublishRequestArgs: status reactions carry <meta content_type="add_on">
            if (isStatusReaction) {
                const content = stanza.content;
                const meta = content.find(node => node.tag === 'meta');
                if (meta) {
                    meta.attrs.content_type = 'add_on';
                }
                else {
                    content.push({ tag: 'meta', attrs: { content_type: 'add_on' } });
                }
            }
            logger.debug({ msgId }, `sending message to ${participants.length} devices`);
            if (trackParentAck) {
                await sendWithAckTracking(stanza, !!awaitServerAck, true);
            }
            else {
                await sendNode(stanza);
            }
            // Mark devices as holding the sender key only after the distribution was sent.
            if (senderKeyMemoryUpdate) {
                try {
                    await authState.keys.transaction(async () => {
                        const current = await authState.keys.get('sender-key-memory', [jid]);
                        await authState.keys.set({
                            'sender-key-memory': { [jid]: { ...current[jid], ...senderKeyMemoryUpdate } }
                        });
                    }, `sender-key-memory:${jid}`);
                }
                catch (err) {
                    logger.warn({ msgId, err }, 'message sent but sender-key delivery markers could not be saved');
                }
            }
            // WA Web skips protocol messages (TcTokenChatAction: isRegularUser).
            if (is1on1Send && !normalizeMessageContent(message)?.protocolMessage) {
                void issueTcTokenIfNeeded(tcTokenSocket, destinationJid, logger);
            }
            // Add message to retry cache if enabled
            if (messageRetryManager && !participant) {
                // addons are not wrapped, so keep the flag for retries (WAWebAddonRetryRequestUtils)
                messageRetryManager.addRecentMessage(destinationJid, msgId, message, { groupStatus: isGroupStatusSend });
            }
            if (revokedKey?.id) {
                // WhatsApp Web drops the secret of a message it revokes. Done only after the send,
                // so a revoke that fails to go out leaves the message usable
                void messageSecretStore.forget([{ ...revokedKey, remoteJid: destinationJid }]);
                // a retry receipt for the revoked message must not resend its content
                messageRetryManager?.deleteRecentMessage(destinationJid, revokedKey.id);
            }
        })();
        return msgId;
    };
    const relayMessage = (jid, message, options) => {
        if (isJidGroup(jid) || isJidStatusBroadcast(jid)) {
            // Keep sender-key chain order and sender-key memory updates in wire order per group.
            return groupRelayMutex.mutex(jid, () => relayMessageInternal(jid, message, options));
        }
        return relayMessageInternal(jid, message, options);
    };
    const resetGroupSenderKeyMemory = (jid) => groupRelayMutex.mutex(jid, () => authState.keys.transaction(async () => authState.keys.set({ 'sender-key-memory': { [jid]: null } }), `sender-key-memory:${jid}`));
    const ackTimeout = config.defaultQueryTimeoutMs;
    const ackRetention = 2 * (ackTimeout || 60000);
    const waitForAck = async (entry) => {
        if (!ackTimeout) {
            entry.cancelExpiry?.();
        }
        entry.waiters = (entry.waiters ?? 0) + 1;
        let ack;
        try {
            ack = await promiseTimeout(ackTimeout, resolve => {
                void entry.result.then(resolve);
            });
        }
        finally {
            entry.waiters--;
            if (!entry.waiters && entry.expired) {
                entry.finish();
            }
        }
        if (ack instanceof Boom) {
            throw ack;
        }
        assertNodeErrorFree(ack);
        if (ack.attrs.error) {
            throw new Boom('Server rejected the message', { statusCode: Number(ack.attrs.error) || 502 });
        }
    };
    const sendWithAckTracking = async (stanza, mutation, trackParentAck) => {
        // Both channels and caller-supplied message IDs can reuse an ID across destinations.
        const jid = stanza.attrs.to;
        const key = messageAckKey(jid, stanza.attrs.id);
        const isNewsletter = isJidNewsletter(jid);
        const pending = pendingMessageAcks.get(key);
        if (mutation && pending && !pending.mutation) {
            await waitForAck(pending);
        }
        if (pendingMessageAcks.has(key)) {
            if (!isNewsletter) {
                await sendNode(stanza);
                return;
            }
            throw new Boom('A channel operation is already awaiting acknowledgement for this message', { statusCode: 409 });
        }
        if (isNewsletter && !mutation) {
            newsletterServerIds?.delete(key);
        }
        let response;
        let settled = false;
        let finish;
        const result = new Promise(resolve => {
            finish = ack => {
                if (settled)
                    return;
                settled = true;
                response = ack;
                clearTimeout(expiry);
                if (pendingMessageAcks.get(key) === entry) {
                    pendingMessageAcks.delete(key);
                }
                resolve(ack ??
                    new Boom(isNewsletter
                        ? 'Timed out waiting for a channel acknowledgement'
                        : 'Timed out waiting for a message acknowledgement', {
                        statusCode: DisconnectReason.timedOut
                    }));
            };
        });
        // A child may still be waiting when query timeouts are disabled.
        // A child that is still waiting keeps the entry until its own deadline.
        const expire = () => {
            if (entry.waiters) {
                entry.expired = true;
            }
            else {
                finish();
            }
        };
        const expiry = trackParentAck && !ackTimeout ? undefined : setTimeout(expire, ackRetention);
        expiry?.unref();
        const entry = { mutation, result, finish, cancelExpiry: () => clearTimeout(expiry) };
        pendingMessageAcks.set(key, entry);
        try {
            const sending = sendNode(stanza);
            await (mutation ? Promise.all([sending, waitForAck(entry)]) : sending);
        }
        catch (err) {
            const retainMutation = mutation && err instanceof Boom && err.output.statusCode === DisconnectReason.timedOut;
            if (!retainMutation && pendingMessageAcks.get(key) === entry) {
                finish();
            }
            throw err;
        }
        // Use only the ACK captured by this send, even if the same ID has since been reused.
        if (response && !(response instanceof Boom) && !response.attrs.error && !getBinaryNodeChild(response, 'error')) {
            return response.attrs.server_id;
        }
    };
    const getMessageType = (message) => {
        const normalizedMessage = normalizeMessageContent(message);
        if (!normalizedMessage)
            return 'text';
        if (normalizedMessage.reactionMessage || normalizedMessage.encReactionMessage) {
            return 'reaction';
        }
        if (normalizedMessage.pollCreationMessage ||
            normalizedMessage.pollCreationMessageV2 ||
            normalizedMessage.pollCreationMessageV3 ||
            normalizedMessage.pollUpdateMessage ||
            normalizedMessage.pollAddOptionMessage) {
            return 'poll';
        }
        if (normalizedMessage.eventMessage) {
            return 'event';
        }
        if (getMediaType(normalizedMessage) !== '') {
            return 'media';
        }
        return 'text';
    };
    const getMediaType = (message) => {
        if (message.imageMessage) {
            return 'image';
        }
        else if (message.videoMessage) {
            return message.videoMessage.gifPlayback ? 'gif' : 'video';
        }
        else if (message.audioMessage) {
            return message.audioMessage.ptt ? 'ptt' : 'audio';
        }
        else if (message.contactMessage) {
            return 'vcard';
        }
        else if (message.documentMessage) {
            return 'document';
        }
        else if (message.contactsArrayMessage) {
            return 'contact_array';
        }
        else if (message.liveLocationMessage) {
            return 'livelocation';
        }
        else if (message.stickerMessage) {
            return 'sticker';
        }
        else if (message.listMessage) {
            return 'list';
        }
        else if (message.listResponseMessage) {
            return 'list_response';
        }
        else if (message.buttonsResponseMessage) {
            return 'buttons_response';
        }
        else if (message.orderMessage) {
            return 'order';
        }
        else if (message.productMessage) {
            return 'product';
        }
        else if (message.interactiveResponseMessage) {
            return 'native_flow_response';
        }
        else if (message.groupInviteMessage) {
            return 'url';
        }
        return '';
    };
    const issuePrivacyTokens = async (jids, timestamp) => {
        const t = (timestamp ?? unixTimestampSeconds()).toString();
        const result = await query({
            tag: 'iq',
            attrs: {
                to: S_WHATSAPP_NET,
                type: 'set',
                xmlns: 'privacy'
            },
            content: [
                {
                    tag: 'tokens',
                    attrs: {},
                    content: jids.map(jid => ({
                        tag: 'token',
                        attrs: {
                            jid: jidNormalizedUser(jid),
                            t,
                            type: 'trusted_contact'
                        }
                    }))
                }
            ]
        });
        return result;
    };
    const tcTokenSocket = { authState, signalRepository, serverProps: sock.serverProps, issuePrivacyTokens };
    const waUploadToServer = getWAUploadToServer(config, refreshMediaConn);
    const reportDeps = {
        query,
        meJid: authState.creds.me?.id,
        updateBlockStatus: sock.updateBlockStatus
    };
    const paymentDeps = {
        relayMessage,
        userJid: authState.creds.me?.id,
        meJid: authState.creds.me?.id
    };
    /**
     * Report spam for a list of messages, or report a whole contact/group/channel
     * (one IQ per message, one result per message).
     */
    const reportSpamSocket = ((targetOrMessages, options = {}) => typeof targetOrMessages === 'string'
        ? reportTarget(targetOrMessages, reportDeps, options)
        : reportSpam(targetOrMessages, reportDeps, options));
    const waitForMsgMediaUpdate = bindWaitForEvent(ev, 'messages.media-update');
    registerSocketEndHandler(() => {
        if (!config.userDevicesCache && userDevicesCache.close) {
            userDevicesCache.close();
        }
        mediaConn = undefined;
        if (messageRetryManager) {
            messageRetryManager.clear();
        }
    });
    const emitOwnMessage = (fullMsg) => {
        if (config.emitOwnEvents) {
            // Detached on purpose — `relayMessage` already returned. The
            // upsert is a best-effort projection into the local event
            // stream. Stage 9: route through `runDetached` so a
            // rejection becomes a structured `error` log instead of an
            // `unhandledRejection`.
            process.nextTick(() => runDetached(() => 
            // Stage 10: keyed-mutex variant. The upsert is a
            // per-chat operation (appends to that chat's
            // history projection), so we acquire under the
            // outgoing chat's remoteJid — same key the
            // inbound receive path uses, ensuring upsertMessage
            // ordering stays consistent with any concurrent
            // inbound message for the same chat.
            messageMutex.mutex(fullMsg.key.remoteJid ?? '__no-chat__', () => upsertMessage(fullMsg, 'append')), logger, { op: 'emitOwnEvents.upsertMessage', msgId: fullMsg.key.id }));
        }
    };
    /**
     * Sends recent group messages to new members, like WhatsApp's "Send message history".
     *
     * Baileys keeps no message store, so the app passes the messages it has for the group.
     * The ones WA Web would share are picked (last 30 days, at most 100, supported types),
     * packed into a GroupHistory bundle, zlib compressed, encrypted and uploaded as
     * `group-history` media. The MessageHistoryBundle message goes to the receivers and my
     * other devices only, with pairwise sessions (WAWebSendGroupDirectJob). After the server
     * acknowledges it, a MessageHistoryNotice goes to the whole group.
     *
     * WhatsApp only lets admins send history, or every member when the group's
     * `memberShareGroupHistoryMode` is `all_member_share`.
     *
     * Baileys does not remember who already received the history: every call sends to
     * every receiver given. Apps that want to send it once per member track that
     * themselves, for example from the `historyReceivers` of sent and received
     * bundles and notices.
     */
    /**
     * Download helpers that auto-inject the per-socket `mediaHost` (the
     * hostname WhatsApp returned in the last `media_conn` IQ — see
     * `refreshMediaConn` above). Routing downloads through the assigned
     * host avoids hitting the wrong shard / regional CDN and matches the
     * behavior the upload path already has via `getWAUploadToServer`.
     *
     * Callers can still pass `options.host` to override (e.g. to follow a
     * redirect to a different shard); the auto-injection only fills the
     * default. Callers can also still import the standalone utilities
     * `downloadMediaMessage` / `downloadContentFromMessage` if they want
     * to bypass the socket binding entirely (e.g. historical messages
     * downloaded after the socket has closed).
     */
    const withSocketDownloadDefaults = (opts) => ({
        host: getMediaHost(),
        ...(config.fetchAgent ? { agent: config.fetchAgent } : {}),
        ...opts,
        options: httpRequestOptions || opts?.options
            ? {
                ...httpRequestOptions,
                ...opts?.options
            }
            : undefined
    });
    const downloadMediaMessageWithHost = (...[message, type, options, ctx]) => downloadMediaMessage(message, type, withSocketDownloadDefaults(options), ctx);
    const downloadContentFromMessageWithHost = (message, type, opts = {}) => downloadContentFromMessage(message, type, withSocketDownloadDefaults(opts));
    return {
        ...sock,
        get user() {
            const base = sock;
            return base.user;
        },
        get status() {
            const base = sock;
            return base.getStatus ? base.getStatus() : base.status;
        },
        userDevicesCache,
        devicesMutex,
        issuePrivacyTokens,
        assertSessions,
        relayMessage,
        resetGroupSenderKeyMemory,
        downloadMediaMessage: downloadMediaMessageWithHost,
        downloadContentFromMessage: downloadContentFromMessageWithHost,
        reportSpam: reportSpamSocket,
        reportContact: (jid, messages, options = {}) => reportContact(jid, messages, reportDeps, options),
        reportGroup: (jid, messages, options = {}) => reportGroup(jid, messages, reportDeps, options),
        reportStatus: (jid, messages, options = {}) => reportStatus(jid, messages, reportDeps, options),
        reportNewsletter: (jid, messages, options = {}) => reportNewsletter(jid, messages, reportDeps, options),
        reportChannelStatus: (jid, messages, options = {}) => reportChannelStatus(jid, messages, reportDeps, options),
        reportEvent: (jid, messages, options = {}) => reportEvent(jid, messages, reportDeps, options),
        reportAndBlock: (jid, messages, options = {}) => reportAndBlock(jid, messages, reportDeps, options),
        SPAM_FLOWS,
        SPAM_REPORT_REASONS,
        requestPayment: (jid, options) => requestPayment(jid, options, paymentDeps),
        sendPayment: (jid, options) => sendPayment(jid, options, paymentDeps),
        declinePaymentRequest: (jid, key) => declinePaymentRequest(jid, key, paymentDeps),
        cancelPaymentRequest: (jid, key) => cancelPaymentRequest(jid, key, paymentDeps),
        sendPaymentInvite: (jid, options = {}) => sendPaymentInvite(jid, options, paymentDeps),
        sendGroupHistory: (jid, receivers, messages, options = {}) => sendGroupHistory(jid, receivers, messages, {
            relayMessage,
            waUploadToServer,
            userJid: authState.creds.me?.id,
            logger
        }, options),
        sendChannelStatus: (jid, content, options = {}) => sendChannelStatus(jid, content, { sendNode, waUploadToServer, userJid: authState.creds.me?.id }, options),
        newsletterSendStatus: async (jid, content, options = {}) => {
            const sent = await sendChannelStatus(jid, content, { sendNode, waUploadToServer, userJid: authState.creds.me?.id }, options);
            // The server-assigned id of a posted status only arrives in the server
            // echo of that status (an incoming <status> stanza, surfaced as
            // 'newsletter.status'). Attaching the listener straight after the send
            // cannot miss it; it is matched by the stanza id from the send. If the
            // echo never arrives, the id stays undefined — the post already went out.
            const newsletterStatusServerId = await new Promise(resolve => {
                const onStatus = (status) => {
                    if (status.channelJid === jid && status.id === sent.id) {
                        clearTimeout(timer);
                        ev.off('newsletter.status', onStatus);
                        resolve(status.serverId);
                    }
                };
                const timer = setTimeout(() => {
                    ev.off('newsletter.status', onStatus);
                    resolve(undefined);
                }, CHANNEL_STATUS_ECHO_TIMEOUT_MS);
                ev.on('newsletter.status', onStatus);
            });
            return { ...sent, newsletterStatusServerId };
        },
        newsletterReactStatus: (jid, serverId, reaction) => reactChannelStatus(jid, serverId, reaction, { query, generateMessageTag }),
        newsletterRevokeStatus: (jid, statusId) => revokeChannelStatus(jid, statusId, { query, generateMessageTag }),
        newsletterFetchStatus: (jid, options) => fetchChannelStatuses(jid, options, { query, generateMessageTag }),
        newsletterFetchStatusResponses: (jid, serverId, options) => fetchChannelStatusResponses(jid, serverId, options, { query, generateMessageTag }),
        newsletterSendStatusViewReceipt: (jid, receiptStanzaId, sortId) => sendChannelStatusViewReceipt(jid, receiptStanzaId, sortId, { sendNode }),
        newsletterScheduleChannelPost: (jid, content, publishAtMs, options = {}) => scheduleChannelPost(jid, content, publishAtMs, { sendNode, waUploadToServer, userJid: authState.creds.me?.id }, options),
        newsletterRescheduleChannelPost: (jid, clientId, content, publishAtMs, options = {}) => rescheduleChannelPost(jid, clientId, content, publishAtMs, {
            sendNode,
            waUploadToServer,
            userJid: authState.creds.me?.id,
            query,
            generateMessageTag
        }, options),
        newsletterSendChannelPostNow: (jid, clientId, content, options = {}) => sendChannelPostNow(jid, clientId, content, {
            sendNode,
            waUploadToServer,
            userJid: authState.creds.me?.id,
            query,
            generateMessageTag
        }, options),
        newsletterCancelChannelPost: (jid, clientId) => cancelChannelPost(jid, clientId, { query, generateMessageTag }),
        newsletterFetchChannelScheduledPosts: (jid, options) => fetchChannelScheduledPosts(jid, options, { query, generateMessageTag }),
        newsletterDirectorySearch: (searchText, options = {}) => searchNewsletterDirectory(searchText, options, { query, generateMessageTag }),
        newsletterDirectoryList: (options = {}) => listNewsletterDirectory(options, { query, generateMessageTag }),
        sendGroupStatus: (jid, content, options = {}) => sendGroupStatus(jid, content, {
            relayMessage,
            waUploadToServer,
            userJid: authState.creds.me?.id
        }, options),
        sendStickerPack: (jid, pack) => sendStickerPack(jid, pack, {
            relayMessage,
            upload: waUploadToServer,
            userJid: authState.creds.me?.id,
            logger
        }),
        checkUsername: (username, includeSuggestions = true, sessionId) => checkUsername(username, { query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }, includeSuggestions, sessionId),
        checkUsernameMulti: (usernames) => checkUsernameMulti(usernames, { query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }),
        setUsername: (username, options = {}) => setUsername(username, { query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }, options),
        deleteUsername: () => deleteUsername({ query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }),
        getMyUsername: () => getMyUsername({ query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }),
        getUsernameRecommendations: (source = null) => getUsernameRecommendations({ query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }, source),
        setUsernamePin: (pin) => setUsernamePin(pin, { query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }),
        findUserByUsername: (username, pin) => findUserByUsername(username, { query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }, pin),
        fetchContactUsernames: (...jids) => fetchContactUsernames(jids, { query, generateMessageTag, executeUSyncQuery: sock.executeUSyncQuery }),
        setUsernameQueryIds: (ids) => setUsernameQueryIds(ids),
        USERNAME_QUERY_IDS,
        USERNAME_CHECK_RESULT,
        USERNAME_SOURCE,
        sendReceipt,
        sendReceipts,
        readMessages,
        refreshMediaConn,
        // Function (not getter) so the spread in chats.ts preserves the live closure binding.
        getMediaHost: () => mediaHost,
        waUploadToServer,
        getPNForLID: (lid) => signalRepository.lidMapping.getPNForLID(lid),
        getPNsForLIDs: (lids) => signalRepository.lidMapping.getPNsForLIDs(lids),
        getLIDForPN: (pn) => signalRepository.lidMapping.getLIDForPN(pn),
        getLIDsForPNs: (pns) => signalRepository.lidMapping.getLIDsForPNs(pns),
        fetchPrivacySettings,
        sendPeerDataOperationMessage,
        requestAppStateSyncKey,
        createParticipantNodes,
        getUSyncDevices,
        messageRetryManager,
        messageSecretStore,
        updateMemberLabel,
        updateMediaMessage: async (message) => {
            const content = assertMediaContent(message.message);
            const mediaKey = content.mediaKey;
            const meId = authState.creds.me.id;
            const node = encryptMediaRetryRequest(message.key, mediaKey, meId);
            let error = undefined;
            await Promise.all([
                sendNode(node),
                waitForMsgMediaUpdate(async (update) => {
                    const result = update.find(c => c.key.id === message.key.id);
                    if (result) {
                        if (result.error) {
                            error = result.error;
                        }
                        else {
                            try {
                                const media = decryptMediaRetryData(result.media, mediaKey, result.key.id);
                                if (media.result !== proto.MediaRetryNotification.ResultType.SUCCESS) {
                                    const resultStr = proto.MediaRetryNotification.ResultType[media.result];
                                    throw new Boom(`Media re-upload failed by device (${resultStr})`, {
                                        data: media,
                                        statusCode: getStatusCodeForMediaRetry(media.result) || 404
                                    });
                                }
                                content.directPath = media.directPath;
                                content.url = getUrlFromDirectPath(content.directPath, mediaHost);
                                logger.debug({ directPath: media.directPath, key: result.key }, 'media update successful');
                            }
                            catch (err) {
                                error = err;
                            }
                        }
                        return true;
                    }
                })
            ]);
            if (error) {
                throw error;
            }
            ev.emit('messages.update', [{ key: message.key, update: { message: message.message } }]);
            return message;
        },
        /**
         * Send a sticker as a reply to a message. WhatsApp's native reaction
         * payload only accepts text, so this is a quoted sticker reply rather
         * than a sticker displayed in the native reaction row.
         */
        sendStickerReaction(jid, target, sticker, options = {}) {
            if (target.key.remoteJid && target.key.remoteJid !== jid) {
                throw new Boom(`cannot send a sticker reaction in ${jid} for a message from ${target.key.remoteJid}`, {
                    statusCode: 400
                });
            }
            return this.sendMessage(jid, { sticker }, { ...options, quoted: target });
        },
        sendCloseFriendsStatus(content, closeFriendJids, options = {}) {
            return this.sendMessage('status@broadcast', closeFriendsStatusContent(content), {
                ...options,
                statusJidList: closeFriendJids
            });
        },
        /**
         * Mark a status as viewed. `key` is the status message key — group statuses
         * carry the group JID, personal ones 'status@broadcast'. `participant` is the
         * status author and defaults to your own JID.
         */
        async markStatusViewed(key, participant) {
            await readMessages([buildStatusViewKey(key, participant ?? authState.creds.me?.id)]);
        },
        /**
         * React to a status (group or personal). `jid` is the group JID, or
         * 'status@broadcast' for a personal status — pass `statusJidList` there,
         * since the reaction is fanned out to that list.
         */
        async reactToStatus(jid, key, emoji, statusJidList) {
            return this.sendMessage(jid, { react: { key, text: emoji } }, statusJidList ? { statusJidList } : {});
        },
        sendPersonalStatus(content, options = {}) {
            return this.sendMessage('status@broadcast', content, options);
        },
        async pinMessage(jid, key, duration = 86400) {
            if (key.remoteJid && key.remoteJid !== jid) {
                throw new Boom(`refusing to pin message ${key.id}: it belongs to ${key.remoteJid}, not ${jid}`, {
                    statusCode: 400
                });
            }
            const found = typeof config.getMessage === 'function' ? await config.getMessage({ ...key, remoteJid: jid }) : undefined;
            if (!found) {
                throw new Boom(`refusing to pin message ${key.id} in ${jid}: message not found in this chat`, {
                    statusCode: 404
                });
            }
            return this.sendMessage(jid, {
                pin: key,
                type: proto.PinInChat.Type.PIN_FOR_ALL,
                time: duration
            });
        },
        unpinMessage(jid, key) {
            return this.sendMessage(jid, { pin: key, type: proto.PinInChat.Type.UNPIN_FOR_ALL });
        },
        sendPollVote(jid, pollCreationMessageKey, options, pollInfo) {
            const pollMsgId = pollCreationMessageKey.id;
            if (!pollMsgId) {
                throw new Boom('pollCreationMessageKey needs an id', { statusCode: 400 });
            }
            const optionNames = Array.isArray(options) ? options : [options];
            if (!optionNames.length || optionNames.some(name => !name)) {
                throw new Boom('sendPollVote needs at least one non-empty option', { statusCode: 400 });
            }
            const mePnJid = jidNormalizedUser(assertMeId(authState.creds));
            const pollCreatorJid = pollInfo.creatorJid || getKeyAuthor(pollCreationMessageKey, mePnJid);
            const voterJid = getPollVoteVoterJid(pollCreatorJid, pollCreationMessageKey, mePnJid, authState.creds.me?.lid);
            const vote = encryptPollVote({ selectedOptions: optionNames.map(name => sha256(Buffer.from(name))) }, {
                pollCreatorJid,
                pollMsgId,
                pollEncKey: pollInfo.messageSecret,
                voterJid
            });
            return this.sendMessage(jid, {
                pollUpdateMessage: {
                    pollCreationMessageKey,
                    vote,
                    senderTimestampMs: Date.now()
                }
            });
        },
        newsletterSendPollVote: (jid, parentServerId, options) => sendNewsletterPollVote(jid, parentServerId, options, { query, generateMessageTag }),
        sendMessage: async (jid, content, options = {}) => {
            const userJid = authState.creds.me.id;
            if (typeof content === 'object' &&
                'disappearingMessagesInChat' in content &&
                typeof content['disappearingMessagesInChat'] !== 'undefined' &&
                isJidGroup(jid)) {
                const { disappearingMessagesInChat } = content;
                const value = typeof disappearingMessagesInChat === 'boolean'
                    ? disappearingMessagesInChat
                        ? WA_DEFAULT_EPHEMERAL
                        : 0
                    : disappearingMessagesInChat;
                await groupToggleEphemeral(jid, value);
            }
            else {
                const isDeleteMsg = 'delete' in content && !!content.delete;
                const isEditMsg = 'edit' in content && !!content.edit;
                if (options.groupStatus && !isJidGroup(jid)) {
                    throw new Boom('Group statuses can only be sent to a group', { statusCode: 400 });
                }
                const statusMentions = [...new Set(options.statusMentions ?? [])];
                if (statusMentions.length) {
                    if (!isJidStatusBroadcast(jid)) {
                        throw new Boom('Status mentions can only be sent with a status@broadcast status', { statusCode: 400 });
                    }
                    const invalid = statusMentions.filter(target => !isJidGroup(target) && !isPnUser(target) && !isLidUser(target));
                    if (invalid.length) {
                        throw new Boom(`Status mentions must be user or group JIDs: ${invalid.join(', ')}`, { statusCode: 400 });
                    }
                    if (statusMentions.length > MAX_STATUS_MENTIONS) {
                        throw new Boom(`A status can mention at most ${MAX_STATUS_MENTIONS} users or groups`, {
                            statusCode: 400
                        });
                    }
                }
                const association = 'association' in content ? content.association : undefined;
                const albumParentKey = 'albumParentKey' in content ? content.albumParentKey : undefined;
                if (association && albumParentKey) {
                    throw new Boom('Use either association or albumParentKey', { statusCode: 400 });
                }
                const parent = association?.parent;
                const parentKey = parent ? ('key' in parent ? parent.key : parent) : albumParentKey;
                let associationType;
                if (association) {
                    const { type } = association;
                    const isImage = 'image' in content;
                    const isVideo = 'video' in content;
                    const expectedContent = type === 'HD'
                        ? !isImage && !isVideo && 'image or video'
                        : type.endsWith('_VIDEO_DUAL_UPLOAD')
                            ? !isVideo && 'video'
                            : (type === 'MEDIA_POLL' || type.endsWith('_IMAGE_DUAL_UPLOAD')) && !isImage && 'image';
                    if (expectedContent) {
                        throw new Boom(`Association type ${type} requires ${expectedContent} content`, { statusCode: 400 });
                    }
                    const name = type === 'HD' ? (isImage ? 'HD_IMAGE_DUAL_UPLOAD' : 'HD_VIDEO_DUAL_UPLOAD') : type;
                    if (!Object.prototype.hasOwnProperty.call(messageAssociationTypes, name)) {
                        throw new Boom(`Unknown association type ${type}`, { statusCode: 400 });
                    }
                    associationType = messageAssociationTypes[name];
                    if ((associationType === AssociationType.HD_IMAGE_DUAL_UPLOAD ||
                        associationType === AssociationType.HD_VIDEO_DUAL_UPLOAD ||
                        associationType === AssociationType.HEVC_VIDEO_DUAL_UPLOAD) &&
                        (isEditMsg ||
                            ('viewOnce' in content && content.viewOnce) ||
                            options.broadcast ||
                            isJidBroadcast(jid) ||
                            ('video' in content && (content.ptv || content.gifPlayback)))) {
                        throw new Boom(`Association type ${type} requires a regular ${isImage ? 'image' : 'video'}`, {
                            statusCode: 400
                        });
                    }
                }
                const newsletterTarget = isJidNewsletter(jid)
                    ? isDeleteMsg
                        ? content.delete
                        : isEditMsg
                            ? content.edit
                            : undefined
                    : undefined;
                const targetJid = newsletterTarget?.remoteJid;
                if (typeof targetJid === 'string' && jidNormalizedUser(targetJid) !== jidNormalizedUser(jid)) {
                    throw new Boom('Channel mutation key must match the destination channel', { statusCode: 400 });
                }
                const newsletterTargetId = newsletterTarget?.id;
                if (newsletterTarget && !newsletterTargetId) {
                    throw new Boom('Channel edits and deletes require the original message ID', { statusCode: 400 });
                }
                if (newsletterTargetId &&
                    isDeleteMsg &&
                    !newsletterTarget?.server_id &&
                    !newsletterServerIds?.get(newsletterAckKey(jid, newsletterTargetId))) {
                    throw new Boom('Channel deletes require the original server ID (server_id). Wait for the ACK or use the key from messages.update.', { statusCode: 400 });
                }
                const newsletterReactKey = isJidNewsletter(jid) && 'react' in content ? content.react?.key : undefined;
                if (typeof newsletterReactKey?.remoteJid === 'string' &&
                    jidNormalizedUser(newsletterReactKey.remoteJid) !== jidNormalizedUser(jid)) {
                    throw new Boom('Channel reaction key must match the destination channel', { statusCode: 400 });
                }
                const newsletterReactionServerId = newsletterReactKey
                    ? newsletterReactKey.server_id ||
                        (newsletterReactKey.id ? newsletterServerIds?.get(newsletterAckKey(jid, newsletterReactKey.id)) : undefined)
                    : undefined;
                // captured with the server ID, before generation can touch the key
                const newsletterReactionTargetId = newsletterReactKey?.id ?? undefined;
                if (newsletterReactKey && !newsletterReactionServerId) {
                    throw new Boom('Channel reactions require the original server ID (server_id). Wait for the ACK or use the key from messages.update.', { statusCode: 400 });
                }
                const generationOptions = {
                    logger,
                    userJid,
                    getUrlInfo: text => getUrlInfo(text, {
                        thumbnailWidth: linkPreviewImageThumbnailWidth,
                        fetchOpts: {
                            timeout: 3000,
                            ...(httpRequestOptions || {})
                        },
                        logger,
                        uploadImage: generateHighQualityLinkPreview ? waUploadToServer : undefined
                    }),
                    //TODO: CACHE
                    getProfilePicUrl: sock.profilePictureUrl,
                    getCallLink: sock.createCallLink,
                    upload: waUploadToServer,
                    mediaCache: config.mediaCache,
                    options: config.options,
                    messageId: generateMessageIDV2(sock.user?.id),
                    ...options
                };
                // Album children have always been sent without waiting for the album's acknowledgement.
                if (!albumParentKey &&
                    associationType !== AssociationType.MEDIA_ALBUM &&
                    parentKey?.id &&
                    parentKey.fromMe !== false) {
                    const pending = pendingMessageAcks.get(messageAckKey(parentKey.remoteJid ?? jid, parentKey.id));
                    if (pending && !pending.mutation) {
                        await waitForAck(pending);
                    }
                }
                const fullMsg = await generateWAMessage(jid, content, generationOptions);
                // Keep our own message secret: an edit made from another device of this
                // account is encrypted under it and the envelope never returns it.
                rememberMessageSecret(fullMsg);
                if (associationType !== undefined && parentKey) {
                    associateMessage(fullMsg, associationType, parentKey, !!newsletterTargetId, jid);
                }
                const isEventMsg = 'event' in content && !!content.event;
                const isPinMsg = 'pin' in content && !!content.pin;
                const isPollMessage = 'poll' in content && !!content.poll;
                const additionalAttributes = {};
                const additionalNodes = [];
                // required for delete
                if (newsletterTargetId) {
                    // The channel RPC addresses the original client ID and carries the edited payload directly.
                    await relayMessageInternal(jid, isDeleteMsg ? {} : fullMsg.message.protocolMessage.editedMessage, {
                        messageId: newsletterTargetId,
                        newsletterSubscriberOnly: options.newsletterSubscriberOnly,
                        newsletterMutation: isDeleteMsg ? 'revoke' : 'edit'
                    });
                    emitOwnMessage(fullMsg);
                    return fullMsg;
                }
                else if (isDeleteMsg) {
                    // if the chat is a group, and I am not the author, then delete the message as an admin
                    if (isJidGroup(content.delete?.remoteJid) && !content.delete?.fromMe) {
                        additionalAttributes.edit = '8';
                    }
                    else {
                        additionalAttributes.edit = '7';
                    }
                }
                else if (isEditMsg) {
                    additionalAttributes.edit = '1';
                }
                else if (isPinMsg) {
                    additionalAttributes.edit = '2';
                }
                else if (isPollMessage) {
                    additionalNodes.push({
                        tag: 'meta',
                        attrs: {
                            polltype: 'creation'
                        }
                    });
                }
                else if (isEventMsg) {
                    additionalNodes.push({
                        tag: 'meta',
                        attrs: {
                            event_type: 'creation'
                        }
                    });
                }
                await relayMessage(jid, fullMsg.message, {
                    messageId: fullMsg.key.id,
                    useCachedGroupMetadata: options.useCachedGroupMetadata,
                    additionalAttributes,
                    statusJidList: options.statusJidList,
                    groupStatus: options.groupStatus,
                    newsletterSubscriberOnly: options.newsletterSubscriberOnly,
                    additionalNodes,
                    newsletterMessage: fullMsg,
                    newsletterReactionServerId,
                    newsletterReactionTargetId
                });
                if (config.emitOwnEvents) {
                    process.nextTick(async () => {
                        await messageMutex.mutex(fullMsg.key.remoteJid ?? '__no-chat__', () => upsertMessage(fullMsg, 'append'));
                    });
                }
                return fullMsg;
            }
        }
    };
};
//# sourceMappingURL=messages-send.js.map