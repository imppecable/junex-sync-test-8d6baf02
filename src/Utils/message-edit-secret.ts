import { createHmac } from 'crypto'
import { proto } from '../../WAProto/index.js'
import { aesDecryptGCM } from './crypto'

/**
 * Decryption of `secretEncryptedMessage` edits (SecretEncType.MESSAGE_EDIT).
 *
 * Newer WhatsApp clients no longer send a message edit as a plaintext
 * `protocolMessage`. They wrap the edited content in a secret-encrypted
 * envelope:
 *
 * ```proto
 * secretEncryptedMessage {
 *   targetMessageKey { remoteJid, fromMe, id }
 *   encPayload  // AES-256-GCM ciphertext, tag appended
 *   encIv       // 12 bytes
 *   secretEncType = MESSAGE_EDIT
 * }
 * ```
 *
 * The key comes from the ORIGINAL message's `messageContextInfo.messageSecret`
 * (whatsmeow `generateMsgSecretKey`, WA Web `msgSecretKey`):
 *
 * ```
 * info = originalMsgId ‖ originalSenderJid ‖ editorJid ‖ "Message Edit"
 * key  = HKDF-SHA256(ikm = messageSecret, salt = 32 zero bytes, info, 32)
 * text = AES-256-GCM(key, encIv, encPayload)      // no AAD
 * ```
 *
 * The plaintext is a full `proto.Message` whose `protocolMessage.editedMessage`
 * holds the new content. Both JIDs are non-AD (no device suffix). The GCM tag
 * authenticates the derivation, so a wrong secret or a wrong sender spelling
 * simply fails to decrypt — which is what makes trying LID and PN forms safe.
 */

const EDIT_LABEL = 'Message Edit'
const HKDF_SALT = Buffer.alloc(32)
const GCM_TAG_LENGTH = 16
const IV_LENGTH = 12

/** Message containers that can wrap the envelope. */
const ENVELOPE_CONTAINERS = [
	'message',
	'ephemeralMessage',
	'deviceSentMessage',
	'viewOnceMessage',
	'viewOnceMessageV2',
	'viewOnceMessageV2Extension',
	'documentWithCaptionMessage'
] as const

export type MessageEditContext = {
	/** 32-byte secret of the message being edited */
	messageSecret: Uint8Array
	/** JID spellings (LID / PN, no device suffix) of the original sender */
	senderCandidates: string[]
	/** JID spellings (LID / PN, no device suffix) of the account that edited */
	editorCandidates: string[]
}

export type DecryptedMessageEdit = {
	message: proto.Message
	editedMessage: proto.IMessage
	key: Buffer
	sender: string
	editor: string
}

const toBuffer = (value?: Uint8Array | null): Buffer | null => {
	if (!value) return null
	return Buffer.isBuffer(value) ? value : Buffer.from(value)
}

/** `MESSAGE_EDIT` is 2; the proto also allows the enum name to arrive as a string. */
export const isMessageEditEnvelope = (envelope?: proto.Message.ISecretEncryptedMessage | null): boolean => {
	if (!envelope) return false
	const type = envelope.secretEncType as unknown
	return (
		type === proto.Message.SecretEncryptedMessage.SecretEncType.MESSAGE_EDIT ||
		type === 'MESSAGE_EDIT' ||
		type === 2
	)
}

/** Find a MESSAGE_EDIT envelope inside a (possibly wrapped) message. */
export const extractSecretEncryptedMessage = (
	message?: proto.IMessage | null
): proto.Message.ISecretEncryptedMessage | null => {
	if (!message) return null

	let current: proto.IMessage | null | undefined = message
	for (const container of ENVELOPE_CONTAINERS) {
		if (container === 'message') {
			if (isMessageEditEnvelope(current?.secretEncryptedMessage)) {
				return current!.secretEncryptedMessage!
			}
			continue
		}

		const carrier = current as unknown as Record<string, { message?: proto.IMessage } | undefined>
		const wrapper: { message?: proto.IMessage } | undefined = carrier?.[container]
		if (wrapper?.message) {
			current = wrapper.message
			if (isMessageEditEnvelope(current?.secretEncryptedMessage)) {
				return current!.secretEncryptedMessage!
			}
		}
	}

	return null
}

