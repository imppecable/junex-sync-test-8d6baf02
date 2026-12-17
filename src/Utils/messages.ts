import { getVideoMetadata, isAnimatedWebp, isAnimatedWebpFile } from './messages-media'
import { Boom } from '@hapi/boom'
import { randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import { type Transform } from 'stream'
import { registerNewsletterMediaHandle } from './newsletter-media'
import type { WAMediaUploadFunction } from '../Types'
import { proto } from '../../WAProto/index.js'
import {
	CALL_AUDIO_PREFIX,
	CALL_VIDEO_PREFIX,
	MEDIA_KEYS,
	type MediaType,
	URL_REGEX,
	WA_DEFAULT_EPHEMERAL
} from '../Defaults'
import type {
	AnyMediaMessageContent,
	AnyMessageContent,
	DownloadableMessage,
	MessageContentGenerationOptions,
	MessageGenerationOptions,
	MessageGenerationOptionsFromContent,
	MessageUserReceipt,
	MessageWithContextInfo,
	WAMediaUpload,
	WAMessage,
	WAMessageContent,
	WAMessageKey,
	WATextMessage,
	NativeFlowButton,
	NativeFlowButtonShorthand
} from '../Types'
import { WAMessageStatus, WAProto } from '../Types'
import { markdownToAIRichResponse } from './rich-response'
import { isJidGroup, isJidNewsletter, isJidStatusBroadcast, jidNormalizedUser } from '../WABinary'
import { sha256 } from './crypto'
import { generateMessageIDV2, getKeyAuthor, unixTimestampSeconds } from './generics'
import type { ILogger } from './logger'
import {
	downloadContentFromMessage,
	encryptedStream,
	generateThumbnail,
	getAudioDuration,
	getAudioWaveform,
	getRawMediaUploadData,
	type MediaDownloadOptions
} from './messages-media'
import { shouldIncludeReportingToken } from './reporting-utils'

type ExtractByKey<T, K extends PropertyKey> = T extends Record<K, any> ? T : never
type RequireKey<T, K extends keyof T> = T & {
	[P in K]-?: Exclude<T[P], null | undefined>
}

type WithKey<T, K extends PropertyKey> = T extends unknown ? (K extends keyof T ? RequireKey<T, K> : never) : never

type MediaUploadData = {
	/** sticker animation detection result */
	isAnimated?: boolean
	media: WAMediaUpload
	caption?: string
	ptt?: boolean
	ptv?: boolean
	seconds?: number
	gifPlayback?: boolean
	fileName?: string
	jpegThumbnail?: string
	mimetype?: string
	width?: number
	height?: number
	waveform?: Uint8Array
	backgroundArgb?: number
}

const MIMETYPE_MAP: { [T in MediaType]?: string } = {
	image: 'image/jpeg',
	video: 'video/mp4',
	document: 'application/pdf',
	audio: 'audio/ogg; codecs=opus',
	sticker: 'image/webp',
	'product-catalog-image': 'image/jpeg'
}

const MessageTypeProto = {
	image: WAProto.Message.ImageMessage,
	video: WAProto.Message.VideoMessage,
	audio: WAProto.Message.AudioMessage,
	sticker: WAProto.Message.StickerMessage,
	document: WAProto.Message.DocumentMessage
} as const

/**
 * Uses a regex to test whether the string contains a URL, and returns the URL if it does.
 * @param text eg. hello https://google.com
 * @returns the URL, eg. https://google.com
 */
export const extractUrlFromText = (text: string) => text.match(URL_REGEX)?.[0]

export const generateLinkPreviewIfRequired = async (
	text: string,
	getUrlInfo: MessageGenerationOptions['getUrlInfo'],
	logger: MessageGenerationOptions['logger']
) => {
	const url = extractUrlFromText(text)
	if (!!getUrlInfo && url) {
		try {
			const urlInfo = await getUrlInfo(url)
			return urlInfo
		} catch (error: any) {
			// ignore if fails
			logger?.warn({ trace: error.stack }, 'url generation failed')
		}
	}
}

const assertColor = async (color: any) => {
	let assertedColor
		if (typeof color === 'number') {
			assertedColor = color > 0 ? color : 0xffffffff + Number(color) + 1
		} else {
		let hex = color.trim().replace('#', '')
		if (hex.length <= 6) {
			hex = 'FF' + hex.padStart(6, '0')
		}

			assertedColor = parseInt(hex, 16)
		}

		return assertedColor
	}

export const prepareWAMessageMedia = async (
	message: AnyMediaMessageContent,
	options: MessageContentGenerationOptions,
	maxAudioDurationSeconds?: number
) => {
	const logger = options.logger

	let mediaType: (typeof MEDIA_KEYS)[number] | undefined
	for (const key of MEDIA_KEYS) {
		if (key in message) {
			mediaType = key
		}
	}

	if (!mediaType) {
		throw new Boom('Invalid media type', { statusCode: 400 })
	}

	const uploadData: MediaUploadData = {
		...message,
		media: (message as any)[mediaType]
	}
	delete (uploadData as any)[mediaType]
	// check if cacheable + generate cache key
	const cacheableKey =
		typeof uploadData.media === 'object' &&
		'url' in uploadData.media &&
		!!uploadData.media.url &&
		!!options.mediaCache &&
		mediaType + ':' + uploadData.media.url.toString()

	if (mediaType === 'document' && !uploadData.fileName) {
		uploadData.fileName = 'file'
	}

	if (!uploadData.mimetype) {
		uploadData.mimetype = MIMETYPE_MAP[mediaType]
	}

	if (cacheableKey) {
		const mediaBuff = await options.mediaCache!.get<Buffer>(cacheableKey)
		if (mediaBuff) {
			logger?.debug({ cacheableKey }, 'got media cache hit')

			const obj = proto.Message.decode(mediaBuff)
			const key = `${mediaType}Message`

			Object.assign(obj[key as keyof proto.Message]!, { ...uploadData, media: undefined })

			return obj
		}
	}

	const isNewsletter = !!options.jid && isJidNewsletter(options.jid)
	const addMediaMetadata = async (filePath: string) => {
		try {
			if (requiresThumbnailComputation) {
				const { thumbnail, originalImageDimensions } = await generateThumbnail(
					filePath,
					mediaType as 'image' | 'video',
					options
				)
				uploadData.jpegThumbnail = thumbnail
				if (originalImageDimensions) {
					uploadData.width ??= originalImageDimensions.width
					uploadData.height ??= originalImageDimensions.height
					logger?.debug('set dimensions')
				}

				logger?.debug('generated thumbnail')
			}

			if (requiresDurationComputation) {
				uploadData.seconds = await getAudioDuration(filePath)
				logger?.debug('computed audio duration')
			}

			if (requiresVideoMetadata) {
				const metadata = await getVideoMetadata(filePath)
				if (metadata) {
					uploadData.seconds ??= metadata.seconds
					// keep caller-provided dimensions together rather than mixing them with the file's
					if (typeof uploadData.width === 'undefined' && typeof uploadData.height === 'undefined') {
						uploadData.width = metadata.width
						uploadData.height = metadata.height
					}

					logger?.debug({ metadata }, 'read video metadata')
				}
			}

			if (requiresWaveformProcessing) {
				uploadData.waveform = await getAudioWaveform(filePath, logger)
				logger?.debug('processed waveform')
			}

			if (requiresAudioBackground) {
				uploadData.backgroundArgb = await assertColor(options.backgroundColor)
				logger?.debug('computed backgroundColor audio status')
			}

			if (requiresAnimationDetection) {
				uploadData.isAnimated = await isAnimatedWebpFile(filePath)
				logger?.debug({ isAnimated: uploadData.isAnimated }, 'detected sticker animation')
			}
		} catch (error) {
			logger?.warn({ trace: (error as any).stack }, 'failed to obtain extra info')
		}
	}
	if (isNewsletter) {
		logger?.info('Preparing raw media for newsletter')
		const { filePath, fileSha256, fileLength } = await getRawMediaUploadData(
			uploadData.media,
			options.mediaTypeOverride || mediaType,
			logger
		)

		let uploadType = mediaType
		if (mediaType === 'video') {
			uploadType = uploadData.ptv ? 'ptv' : uploadData.gifPlayback ? 'gif' : 'video'
		} else if (mediaType === 'audio' && uploadData.ptt) {
			uploadType = 'ptt'
		}

		// channel media is sent unencrypted, so the uploaded file is the original
		const metadata = addMediaMetadata(filePath)
		let upload: Awaited<ReturnType<WAMediaUploadFunction>>
		try {
			upload = await options.upload(filePath, {
				fileEncSha256B64: fileSha256.toString('base64'),
				mediaType: uploadType,
				timeoutMs: options.mediaUploadTimeoutMs,
				newsletter: true
			})
		} finally {
			// addMediaMetadata never rejects; let it finish reading the file before it is removed
			await metadata
			await fs.unlink(filePath).catch(err => logger?.warn({ err }, 'failed to remove temporary newsletter media'))
		}

		const { mediaUrl, directPath, handle, thumbnailDirectPath, thumbnailSha256 } = upload
		const obj = WAProto.Message.fromObject({
			// todo: add more support here
			[`${mediaType}Message`]: MessageTypeProto[mediaType as keyof typeof MessageTypeProto].fromObject({
				url: mediaUrl,
				directPath,
				fileSha256,
				fileLength,
				// channel previews load this server-generated thumbnail (WAWebGenerateImageMessageProto)
				...(thumbnailDirectPath && thumbnailSha256
					? { thumbnailDirectPath, thumbnailSha256: Buffer.from(thumbnailSha256, 'base64') }
					: {}),
				...uploadData,
				media: undefined
			})
		})

		if (uploadData.ptv) {
			obj.ptvMessage = obj.videoMessage
			delete obj.videoMessage
		}

		if (obj.stickerMessage) {
			obj.stickerMessage.stickerSentTs = Date.now()
		}

		if (handle) {
			const key = getContentType(obj)
			const payload = key && obj[key]
			if (payload && typeof payload === 'object') {
				registerNewsletterMediaHandle(payload, handle)
			}
		}

		return obj
	}

	const requiresDurationComputation = mediaType === 'audio' && typeof uploadData.seconds === 'undefined'
	const requiresThumbnailComputation =
		(mediaType === 'image' || mediaType === 'video') && typeof uploadData['jpegThumbnail'] === 'undefined'
	const requiresWaveformProcessing =
		mediaType === 'audio' && uploadData.ptt === true && typeof uploadData.waveform === 'undefined'
	const requiresAudioBackground = options.backgroundColor && mediaType === 'audio' && uploadData.ptt === true
	// without these the recipient sees no duration & a guessed bubble shape until the video downloads
	const requiresVideoMetadata =
		mediaType === 'video' &&
		(typeof uploadData.seconds === 'undefined' ||
			typeof uploadData.width === 'undefined' ||
			typeof uploadData.height === 'undefined')
	// WA Web sets isAnimated from the file (WAWebStickerUtils); callers rarely know to pass it
	let requiresAnimationDetection = mediaType === 'sticker' && typeof uploadData.isAnimated === 'undefined'
	const requiresOriginalForSomeProcessing =
		requiresDurationComputation ||
		requiresThumbnailComputation ||
		requiresWaveformProcessing ||
		requiresVideoMetadata ||
		requiresAnimationDetection
	if (requiresAnimationDetection && Buffer.isBuffer(uploadData.media)) {
		uploadData.isAnimated = isAnimatedWebp(uploadData.media)
		requiresAnimationDetection = false
	}


	const { mediaKey, encFilePath, originalFilePath, fileEncSha256, fileSha256, fileLength } = await encryptedStream(
		uploadData.media,
		options.mediaTypeOverride || mediaType,
		{
			logger,
			saveOriginalFileIfRequired: requiresOriginalForSomeProcessing,
			opts: options.options
		}
	)

	const fileEncSha256B64 = fileEncSha256.toString('base64')
	const [{ mediaUrl, directPath }] = await Promise.all([
		(async () => {
			const result = await options.upload(encFilePath, {
				fileEncSha256B64,
				mediaType,
				timeoutMs: options.mediaUploadTimeoutMs
			})
			logger?.debug({ mediaType, cacheableKey }, 'uploaded media')
			return result
		})(),
		(async () => {
			try {
				if (requiresThumbnailComputation) {
					const { thumbnail, originalImageDimensions } = await generateThumbnail(
						originalFilePath!,
						mediaType as 'image' | 'video',
						options
					)
					uploadData.jpegThumbnail = thumbnail
					if (!uploadData.width && originalImageDimensions) {
						uploadData.width = originalImageDimensions.width
						uploadData.height = originalImageDimensions.height
						logger?.debug('set dimensions')
					}

					logger?.debug('generated thumbnail')
				}

					if (requiresDurationComputation) {
						const duration = await getAudioDuration(originalFilePath!)
						if (
							maxAudioDurationSeconds !== undefined &&
							(duration == null || !Number.isFinite(duration) || duration < 0 || duration > maxAudioDurationSeconds)
						) {
							throw new Boom('Sound sticker audio must be 10 seconds or shorter', { statusCode: 400 })
						}
						uploadData.seconds = duration
						logger?.debug('computed audio duration')
					}

				if (requiresWaveformProcessing) {
					uploadData.waveform = await getAudioWaveform(originalFilePath!, logger)
					logger?.debug('processed waveform')
				}

				if (requiresAudioBackground) {
					uploadData.backgroundArgb = await assertColor(options.backgroundColor)
					logger?.debug('computed backgroundColor audio status')
				}
				} catch (error) {
					if (maxAudioDurationSeconds !== undefined) {
						throw error
					}
					logger?.warn({ trace: (error as any).stack }, 'failed to obtain extra info')
			}
		})()
	]).finally(async () => {
		try {
			await fs.unlink(encFilePath)
			if (originalFilePath) {
				await fs.unlink(originalFilePath)
			}

			logger?.debug('removed tmp files')
		} catch (error) {
			logger?.warn('failed to remove tmp file')
		}
	})

	const obj = WAProto.Message.fromObject({
		[`${mediaType}Message`]: MessageTypeProto[mediaType as keyof typeof MessageTypeProto].fromObject({
			url: mediaUrl,
			directPath,
			mediaKey,
			fileEncSha256,
			fileSha256,
			fileLength,
			mediaKeyTimestamp: unixTimestampSeconds(),
			...uploadData,
			media: undefined
		} as any)
	})

	if (uploadData.ptv) {
		obj.ptvMessage = obj.videoMessage
		delete obj.videoMessage
	}

	if (cacheableKey) {
		logger?.debug({ cacheableKey }, 'set cache')
		await options.mediaCache!.set(cacheableKey, WAProto.Message.encode(obj).finish())
	}

	return obj
}

export const prepareDisappearingMessageSettingContent = (ephemeralExpiration?: number) => {
	ephemeralExpiration = ephemeralExpiration || 0
	const content: WAMessageContent = {
		ephemeralMessage: {
			message: {
				protocolMessage: {
					type: WAProto.Message.ProtocolMessage.Type.EPHEMERAL_SETTING,
					ephemeralExpiration
				}
			}
		}
	}
	return WAProto.Message.fromObject(content)
}

/**
 * Generate forwarded message content like WA does
 * @param message the message to forward
 * @param options.forceForward will show the message as forwarded even if it is from you
 */
export const generateForwardMessageContent = (message: WAMessage, forceForward?: boolean) => {
	let content = message.message
	if (!content) {
		throw new Boom('no content in message', { statusCode: 400 })
	}

	// hacky copy
	content = normalizeMessageContent(content)
	content = proto.Message.decode(proto.Message.encode(content!).finish())

	let key = Object.keys(content)[0] as keyof proto.IMessage

	let score = (content?.[key] as { contextInfo: proto.IContextInfo })?.contextInfo?.forwardingScore || 0
	score += message.key.fromMe && !forceForward ? 0 : 1
	if (key === 'conversation') {
		content.extendedTextMessage = { text: content[key] }
		delete content.conversation

		key = 'extendedTextMessage'
	}

	const key_ = content?.[key] as { contextInfo: proto.IContextInfo }
	if (score > 0) {
		key_.contextInfo = { forwardingScore: score, isForwarded: true }
	} else {
		key_.contextInfo = {}
	}

	return content
}

export const hasNonNullishProperty = <K extends PropertyKey>(
	message: AnyMessageContent,
	key: K
): message is ExtractByKey<AnyMessageContent, K> => {
	return (
		typeof message === 'object' &&
		message !== null &&
		key in message &&
		(message as any)[key] !== null &&
		(message as any)[key] !== undefined
	)
}

function hasOptionalProperty<T, K extends PropertyKey>(obj: T, key: K): obj is WithKey<T, K> {
	return typeof obj === 'object' && obj !== null && key in obj && (obj as any)[key] !== null
}

/**
 * Build the native-flow button array for an interactiveMessage.
 *
 * Each entry of `nativeFlow` is either a shorthand button ({ id }, { copy },
 * { url }, { call }, { sections }) or an already-shaped native-flow row
 * which is passed through untouched.
 *
 * Optional top-level extras:
 * - offerText (+ offerUrl, offerCode, offerExpiration) -> limited_time_offer
 * - optionText (+ optionTitle) -> bottom_sheet
 */
export const prepareNativeFlowButtons = (
	message: {
		nativeFlow: NativeFlowButton[] | { buttons: NativeFlowButton[] }
		offerText?: string
		offerUrl?: string
		offerCode?: string
		offerExpiration?: number
		optionText?: string
		optionTitle?: string
	}
): proto.Message.InteractiveMessage.INativeFlowMessage => {
	const buttons = message.nativeFlow
	const isButtonsFieldArray = Array.isArray(buttons)
	const correctedField = isButtonsFieldArray ? buttons : buttons.buttons
	const messageParamsJson: { limited_time_offer?: unknown; bottom_sheet?: unknown } = {}
	if (hasOptionalProperty(message, 'offerText') && !!message.offerText) {
		Object.assign(messageParamsJson, {
			limited_time_offer: {
				text: message.offerText,
				url: message.offerUrl,
				copy_code: message.offerCode,
				expiration_time: message.offerExpiration
			}
		})
	}
	if (hasOptionalProperty(message, 'optionText') && !!message.optionText) {
		Object.assign(messageParamsJson, {
			bottom_sheet: {
				in_thread_buttons_limit: 1,
				divider_indices: Array.from({ length: correctedField.length }, (_, index) => index),
				list_title: message.optionTitle || '📄 Select Options',
				button_title: message.optionText
			}
		})
	}
	return {
		buttons: correctedField.map(button => {
			const shorthand = button as NativeFlowButtonShorthand
			const buttonText = shorthand.text || shorthand.buttonText
			const buttonIcon = shorthand.icon?.toUpperCase()
			if (hasOptionalProperty(button, 'id') && !!button.id) {
				return {
					name: 'quick_reply',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '👉🏻 Click',
						id: button.id,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'copy') && !!button.copy) {
				return {
					name: 'cta_copy',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '📋 Copy',
						copy_code: button.copy,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'url') && !!button.url) {
				return {
					name: 'cta_url',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '🌐 Visit',
						url: button.url,
						merchant_url: button.url,
						webview_interaction: button.useWebview,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'call') && !!button.call) {
				return {
					name: 'cta_call',
					buttonParamsJson: JSON.stringify({
						display_text: buttonText || '📞 Call',
						phone_number: button.call,
						icon: buttonIcon
					})
				}
			} else if (hasOptionalProperty(button, 'sections') && !!button.sections) {
				return {
					name: 'single_select',
					buttonParamsJson: JSON.stringify({
						title: buttonText || '📋 Select',
						sections: button.sections,
						icon: buttonIcon
					})
				}
			}
			return button as proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton
		}),
		messageParamsJson: JSON.stringify(messageParamsJson)
	}
}

/** Media types that are valid at the top of an interactiveMessage header. */
export const hasValidInteractiveHeader = (message: WAMessageContent): boolean => {
	return !!(
		message.imageMessage ||
		message.videoMessage ||
		message.documentMessage ||
		message.productMessage ||
		message.locationMessage
	)
}

/**
 * Determines whether a message needs a biz binary node on the outgoing stanza.
 * Interactive shapes (buttons/list/template/native-flow) are rejected or
 * rendered stripped without it.
 */
export const shouldIncludeBizBinaryNode = (message: WAMessageContent): boolean => {
	return !!(
		message.buttonsMessage ||
		message.listMessage ||
		message.templateMessage ||
		(message.interactiveMessage && message.interactiveMessage.nativeFlowMessage)
	)
}

export const generateWAMessageContent = async (
	message: AnyMessageContent,
	options: MessageContentGenerationOptions
) => {
	let m: WAMessageContent = {}
	if (hasNonNullishProperty(message, 'audioSticker')) {
		const requestedDuration = message.audioSticker.seconds
		if (
			typeof requestedDuration === 'number' &&
			(!Number.isFinite(requestedDuration) || requestedDuration < 0 || requestedDuration > 10)
		) {
			throw new Boom('Sound sticker audio must be 10 seconds or shorter', { statusCode: 400 })
		}

		const [{ stickerMessage }, { audioMessage }] = await Promise.all([
			prepareWAMessageMedia({ sticker: message.audioSticker.sticker, isAnimated: true }, options),
			prepareWAMessageMedia({ audio: message.audioSticker.audio, seconds: message.audioSticker.seconds }, options, 10)
		])
		if (!stickerMessage || !audioMessage) {
			throw new Boom('Failed to prepare audio sticker media', { statusCode: 500 })
		}
		if (typeof audioMessage.seconds !== 'number' || !Number.isFinite(audioMessage.seconds) || audioMessage.seconds > 10) {
			throw new Boom('Sound sticker audio must be 10 seconds or shorter', { statusCode: 400 })
		}
		stickerMessage.isAnimated = true
		stickerMessage.audioMessage = audioMessage
		stickerMessage.emojis = message.audioSticker.emojis
		stickerMessage.accessibilityLabel = message.audioSticker.accessibilityLabel
		stickerMessage.contextInfo = message.audioSticker.contextInfo
		m.audioStickerMessage = { message: { stickerMessage } }
	} else if (hasNonNullishProperty(message, 'text')) {
		const extContent = { text: message.text } as WATextMessage

		let urlInfo = message.linkPreview
		if (typeof urlInfo === 'undefined') {
			urlInfo = await generateLinkPreviewIfRequired(message.text, options.getUrlInfo, options.logger)
		}

		if (urlInfo) {
			extContent.matchedText = urlInfo['matched-text']
			extContent.jpegThumbnail = urlInfo.jpegThumbnail
			extContent.description = urlInfo.description
			extContent.title = urlInfo.title
			extContent.previewType = 0

			const img = urlInfo.highQualityThumbnail
			if (img) {
				extContent.thumbnailDirectPath = img.directPath
				extContent.mediaKey = img.mediaKey
				extContent.mediaKeyTimestamp = img.mediaKeyTimestamp
				extContent.thumbnailWidth = img.width
				extContent.thumbnailHeight = img.height
				extContent.thumbnailSha256 = img.fileSha256
				extContent.thumbnailEncSha256 = img.fileEncSha256
			}
		}

		if (options.backgroundColor) {
			extContent.backgroundArgb = await assertColor(options.backgroundColor)
		}

		if (options.font) {
			extContent.font = options.font
		}

		m.extendedTextMessage = extContent
	} else if (hasNonNullishProperty(message, 'markdownTable')) {
		const richResponse = markdownToAIRichResponse(message.markdownTable, { title: message.tableTitle })
		richResponse.contextInfo = { ...richResponse.contextInfo, ...message.contextInfo }
		m.botForwardedMessage = { message: { richResponseMessage: richResponse } }
	} else if (hasNonNullishProperty(message, 'contacts')) {
		const contactLen = message.contacts.contacts.length
		if (!contactLen) {
			throw new Boom('require atleast 1 contact', { statusCode: 400 })
		}

		if (contactLen === 1) {
			m.contactMessage = WAProto.Message.ContactMessage.create(message.contacts.contacts[0])
		} else {
			m.contactsArrayMessage = WAProto.Message.ContactsArrayMessage.create(message.contacts)
		}
	} else if (hasNonNullishProperty(message, 'location')) {
		m.locationMessage = WAProto.Message.LocationMessage.create(message.location)
	} else if (hasNonNullishProperty(message, 'react')) {
		if (!message.react.senderTimestampMs) {
			message.react.senderTimestampMs = Date.now()
		}

		const react =
			options.jid && isJidStatusBroadcast(options.jid) && message.react.key
				? {
						...message.react,
						key: {
							...message.react.key,
							remoteJid: message.react.key.remoteJid || options.jid,
							...(message.react.key.participant
								? { participant: jidNormalizedUser(message.react.key.participant) }
								: {})
						}
					}
				: message.react

		m.reactionMessage = WAProto.Message.ReactionMessage.create(react)
	} else if (hasNonNullishProperty(message, 'delete')) {
		m.protocolMessage = {
			key: message.delete,
			type: WAProto.Message.ProtocolMessage.Type.REVOKE
		}
	} else if (hasNonNullishProperty(message, 'forward')) {
		m = generateForwardMessageContent(message.forward, message.force)
	} else if (hasNonNullishProperty(message, 'disappearingMessagesInChat')) {
		const exp =
			typeof message.disappearingMessagesInChat === 'boolean'
				? message.disappearingMessagesInChat
					? WA_DEFAULT_EPHEMERAL
					: 0
				: message.disappearingMessagesInChat
		m = prepareDisappearingMessageSettingContent(exp)
	} else if (hasNonNullishProperty(message, 'groupInvite')) {
		m.groupInviteMessage = {}
		m.groupInviteMessage.inviteCode = message.groupInvite.inviteCode
		m.groupInviteMessage.inviteExpiration = message.groupInvite.inviteExpiration
		m.groupInviteMessage.caption = message.groupInvite.text

		m.groupInviteMessage.groupJid = message.groupInvite.jid
		m.groupInviteMessage.groupName = message.groupInvite.subject
		//TODO: use built-in interface and get disappearing mode info etc.
		//TODO: cache / use store!?
		if (options.getProfilePicUrl) {
			const pfpUrl = await options.getProfilePicUrl(message.groupInvite.jid, 'preview')
			if (pfpUrl) {
				const resp = await fetch(pfpUrl, { method: 'GET', dispatcher: options?.options?.dispatcher })
				if (resp.ok) {
					const buf = Buffer.from(await resp.arrayBuffer())
					m.groupInviteMessage.jpegThumbnail = buf
				}
			}
		}
	} else if (hasNonNullishProperty(message, 'pin')) {
		m.pinInChatMessage = {}
		m.messageContextInfo = {}

		m.pinInChatMessage.key = message.pin
		m.pinInChatMessage.type = message.type
		m.pinInChatMessage.senderTimestampMs = Date.now()

		m.messageContextInfo.messageAddOnDurationInSecs = message.type === 1 ? message.time || 86400 : 0
	} else if (hasNonNullishProperty(message, 'buttonReply')) {
		switch (message.type) {
			case 'template':
				m.templateButtonReplyMessage = {
					selectedDisplayText: message.buttonReply.displayText,
					selectedId: message.buttonReply.id,
					selectedIndex: message.buttonReply.index
				}
				break
			case 'plain':
				m.buttonsResponseMessage = {
					selectedButtonId: message.buttonReply.id,
					selectedDisplayText: message.buttonReply.displayText,
					type: proto.Message.ButtonsResponseMessage.Type.DISPLAY_TEXT
				}
				break
		}
	} else if (hasOptionalProperty(message, 'ptv') && message.ptv) {
		const isNewsletterJid = !!options.jid && isJidNewsletter(options.jid)
		// newsletters upload ptv as ptv (the raw-upload block remaps videoMessage -> ptvMessage);
		// everywhere else keep the classic videoMessage input and remap here
		const media = await prepareWAMessageMedia(
			{ video: message.video, ...(isNewsletterJid ? { ptv: true } : {}) } as any,
			options
		)
		m.ptvMessage = (isNewsletterJid ? (media as any).ptvMessage : (media as any).videoMessage) ?? (media as any).videoMessage
	} else if (hasNonNullishProperty(message, 'product')) {
		const { imageMessage } = await prepareWAMessageMedia({ image: message.product.productImage }, options)
		m.productMessage = WAProto.Message.ProductMessage.create({
			...message,
			product: {
				...message.product,
				productImage: imageMessage
			}
		})
	} else if (hasNonNullishProperty(message, 'listReply')) {
		m.listResponseMessage = { ...message.listReply }
	} else if (hasNonNullishProperty(message, 'event')) {
		m.eventMessage = {}
		const startTime = Math.floor(message.event.startDate.getTime() / 1000)

		if (message.event.call && options.getCallLink) {
			const token = await options.getCallLink(message.event.call, { startTime })
			m.eventMessage.joinLink = (message.event.call === 'audio' ? CALL_AUDIO_PREFIX : CALL_VIDEO_PREFIX) + token
		}

		m.messageContextInfo = {
			// encKey
			messageSecret: message.event.messageSecret || randomBytes(32)
		}

		m.eventMessage.name = message.event.name
		m.eventMessage.description = message.event.description
		m.eventMessage.startTime = startTime
		m.eventMessage.endTime = message.event.endDate ? message.event.endDate.getTime() / 1000 : undefined
		m.eventMessage.isCanceled = message.event.isCancelled ?? false
		m.eventMessage.extraGuestsAllowed = message.event.extraGuestsAllowed
		m.eventMessage.isScheduleCall = message.event.isScheduleCall ?? false
		m.eventMessage.location = message.event.location
	} else if (hasNonNullishProperty(message, 'poll')) {
		const selectableCount = message.poll.selectableOptionsCount ?? message.poll.selectableCount ?? 0
		const toAnnouncementGroup = message.poll.toAnnouncementGroup ?? false
		const pollType = message.poll.pollType ?? proto.Message.PollType.POLL

		if (!Array.isArray(message.poll.values)) {
			throw new Boom('Invalid poll values', { statusCode: 400 })
		}

		if (selectableCount < 0 || selectableCount > message.poll.values.length) {
			throw new Boom(`poll.selectableCount in poll should be >= 0 and <= ${message.poll.values.length}`, {
				statusCode: 400
			})
		}

		if (pollType === proto.Message.PollType.QUIZ) {
			if (selectableCount !== 1) {
				throw new Boom('quiz polls must allow exactly one selection', { statusCode: 400 })
			}
			if (!message.poll.correctAnswer) {
				throw new Boom('quiz polls need a correctAnswer', { statusCode: 400 })
			}
			if (!message.poll.values.includes(message.poll.correctAnswer)) {
				throw new Boom('quiz correctAnswer must be one of the poll values', { statusCode: 400 })
			}
		}

		if (message.poll.endTime !== undefined && message.poll.endTime <= Date.now() / 1000) {
			throw new Boom('poll endTime must be in the future', { statusCode: 400 })
		}

		m.messageContextInfo = {
			// encKey
			messageSecret: message.poll.messageSecret || randomBytes(32)
		}

		const { contentType, optionImageHashes } = message.poll as any
		const pollCreationMessage: proto.Message.IPollCreationMessage = {
			name: message.poll.name,
			selectableOptionsCount: selectableCount,
			pollContentType: contentType && (proto.Message.PollContentType as any)[contentType],
			options: message.poll.values.map((optionName: string, index: number) => {
				const imageHash = optionImageHashes?.[index]
				if (!imageHash) return { optionName }
				// WhatsApp matches the option against the child's fileSha256 using this hash.
				const nameHash = sha256(Buffer.from(optionName)).toString('hex')
				const optionHash = sha256(Buffer.from(nameHash + Buffer.from(imageHash).toString('base64'))).toString('hex')
				return { optionName, optionHash }
			}),
			pollType,
			correctAnswer: message.poll.correctAnswer ? { optionName: message.poll.correctAnswer } : undefined,
			endTime: message.poll.endTime,
			hideParticipantName: message.poll.hideParticipantName,
			allowAddOption: message.poll.allowAddOption
		}

		if (toAnnouncementGroup) {
			// poll v2 is for community announcement groups (single select and multiple)
			m.pollCreationMessageV2 = pollCreationMessage
		} else {
			if (selectableCount === 1 || contentType === 'IMAGE') {
				//poll v3 is for single select polls
				m.pollCreationMessageV3 = pollCreationMessage
			} else {
				// poll for multiple choice polls
				m.pollCreationMessage = pollCreationMessage
			}
		}
	} else if (hasNonNullishProperty(message, 'pollAddOption')) {
		if (!message.pollAddOption.option) {
			throw new Boom('pollAddOption needs an option', { statusCode: 400 })
		}
		m.pollAddOptionMessage = {
			pollCreationMessageKey: message.pollAddOption.pollCreationMessageKey,
			addOption: {
				optionName: message.pollAddOption.option,
				optionHash: sha256(Buffer.from(message.pollAddOption.option)).toString()
			}
		}
	} else if (hasNonNullishProperty(message, 'pollUpdateMessage')) {
		m.pollUpdateMessage = message.pollUpdateMessage
	} else if (hasNonNullishProperty(message, 'pollAddOptionMessage')) {
		m.pollAddOptionMessage = message.pollAddOptionMessage
	} else if (hasNonNullishProperty(message, 'album')) {
		m.albumMessage = {
			expectedImageCount: message.album.expectedImageCount,
			expectedVideoCount: message.album.expectedVideoCount
		}
	} else if (hasNonNullishProperty(message, 'sharePhoneNumber')) {
		m.protocolMessage = {
			type: proto.Message.ProtocolMessage.Type.SHARE_PHONE_NUMBER
		}
	} else if (hasNonNullishProperty(message, 'requestPhoneNumber')) {
		m.requestPhoneNumberMessage = {}
	} else if (hasNonNullishProperty(message, 'limitSharing')) {
		m.protocolMessage = {
			type: proto.Message.ProtocolMessage.Type.LIMIT_SHARING,
			limitSharing: {
				sharingLimited: message.limitSharing === true,
				trigger: 1,
				limitSharingSettingTimestamp: Date.now(),
				initiatedByMe: true
			}
		}
	} else {
		m = await prepareWAMessageMedia(message as AnyMediaMessageContent, options)
	}

	// Interactive messages: native-flow buttons wrap the content built above
	// (a text body, or a prepared media header). `interactiveButtons` is the
	// gifted-btns-style alias for `nativeFlow`. This is a second stage, not
	// another branch of the chain above: `{ text, nativeFlow }` must reach
	// here, and the text branch above would swallow it first.
	if ('nativeFlow' in message || 'interactiveButtons' in message) {
		const flowButtons = message.nativeFlow ?? message.interactiveButtons
		if (!flowButtons) {
			throw new Boom('nativeFlow buttons are required', { statusCode: 400 })
		}
		const flowMessage = { ...message, nativeFlow: flowButtons }
		const interactiveMessage: proto.Message.IInteractiveMessage = {
			nativeFlowMessage: prepareNativeFlowButtons(flowMessage)
		}
		if (hasOptionalProperty(message, 'bizJid')) {
			interactiveMessage.collectionMessage = {
				bizJid: message.bizJid,
				id: message.id,
				messageVersion: 1
			}
		} else if (hasOptionalProperty(message, 'shopSurface')) {
			interactiveMessage.shopStorefrontMessage = {
				surface: message.shopSurface as unknown as proto.Message.InteractiveMessage.ShopMessage.Surface,
				id: message.id,
				messageVersion: 1
			}
		}
		if (hasOptionalProperty(message, 'text')) {
			interactiveMessage.body = { text: message.text }
		} else {
			if (hasOptionalProperty(message, 'caption')) {
				const isValidHeader = hasValidInteractiveHeader(m)
				if (!isValidHeader) {
					throw new Boom('Invalid media type for interactive message header', { statusCode: 400 })
				}
				interactiveMessage.header = {
					title: message.title || '',
					subtitle: message.subtitle || '',
					hasMediaAttachment: isValidHeader
				}
				interactiveMessage.body = { text: message.caption }
			}
			// NOTE: the reference also sets interactiveMessage.jpegThumbnail
			// from message.thumbnail, but neither proto defines that field on
			// InteractiveMessage, so it is dropped on encode — omitted here.
			if (interactiveMessage.header) {
				Object.assign(interactiveMessage.header, m)
			}
		}
		if (hasOptionalProperty(message, 'audioFooter')) {
			const { audioMessage } = await prepareWAMessageMedia({ audio: message.audioFooter }, options)
			interactiveMessage.footer = {
				audioMessage,
				hasMediaAttachment: true
			}
		} else if (hasOptionalProperty(message, 'footer')) {
			interactiveMessage.footer = { text: message.footer }
		}
		m = { interactiveMessage }
	}

	if (
		(hasOptionalProperty(message, 'viewOnceV2') && !!message.viewOnceV2) ||
		(hasOptionalProperty(message, 'viewOnceV2Extension') && !!message.viewOnceV2Extension)
	) {
		if (m.extendedTextMessage) m.extendedTextMessage.viewOnce = true
		else if (m.imageMessage) m.imageMessage.viewOnce = true
		else if (m.videoMessage) m.videoMessage.viewOnce = true
		else if (m.ptvMessage) m.ptvMessage.viewOnce = true
		else if (m.audioMessage) m.audioMessage.viewOnce = true

		m =
			hasOptionalProperty(message, 'viewOnceV2') && !!message.viewOnceV2
				? { viewOnceMessageV2: { message: m } }
				: { viewOnceMessageV2Extension: { message: m } }
	} else if (hasOptionalProperty(message, 'viewOnce') && !!message.viewOnce) {
		m = { viewOnceMessage: { message: m } }
	}

	if (
		(hasOptionalProperty(message, 'mentions') && message.mentions?.length) ||
		(hasOptionalProperty(message, 'mentionAll') && message.mentionAll)
	) {
		const messageType = Object.keys(m)[0]! as Extract<keyof proto.IMessage, MessageWithContextInfo>
		const key = m[messageType]
		if (key && 'contextInfo' in key) {
			key.contextInfo = key.contextInfo || {}
			if (message.mentions?.length) {
				key.contextInfo.mentionedJid = message.mentions
			}

			if (message.mentionAll) {
				key.contextInfo.nonJidMentions = 1
			}
		} else if (key!) {
			key.contextInfo = {
				mentionedJid: message.mentions,
				nonJidMentions: message.mentionAll ? 1 : 0
			}
		}
	}

	if (hasOptionalProperty(message, 'edit')) {
		m = {
			protocolMessage: {
				key: message.edit,
				editedMessage: m,
				timestampMs: Date.now(),
				type: WAProto.Message.ProtocolMessage.Type.MESSAGE_EDIT
			}
		}
	}

	if (hasOptionalProperty(message, 'contextInfo') && !!message.contextInfo) {
		const messageType = Object.keys(m)[0]! as Extract<keyof proto.IMessage, MessageWithContextInfo>
		const key = m[messageType]
		if ('contextInfo' in key! && !!key.contextInfo) {
			key.contextInfo = { ...key.contextInfo, ...message.contextInfo }
		} else if (key!) {
			key.contextInfo = message.contextInfo
		}
	}

	if (hasOptionalProperty(message, 'albumParentKey') && !!message.albumParentKey) {
		m.messageContextInfo = {
			...m.messageContextInfo,
			messageAssociation: {
				associationType: WAProto.MessageAssociation.AssociationType.MEDIA_ALBUM,
				parentMessageKey: message.albumParentKey
			}
		}
	}

	if (shouldIncludeReportingToken(m)) {
		m.messageContextInfo = m.messageContextInfo || {}
		if (!m.messageContextInfo.messageSecret) {
			m.messageContextInfo.messageSecret = randomBytes(32)
		}
	}

	return WAProto.Message.create(m)
}

export const generateWAMessageFromContent = (
	jid: string,
	message: WAMessageContent,
	options: MessageGenerationOptionsFromContent
) => {
	// set timestamp to now
	// if not specified
	if (!options.timestamp) {
		options.timestamp = new Date()
	}

	const innerMessage = normalizeMessageContent(message)!
	const timestamp = unixTimestampSeconds(options.timestamp)
	const { quoted, userJid } = options

	const isNewsletter = isJidNewsletter(jid)
	const quotedChat = quoted?.key.remoteJid
	// WA Web only lets a channel post quote the same channel, so a quote from another chat is left out
	const canQuote = !isNewsletter || !quotedChat || jidNormalizedUser(quotedChat) === jidNormalizedUser(jid)

	// plain text has nowhere to carry the quote, so send it as extended text like sendMessage does
	if (quoted && canQuote && typeof innerMessage.conversation === 'string') {
		innerMessage.extendedTextMessage = { text: innerMessage.conversation }
		delete innerMessage.conversation
	}

	const key = getContentType(innerMessage)! as Exclude<keyof proto.IMessage, 'conversation'>

	if (quoted && canQuote) {
		// WAWebMsgModelUtils.getQuotedParticipantForContextInfo sets participant to the channel JID for channel posts,
		// and WAWebNewsletterSendMsgActionUtils.validateMsgDataForMsgSend rejects any other participant.
		const participant = isNewsletter
			? jid
			: isJidNewsletter(quotedChat ?? undefined)
				? quotedChat
				: quoted.key.fromMe
					? userJid // TODO: Add support for LIDs
					: quoted.participant || quoted.key.participant || quoted.key.remoteJid

		let quotedMsg = normalizeMessageContent(quoted.message)!
		const msgType = getContentType(quotedMsg)!
		// strip any redundant properties
		quotedMsg = proto.Message.create({ [msgType]: quotedMsg[msgType] })

		// copy the quoted payload so stripping its context leaves the caller's message as it was
		const quotedContent = quotedMsg[msgType]
		if (typeof quotedContent === 'object' && quotedContent && 'contextInfo' in quotedContent) {
			const copy = { ...quotedContent }
			delete copy.contextInfo
			quotedMsg = proto.Message.create({ [msgType]: copy })
		}

		const contextInfo: proto.IContextInfo =
			('contextInfo' in innerMessage[key]! && innerMessage[key]?.contextInfo) || {}
		contextInfo.participant = jidNormalizedUser(participant!)
		contextInfo.stanzaId = quoted.key.id
		contextInfo.quotedMessage = quotedMsg

		// WAWebMsgModel.msgContextInfo only sets remoteJid when the quote comes from another chat
		// (a group or status quoted in a private reply). A device suffix or the LID/PN alias of
		// the same 1:1 chat is not another chat, and mobile clients drop the quote when it is set.
		const isSameChat = [quotedChat, quoted.key.remoteJidAlt].some(
			chat => !!chat && jidNormalizedUser(chat) === jidNormalizedUser(jid)
		)
		if (quotedChat && !isSameChat) {
			contextInfo.remoteJid = quotedChat
		}

		if (contextInfo && innerMessage[key]) {
			/* @ts-ignore */
			innerMessage[key].contextInfo = contextInfo
		}
	}

	if (
		// if we want to send a disappearing message
		!!options?.ephemeralExpiration &&
		// and it's not a protocol message -- delete, toggle disappear message
		key !== 'protocolMessage' &&
		// already not converted to disappearing message
		key !== 'ephemeralMessage' &&
		// newsletters don't support ephemeral messages
		!isJidNewsletter(jid)
	) {
		/* @ts-ignore */
		innerMessage[key].contextInfo = {
			...((innerMessage[key] as any).contextInfo || {}),
			expiration: options.ephemeralExpiration || WA_DEFAULT_EPHEMERAL
			//ephemeralSettingTimestamp: options.ephemeralOptions.eph_setting_ts?.toString()
		}
	}

	message = WAProto.Message.create(message)

	const messageJSON = {
		key: {
			remoteJid: jid,
			fromMe: true,
			id: options?.messageId || generateMessageIDV2()
		},
		message: message,
		messageTimestamp: timestamp,
		messageStubParameters: [],
		participant: isJidGroup(jid) || isJidStatusBroadcast(jid) ? userJid : undefined, // TODO: Add support for LIDs
		status: WAMessageStatus.PENDING
	}
	return WAProto.WebMessageInfo.fromObject(messageJSON) as WAMessage
}

export const generateWAMessage = async (jid: string, content: AnyMessageContent, options: MessageGenerationOptions) => {
	// ensure msg ID is with every log
	options.logger = options?.logger?.child({ msgId: options.messageId })
	// Pass jid in the options to generateWAMessageContent
	return generateWAMessageFromContent(jid, await generateWAMessageContent(content, { ...options, jid }), options)
}

/** Get the key to access the true type of content */
export const getContentType = (content: proto.IMessage | undefined) => {
	if (content) {
		const keys = Object.keys(content)
		const key = keys.find(k => (k === 'conversation' || k.includes('Message')) && k !== 'senderKeyDistributionMessage')
		return key as keyof typeof content
	}
}

/**
 * Normalizes ephemeral, view once messages to regular message content
 * Eg. image messages in ephemeral messages, in view once messages etc.
 * @param content
 * @returns
 */
export const normalizeMessageContent = (content: WAMessageContent | null | undefined): WAMessageContent | undefined => {
	if (!content) {
		return undefined
	}

	// set max iterations to prevent an infinite loop
	for (let i = 0; i < 5; i++) {
		const inner = getFutureProofMessage(content)
		if (!inner) {
			break
		}

		content = inner.message
	}

	return content!

	function getFutureProofMessage(message: typeof content) {
		return (
			message?.audioStickerMessage ||
			message?.ephemeralMessage ||
			message?.viewOnceMessage ||
			message?.documentWithCaptionMessage ||
			message?.viewOnceMessageV2 ||
			message?.viewOnceMessageV2Extension ||
			message?.editedMessage ||
			message?.associatedChildMessage ||
			message?.pollCreationOptionImageMessage ||
			message?.groupStatusMessage ||
			message?.groupStatusMessageV2
		)
	}
}

/**
 * Check whether a message is a view-once image, video, video note, or audio.
 * The WhatsApp stanza metadata is required for the client to recognize these
 * media envelopes consistently, including when wrapped in ephemeral content.
 */
export const isViewOnceMessage = (content: WAMessageContent | null | undefined) => {
	const inner = content?.ephemeralMessage?.message ?? content
	const wrapped = (inner?.viewOnceMessage || inner?.viewOnceMessageV2 || inner?.viewOnceMessageV2Extension)?.message
	return !!(wrapped?.imageMessage || wrapped?.videoMessage || wrapped?.ptvMessage || wrapped?.audioMessage)
}

/** Media kinds that can appear inside a view-once envelope. */
export type ViewOnceMediaType = 'image' | 'video' | 'audio' | 'document' | 'ptv'

export type ExtractedViewOnceMedia = {
	media: DownloadableMessage & Record<string, any>
	mediaType: ViewOnceMediaType
	isViewOnce: boolean
}

const VIEW_ONCE_MEDIA: Record<string, ViewOnceMediaType> = {
	imageMessage: 'image',
	videoMessage: 'video',
	audioMessage: 'audio',
	documentMessage: 'document',
	ptvMessage: 'ptv'
}

/** Unwrap disappearing/view-once wrappers and return media metadata, if present. */
export const extractViewOnceMedia = (content: WAMessageContent | null | undefined): ExtractedViewOnceMedia | undefined => {
	if (!content) {
		return undefined
	}

	const seenWrapper = (node: WAMessageContent | null | undefined, depth = 0): boolean => {
		if (!node || depth > 5) {
			return false
		}

		if (node.viewOnceMessage?.message || node.viewOnceMessageV2?.message || node.viewOnceMessageV2Extension?.message) {
			return true
		}

		return seenWrapper(node.ephemeralMessage?.message, depth + 1)
	}

	const wrapped = seenWrapper(content)
	const inner = normalizeMessageContent(content)
	if (!inner) {
		return undefined
	}

	const innerType = getContentType(inner)
	const mediaType = innerType && VIEW_ONCE_MEDIA[innerType]
	if (!innerType || !mediaType) {
		return undefined
	}

	const media = inner[innerType] as ExtractedViewOnceMedia['media']
	return { media, mediaType, isViewOnce: wrapped || media?.viewOnce === true }
}

/**
 * Extract the true message content from a message
 * Eg. extracts the inner message from a disappearing message/view once message
 */
export const extractMessageContent = (content: WAMessageContent | undefined | null): WAMessageContent | undefined => {
	const extractFromTemplateMessage = (
		msg: proto.Message.TemplateMessage.IHydratedFourRowTemplate | proto.Message.IButtonsMessage
	) => {
		if (msg.imageMessage) {
			return { imageMessage: msg.imageMessage }
		} else if (msg.documentMessage) {
			return { documentMessage: msg.documentMessage }
		} else if (msg.videoMessage) {
			return { videoMessage: msg.videoMessage }
		} else if (msg.locationMessage) {
			return { locationMessage: msg.locationMessage }
		} else {
			return {
				conversation:
					'contentText' in msg ? msg.contentText : 'hydratedContentText' in msg ? msg.hydratedContentText : ''
			}
		}
	}

	content = normalizeMessageContent(content)

	if (content?.buttonsMessage) {
		return extractFromTemplateMessage(content.buttonsMessage)
	}

	if (content?.templateMessage?.hydratedFourRowTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.hydratedFourRowTemplate)
	}

	if (content?.templateMessage?.hydratedTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.hydratedTemplate)
	}

	if (content?.templateMessage?.fourRowTemplate) {
		return extractFromTemplateMessage(content?.templateMessage?.fourRowTemplate)
	}

	return content
}

