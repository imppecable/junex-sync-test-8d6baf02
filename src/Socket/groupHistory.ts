import type { WAMessageKey } from '../Types'
import { promises as fs } from 'fs'
import { proto } from '../../WAProto/index.js'
import type { WAMessage } from '../Types/index.js'
import type { WAMediaUploadFunction } from '../Types/Message.js'
import { encryptedStream, generateWAMessageFromContent, unixTimestampSeconds } from '../Utils/index.js'
import { encodeGroupHistoryBundle, GROUP_HISTORY_BUNDLE_MIMETYPE } from '../Utils/group-history.js'
import type { ILogger } from '../Utils/logger.js'

export type GroupHistoryDeps = {
	relayMessage: (jid: string, message: proto.IMessage, opts: { messageId: string }) => Promise<unknown>
	waUploadToServer: WAMediaUploadFunction
	userJid?: string
	logger?: ILogger
}

export type SendGroupHistoryOptions = {
	/**
	 * send the MessageHistoryNotice to the whole group after the bundle is acknowledged,
	 * so other members know these receivers already got the history (default true, as WA Web)
	 */
	sendNotice?: boolean
	/** maximum number of messages in the bundle (default and WA Web limit: 100; larger values are capped) */
	limit?: number
	/** only share messages newer than this many seconds (default and WA Web limit: 30 days; larger values are capped) */
	timeLimitSeconds?: number
	/** timeout for the bundle upload */
	mediaUploadTimeoutMs?: number
	/**
	 * messages currently pinned in the group, most recently pinned first. A pin older than the
	 * time window goes in as an out-of-window pin, as WA Web does (text-like messages only).
	 */
	pinnedMessages?: WAMessage[]
	/**
	 * comments on the shared messages, sent in the bundle's `commentMessages` (WA Web does not fill this yet).
	 * Comments whose `commentMetadata.commentParentKey` is not a bundled message are left out.
	 */
	commentMessages?: WAMessage[]
	/** the chat theme message, sent as the bundle's `themeMessage` (WA Web does not fill this yet) */
	themeMessage?: WAMessage
	/**
	 * options added to shared polls: messages with `pollAddOption` and a
	 * `messageContextInfo.messageAssociation.parentMessageKey` pointing at the poll.
	 * They go into the bundle's poll add-option lists.
	 */
	pollAddOptionMessages?: WAMessage[]
	/** earliest message timestamp in the selection window (fork extension) */
	oldestMessageTimestamp?: number
}

/** result of `sock.sendGroupHistory` */
export type SendGroupHistoryResult = {
	/** the MessageHistoryBundle message, sent only to the receivers and my other devices */
	bundle: WAMessage
	/** the MessageHistoryNotice message sent to the group, unless `sendNotice` was false or it failed */
	notice?: WAMessage
	/**
	 * set when the server accepted the bundle but relaying the notice failed. Only errors seen
	 * while relaying are reported; the notice's own server ack is not awaited
	 */
	noticeError?: Error
	/**
	 * keys of the in-window messages that went into the bundle, newest first. Out-of-window pins,
	 * comments, the theme and poll add-option messages are not listed.
	 */
	sharedMessageKeys?: WAMessageKey[]
	/** number of messages in the bundle (fork extension) */
	messageCount?: number
}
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
export const sendGroupHistory = async (
	jid: string,
	receivers: string[],
	messages: proto.IWebMessageInfo[],
	deps: GroupHistoryDeps,
	options: SendGroupHistoryOptions = {}
): Promise<SendGroupHistoryResult> => {
	const { relayMessage, waUploadToServer, userJid, logger } = deps

	if (!messages.length) {
		throw new Error('sendGroupHistory: no messages to share')
	}
	if (!receivers.length) {
		throw new Error('sendGroupHistory: no receivers')
	}

	// 1. Build the bundle file (Ft1 protobuf)
	const bundleBytes = encodeGroupHistoryBundle(messages)
	logger?.debug({ bytes: bundleBytes.length, count: messages.length }, 'built group history bundle')

	// 2. Encrypt it with the group-history media type — the official client
	// uses HKDF info "Group History" for these bundles, not "WhatsApp Document Keys"
	const { mediaKey, encFilePath, fileEncSha256, fileSha256 } = await encryptedStream(bundleBytes, 'group-history', {
		logger
	})

	// 3. Upload the encrypted file
	const fileEncSha256B64 = fileEncSha256.toString('base64')
	let directPath: string
	try {
		const uploaded = await waUploadToServer(encFilePath, {
			fileEncSha256B64,
			mediaType: 'group-history',
			timeoutMs: options.mediaUploadTimeoutMs
		})
		directPath = uploaded.directPath
	} finally {
		try {
			await fs.unlink(encFilePath)
		} catch {
			// already gone
		}
	}

	// 4. Metadata: who gets it, how far back it goes, how many messages
	const timestamps = messages
		.map(m => (typeof m.messageTimestamp === 'number' ? m.messageTimestamp : Number(m.messageTimestamp || 0)))
		.filter(t => t > 0)
	const oldestMessageTimestamp =
		options.oldestMessageTimestamp ?? (timestamps.length ? Math.min(...timestamps) : unixTimestampSeconds())
	const metadata: proto.Message.IMessageHistoryMetadata = {
		historyReceivers: receivers,
		oldestMessageTimestamp,
		messageCount: messages.length
	}
	const mediaKeyTimestamp = unixTimestampSeconds()

	// 5. Send the bundle message into the group
	const bundleMsg = generateWAMessageFromContent(
		jid,
		{
			messageHistoryBundle: {
				mimetype: GROUP_HISTORY_BUNDLE_MIMETYPE,
				fileSha256,
				mediaKey,
				fileEncSha256,
				directPath,
				mediaKeyTimestamp,
				messageHistoryMetadata: metadata
			}
		},
		{ userJid } as any
	)
	await relayMessage(jid, bundleMsg.message!, { messageId: bundleMsg.key.id! })
	logger?.debug({ id: bundleMsg.key.id }, 'sent group history bundle')

	// 6. Send the notice record (same metadata)
	const noticeMsg = generateWAMessageFromContent(
		jid,
		{
			messageHistoryNotice: {
				messageHistoryMetadata: metadata
			}
		},
		{ userJid } as any
	)
	await relayMessage(jid, noticeMsg.message!, { messageId: noticeMsg.key.id! })
	logger?.debug({ id: noticeMsg.key.id }, 'sent group history notice')

	return { bundle: bundleMsg, notice: noticeMsg, messageCount: messages.length }
}