/** RFC 5869 HKDF-SHA256 with an explicit salt; length stays within one block. */
const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Buffer => {
	const prk = createHmac('sha256', salt).update(ikm).digest()
	const blocks: Buffer[] = []
	let previous = Buffer.alloc(0)

	for (let counter = 1; blocks.length * 32 < length; counter++) {
		previous = createHmac('sha256', prk)
			.update(Buffer.concat([previous, info, Buffer.from([counter])]))
			.digest()
		blocks.push(previous)
	}

	return Buffer.concat(blocks).subarray(0, length)
}

/** Use-case info: originalMsgId ‖ originalSender ‖ editor ‖ "Message Edit". */
export const messageEditInfo = (originalMsgId: string, originalSender: string, editor: string): Buffer =>
	Buffer.concat([
		Buffer.from(originalMsgId, 'utf8'),
		Buffer.from(originalSender, 'utf8'),
		Buffer.from(editor, 'utf8'),
		Buffer.from(EDIT_LABEL, 'utf8')
	])

export const deriveMessageEditKey = (
	messageSecret: Uint8Array,
	originalMsgId: string,
	originalSender: string,
	editor: string
): Buffer => hkdf(messageSecret, HKDF_SALT, messageEditInfo(originalMsgId, originalSender, editor), 32)

/** New content of a decrypted edit, whatever shape the client used. */
export const editedMessageOf = (decoded?: proto.IMessage | null): proto.IMessage | null => {
	if (!decoded) return null

	const protocolMessage = decoded.protocolMessage
	if (protocolMessage?.editedMessage) {
		return protocolMessage.editedMessage
	}

	const nestedEdited = decoded.editedMessage?.message?.protocolMessage?.editedMessage
	if (nestedEdited) {
		return nestedEdited
	}

	// Some clients put the edited content at the top level of the plaintext.
	if (decoded.conversation || decoded.extendedTextMessage || decoded.imageMessage || decoded.videoMessage) {
		return decoded
	}

	return null
}

/**
 * Structural problems with an envelope that no key can fix: an IV that is not
 * 12 bytes, a payload too short to carry a GCM tag, or no payload at all.
 * Returns a short reason, or `null` when the envelope looks usable.
 */
export const envelopeShapeProblem = (envelope?: proto.Message.ISecretEncryptedMessage | null): string | null => {
	if (!envelope) return 'missing envelope'

	const payload = toBuffer(envelope.encPayload)
	const iv = toBuffer(envelope.encIv)

	if (!payload || !payload.length) return 'missing encPayload'
	if (!iv || !iv.length) return 'missing encIv'
	if (iv.length !== IV_LENGTH) return `encIv is ${iv.length} bytes, expected ${IV_LENGTH}`
	if (payload.length <= GCM_TAG_LENGTH) return `encPayload is ${payload.length} bytes, needs more than ${GCM_TAG_LENGTH}`

	return null
}

/**
 * Decrypt a MESSAGE_EDIT envelope.
 *
 * Every (sender, editor) spelling is attempted; the GCM tag rejects the wrong
 * ones. Returns `null` when the payload cannot be authenticated — never throws,
 * so a bad envelope cannot break the receive path.
 */
export const decryptMessageEdit = (
	envelope: proto.Message.ISecretEncryptedMessage,
	{ messageSecret, senderCandidates, editorCandidates }: MessageEditContext
): DecryptedMessageEdit | null => {
	const originalMsgId = envelope.targetMessageKey?.id
	const secret = toBuffer(messageSecret)
	const payload = toBuffer(envelope.encPayload)
	const iv = toBuffer(envelope.encIv)

	if (!originalMsgId || !secret || secret.length !== 32) return null
	if (!payload || !iv || iv.length !== IV_LENGTH || payload.length <= GCM_TAG_LENGTH) return null

	const senders = [...new Set((senderCandidates || []).filter(Boolean))]
	const editors = [...new Set((editorCandidates || []).filter(Boolean))]
	const noAad = new Uint8Array(0)

	for (const sender of senders) {
		for (const editor of editors) {
			try {
				const key = deriveMessageEditKey(secret, originalMsgId, sender, editor)
				const plaintext = aesDecryptGCM(payload, key, iv, noAad)
				const message = proto.Message.decode(plaintext)
				const editedMessage = editedMessageOf(message)
				if (!editedMessage) continue

				return { message, editedMessage, key, sender, editor }
			} catch {
				// wrong candidate: the tag rejected it, keep trying
			}
		}
	}

	return null
}