/**
 * Returns the device predicted by message ID
 */
export const getDevice = (id: string) =>
	/^3A.{18}$/.test(id)
		? 'ios'
		: /^3E.{20}$/.test(id)
			? 'web'
			: /^(.{21}|.{32})$/.test(id)
				? 'android'
				: /^(3F|.{18}$)/.test(id)
					? 'desktop'
					: 'unknown'

/** Upserts a receipt in the message */
export const updateMessageWithReceipt = (msg: Pick<WAMessage, 'userReceipt'>, receipt: MessageUserReceipt) => {
	msg.userReceipt = msg.userReceipt || []
	const recp = msg.userReceipt.find(m => m.userJid === receipt.userJid)
	if (recp) {
		Object.assign(recp, receipt)
	} else {
		msg.userReceipt.push(receipt)
	}
}

/** Update the message with a new reaction */
export const updateMessageWithReaction = (msg: Pick<WAMessage, 'reactions'>, reaction: proto.IReaction) => {
	const authorID = getKeyAuthor(reaction.key)

	const reactions = (msg.reactions || []).filter(r => getKeyAuthor(r.key) !== authorID)
	reaction.text = reaction.text || ''
	reactions.push(reaction)
	msg.reactions = reactions
}

/** Update the message with a new poll update */
export const updateMessageWithPollUpdate = (msg: Pick<WAMessage, 'pollUpdates'>, update: proto.IPollUpdate) => {
	const authorID = getKeyAuthor(update.pollUpdateMessageKey)

	const reactions = (msg.pollUpdates || []).filter(r => getKeyAuthor(r.pollUpdateMessageKey) !== authorID)
	if (update.vote?.selectedOptions?.length) {
		reactions.push(update)
	}

	msg.pollUpdates = reactions
}

/** Update the message with a new event response */
export const updateMessageWithEventResponse = (
	msg: Pick<WAMessage, 'eventResponses'>,
	update: proto.IEventResponse
) => {
	const authorID = getKeyAuthor(update.eventResponseMessageKey)

	const responses = (msg.eventResponses || []).filter(r => getKeyAuthor(r.eventResponseMessageKey) !== authorID)
	responses.push(update)

	msg.eventResponses = responses
}

type VoteAggregation = {
	name: string
	voters: string[]
}

/**
 * Aggregates all poll updates in a poll.
 * @param msg the poll creation message
 * @param meId your jid
 * @returns A list of options & their voters
 */
export function getAggregateVotesInPollMessage(
	{ message, pollUpdates }: Pick<WAMessage, 'pollUpdates' | 'message'>,
	meId?: string
) {
	const opts =
		message?.pollCreationMessage?.options ||
		message?.pollCreationMessageV2?.options ||
		message?.pollCreationMessageV3?.options ||
		[]
	const voteHashMap = opts.reduce(
		(acc, opt) => {
			const hash = sha256(Buffer.from(opt.optionName || '')).toString()
			acc[hash] = {
				name: opt.optionName || '',
				voters: []
			}
			return acc
		},
		{} as { [_: string]: VoteAggregation }
	)

	for (const update of pollUpdates || []) {
		const { vote } = update
		if (!vote) {
			continue
		}

		for (const option of vote.selectedOptions || []) {
			const hash = option.toString()
			let data = voteHashMap[hash]
			if (!data) {
				voteHashMap[hash] = {
					name: 'Unknown',
					voters: []
				}
				data = voteHashMap[hash]
			}

			voteHashMap[hash]!.voters.push(getKeyAuthor(update.pollUpdateMessageKey, meId))
		}
	}

	return Object.values(voteHashMap)
}

type ResponseAggregation = {
	response: string
	responders: string[]
}

/**
 * Aggregates all event responses in an event message.
 * @param msg the event creation message
 * @param meId your jid
 * @returns A list of response types & their responders
 */
export function getAggregateResponsesInEventMessage(
	{ eventResponses }: Pick<WAMessage, 'eventResponses'>,
	meId?: string
) {
	const responseTypes = ['GOING', 'NOT_GOING', 'MAYBE']
	const responseMap: { [_: string]: ResponseAggregation } = {}

	for (const type of responseTypes) {
		responseMap[type] = {
			response: type,
			responders: []
		}
	}

	for (const update of eventResponses || []) {
		const responseType = (update as any).eventResponse || 'UNKNOWN'
		if (responseType !== 'UNKNOWN' && responseMap[responseType]) {
			responseMap[responseType].responders.push(getKeyAuthor(update.eventResponseMessageKey, meId))
		}
	}

	return Object.values(responseMap)
}

/** Given a list of message keys, aggregates them by chat & sender. Useful for sending read receipts in bulk */
export const aggregateMessageKeysNotFromMe = (keys: WAMessageKey[]) => {
	const keyMap: { [id: string]: { jid: string; participant: string | undefined; messageIds: string[] } } = {}
	for (const { remoteJid, id, participant, fromMe } of keys) {
		if (!fromMe) {
			const uqKey = `${remoteJid}:${participant || ''}`
			if (!keyMap[uqKey]) {
				keyMap[uqKey] = {
					jid: remoteJid!,
					participant: participant!,
					messageIds: []
				}
			}

			keyMap[uqKey].messageIds.push(id!)
		}
	}

	return Object.values(keyMap)
}

type DownloadMediaMessageContext = {
	reuploadRequest: (msg: WAMessage) => Promise<WAMessage>
	logger: ILogger
}

const REUPLOAD_REQUIRED_STATUS = [410, 404]

const mediaLinkExpiry = (link: string) => {
	let values: string[]
	try {
		values = new URL(link, 'https://mmg.whatsapp.net').searchParams.getAll('oe')
	} catch {
		return undefined
	}

	const [oe] = values
	if (values.length !== 1 || !oe || !/^[0-9a-f]+$/i.test(oe)) {
		return undefined
	}

	const expiry = parseInt(oe, 16) * 1000
	return Number.isSafeInteger(expiry) ? expiry : undefined
}

const isExpiredLinkError = (error: unknown, message: WAMessage) => {
	let link: unknown = (error as { data?: { url?: unknown } } | undefined)?.data?.url
	if (typeof link !== 'string' && !(link instanceof URL)) {
		const content = extractMessageContent(message.message)
		const contentType = content ? getContentType(content) : undefined
		const media = (contentType && content?.[contentType]) as { url?: string | null; directPath?: string | null } | undefined
		link = media?.directPath || media?.url
	}

	if (!link) {
		return false
	}

	const expiry = mediaLinkExpiry(link.toString())
	return expiry !== undefined && expiry <= Date.now()
}

/**
 * Downloads the given message. Throws an error if it's not a media message
 */
export const downloadMediaMessage = async <Type extends 'buffer' | 'stream'>(
	message: WAMessage,
	type: Type,
	options: MediaDownloadOptions,
	ctx?: DownloadMediaMessageContext
) => {
	const result = await downloadMsg().catch(async error => {
		const status = error?.output?.statusCode ?? error?.status
		const shouldReupload =
			typeof status === 'number' &&
			(REUPLOAD_REQUIRED_STATUS.includes(status) || (status === 403 && isExpiredLinkError(error, message)))
		if (ctx && shouldReupload) {
			ctx.logger.info({ key: message.key }, 'sending reupload media request...')
			// request reupload
			message = await ctx.reuploadRequest(message)
			const result = await downloadMsg()
			return result
		}

		throw error
	})

	return result as Type extends 'buffer' ? Buffer : Transform

	async function downloadMsg() {
		const mContent = extractMessageContent(message.message)
		if (!mContent) {
			throw new Boom('No message present', { statusCode: 400, data: message })
		}

		const contentType = getContentType(mContent)
		let mediaType = contentType?.replace('Message', '') as MediaType
		const media = mContent[contentType!]

		if (
			!media ||
			typeof media !== 'object' ||
			(!('url' in media) && !('directPath' in media) && !('thumbnailDirectPath' in media))
		) {
			throw new Boom(`"${contentType}" message is not a media message`)
		}

		let download: DownloadableMessage
		if ('thumbnailDirectPath' in media && !('url' in media)) {
			download = {
				directPath: media.thumbnailDirectPath,
				mediaKey: media.mediaKey
			}
			mediaType = 'thumbnail-link'
		} else {
			download = media
		}

		const stream = await downloadContentFromMessage(download, mediaType, options)
		if (type === 'buffer') {
			const bufferArray: Buffer[] = []
			for await (const chunk of stream) {
				bufferArray.push(chunk)
			}

			return Buffer.concat(bufferArray)
		}

		return stream
	}
}

/** Download view-once media, requesting a fresh copy first if it has no URL. */
export const downloadViewOnceMessage = async <Type extends 'buffer' | 'stream'>(
	message: WAMessage,
	type: Type,
	options: MediaDownloadOptions,
	ctx?: DownloadMediaMessageContext
) => {
	const extracted = extractViewOnceMedia(message.message)
	if (!extracted?.isViewOnce) {
		throw new Boom('message is not a view once media message', { statusCode: 400, data: message })
	}

	const { media } = extracted
	if (!media.url && !media.directPath) {
		if (!media.mediaKey || !ctx?.reuploadRequest) {
			throw new Boom('view once media has no download URL; provide reuploadRequest to ask the sender to re-serve it', {
				statusCode: 400,
				data: message
			})
		}

		ctx.logger.info({ key: message.key }, 'view once media has no URL, requesting re-upload...')
		message = await ctx.reuploadRequest(message)
	}

	return downloadMediaMessage(message, type, options, ctx)
}

/** Checks whether the given message is a media message; if it is returns the inner content */
export const assertMediaContent = (content: proto.IMessage | null | undefined) => {
	content = extractMessageContent(content)
	const mediaContent =
		content?.documentMessage ||
		content?.imageMessage ||
		content?.videoMessage ||
		content?.audioMessage ||
		content?.stickerMessage
	if (!mediaContent) {
		throw new Boom('given message is not a media message', { statusCode: 400, data: content })
	}

	return mediaContent
}
