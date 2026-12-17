import { createCipheriv, randomBytes } from 'crypto'
import { proto } from '../../../WAProto/index.js'
import {
	decryptMessageEdit,
	deriveMessageEditKey,
	editedMessageOf,
	envelopeShapeProblem,
	extractSecretEncryptedMessage,
	isMessageEditEnvelope,
	messageEditInfo
} from '../../Utils/message-edit-secret'
import {
	_resetMessageEditStats,
	getMessageEditStats,
	recordMessageEditFailure
} from '../../Utils/message-edit-diagnostics'
import {
	_clearMessageSecrets,
	_resetMessageSecretStore,
	configureMessageSecretStore,
	getMessageSecret,
	rememberMessageSecret
} from '../../Utils/message-secret-store'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { WAMessage } from '../../Types'

const LID = '79887280914666@lid'
const PN = '2348158109977@s.whatsapp.net'
const TARGET_ID = 'AC2D16FCBFA3A488B57039E9DF7872A6'
const CHAT = LID

const text = (value: string): proto.IMessage => ({ extendedTextMessage: { text: value } })

/** What WA Web does: HKDF key, AES-256-GCM with no AAD, tag appended. */
const encryptEdit = (params: {
	secret: Uint8Array
	originalMsgId: string
	originalSender: string
	editor: string
	plaintext: Uint8Array
	iv: Uint8Array
}) => {
	const key = deriveMessageEditKey(params.secret, params.originalMsgId, params.originalSender, params.editor)
	const cipher = createCipheriv('aes-256-gcm', key, params.iv)
	return Buffer.concat([cipher.update(params.plaintext), cipher.final(), cipher.getAuthTag()])
}

const editedPlaintext = (value: string) =>
	proto.Message.encode({
		protocolMessage: {
			key: { remoteJid: CHAT, fromMe: false, id: TARGET_ID },
			type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
			timestampMs: 1796042804000,
			editedMessage: text(value)
		}
	}).finish()

const buildEnvelope = (secret: Uint8Array, value: string, iv = randomBytes(12)) => ({
	envelope: {
		targetMessageKey: { remoteJid: CHAT, fromMe: false, id: TARGET_ID },
		encPayload: encryptEdit({
			secret,
			originalMsgId: TARGET_ID,
			originalSender: LID,
			editor: LID,
			plaintext: editedPlaintext(value),
			iv
		}),
		encIv: iv,
		secretEncType: proto.Message.SecretEncryptedMessage.SecretEncType.MESSAGE_EDIT
	} as proto.Message.ISecretEncryptedMessage,
	iv
})

describe('message edit envelopes', () => {
	beforeEach(() => _clearMessageSecrets())

	it('decrypts an edit made by the same account, addressed by LID', () => {
		const secret = randomBytes(32)
		const { envelope } = buildEnvelope(secret, 'Hey there')

		const decrypted = decryptMessageEdit(envelope, {
			messageSecret: secret,
			senderCandidates: [LID, PN],
			editorCandidates: [LID, PN]
		})

		expect(decrypted).not.toBeNull()
		expect(decrypted!.sender).toBe(LID)
		expect(decrypted!.editor).toBe(LID)
		expect(editedMessageOf(decrypted!.message)?.extendedTextMessage?.text).toBe('Hey there')
		// the plaintext really is a MESSAGE_EDIT protocol message
		expect(decrypted!.message.protocolMessage?.type).toBe(proto.Message.ProtocolMessage.Type.MESSAGE_EDIT)
		expect(decrypted!.message.protocolMessage?.key?.id).toBe(TARGET_ID)
	})

	it('rejects a wrong secret and a wrong JID spelling', () => {
		const secret = randomBytes(32)
		const { envelope } = buildEnvelope(secret, 'nope')

		expect(
			decryptMessageEdit(envelope, {
				messageSecret: randomBytes(32),
				senderCandidates: [LID],
				editorCandidates: [LID]
			})
		).toBeNull()

		expect(
			decryptMessageEdit(envelope, {
				messageSecret: secret,
				senderCandidates: [PN],
				editorCandidates: [PN]
			})
		).toBeNull()
	})

	it('rejects a malformed envelope without throwing', () => {
		const secret = randomBytes(32)
		const { envelope } = buildEnvelope(secret, 'x')

		expect(
			decryptMessageEdit({ ...envelope, encIv: randomBytes(8) }, {
				messageSecret: secret,
				senderCandidates: [LID],
				editorCandidates: [LID]
			})
		).toBeNull()

		expect(
			decryptMessageEdit({ targetMessageKey: { id: TARGET_ID } }, {
				messageSecret: secret,
				senderCandidates: [LID],
				editorCandidates: [LID]
			})
		).toBeNull()

		expect(
			decryptMessageEdit(envelope, {
				messageSecret: randomBytes(16),
				senderCandidates: [LID],
				editorCandidates: [LID]
			})
		).toBeNull()
	})

	it('finds the envelope inside wrappers and accepts the enum as a name', () => {
		const secret = randomBytes(32)
		const { envelope } = buildEnvelope(secret, 'wrapped')

		expect(isMessageEditEnvelope(envelope)).toBe(true)
		expect(isMessageEditEnvelope({ ...envelope, secretEncType: 'MESSAGE_EDIT' as any })).toBe(true)
		expect(isMessageEditEnvelope({ ...envelope, secretEncType: 'EVENT_EDIT' as any })).toBe(false)

		const wrapped = { ephemeralMessage: { message: { secretEncryptedMessage: envelope } } }
		expect(extractSecretEncryptedMessage(wrapped)?.encIv).toEqual(envelope.encIv)
		expect(extractSecretEncryptedMessage({ conversation: 'plain' })).toBeNull()
	})

	it('builds the same use-case info WhatsApp uses', () => {
		expect(messageEditInfo(TARGET_ID, LID, LID).toString('utf8')).toBe(
			`${TARGET_ID}${LID}${LID}Message Edit`
		)
	})
})

describe('message secret store', () => {
	beforeEach(() => {
		_resetMessageSecretStore()
		// the cache always persists now, so point it at a throwaway file
		configureMessageSecretStore({
			file: join(mkdtempSync(join(tmpdir(), 'june-secrets-')), 'msgsecrets.json'),
			maxEntries: 50,
			flushIntervalMs: 60_000
		})
		_clearMessageSecrets()
	})

	const message = (key: Partial<WAMessage['key']>, secret?: Uint8Array): WAMessage =>
		({
			key: { id: TARGET_ID, remoteJid: CHAT, fromMe: false, ...key },
			message: { conversation: 'Hey', messageContextInfo: secret ? { messageSecret: secret } : {} },
			messageTimestamp: 1796042804
		}) as WAMessage

	it('remembers an inbound secret and finds it by id alone', () => {
		const secret = randomBytes(32)
		rememberMessageSecret(message({}, secret))

		const byChat = getMessageSecret({ id: TARGET_ID, remoteJid: CHAT })
		expect(byChat?.secret).toEqual(secret)
		expect(byChat?.chatId).toBe(CHAT)

		// the envelope addresses the chat from the editor's side
		const byOtherChat = getMessageSecret({ id: TARGET_ID, remoteJid: '146227312210096@lid' })
		expect(byOtherChat?.secret).toEqual(secret)
		expect(byOtherChat?.chatId).toBe(CHAT)
	})

	it('keeps the secret from the outer wrapper of a linked-device message', () => {
		const secret = randomBytes(32)
		rememberMessageSecret(
			({
				key: { id: 'OUTER1', remoteJid: CHAT, fromMe: true },
				message: {
					messageContextInfo: { messageSecret: secret },
					deviceSentMessage: { destinationJid: CHAT, message: { conversation: 'sent from phone' } }
				}
			} as unknown) as WAMessage
		)

		expect(getMessageSecret({ id: 'OUTER1' })?.secret).toEqual(secret)
	})

	it('ignores messages without a secret and unknown ids', () => {
		expect(rememberMessageSecret(message({}))).toBeNull()
		expect(getMessageSecret({ id: 'never-seen' })).toBeNull()
		expect(getMessageSecret(undefined)).toBeNull()
	})
})

describe('processMessage integration shape', () => {
	beforeEach(() => {
		_resetMessageSecretStore()
		configureMessageSecretStore({
			file: join(mkdtempSync(join(tmpdir(), 'june-secrets-')), 'msgsecrets.json'),
			flushIntervalMs: 60_000
		})
		_clearMessageSecrets()
	})

	it('emits a messages.update the existing edit handler understands', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const secret = randomBytes(32)

		// the original arrives: remember its secret and the chat it lives in
		rememberMessageSecret(
			({
				key: { id: TARGET_ID, remoteJid: LID, fromMe: false },
				message: { conversation: 'Hey', messageContextInfo: { messageSecret: secret } },
				messageTimestamp: 1796042804
			} as unknown) as WAMessage
		)

		const { envelope } = buildEnvelope(secret, 'He')

		const emitted: any[] = []
		const ev = { emit: (event: string, payload: any) => emitted.push({ event, payload }) } as any

		handleSecretEncryptedEdit({
			message: ({
				key: { remoteJid: '146227312210096@lid', remoteJidAlt: PN, fromMe: true, id: 'ENVELOPE1' },
				message: { secretEncryptedMessage: envelope },
				messageTimestamp: 1796042810
			} as unknown) as WAMessage,
			envelope,
			ev,
			meId: '2348000000000@s.whatsapp.net',
			meLid: '146227312210096@lid'
		})

		expect(emitted).toHaveLength(1)
		expect(emitted[0].event).toBe('messages.update')

		const [{ key, update }] = emitted[0].payload
		// routed to the chat the original lives in, not the envelope's recipient
		expect(key.remoteJid).toBe(LID)
		expect(key.id).toBe(TARGET_ID)
		// exactly the shape handleAntiEdit() reads
		expect(update.message.editedMessage.message.extendedTextMessage.text).toBe('He')
		expect(update.messageTimestamp).toBe(1796042804)
	})

	it('stays silent when the original secret was never cached', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const { envelope } = buildEnvelope(randomBytes(32), 'ghost')

		const emitted: any[] = []
		const ev = { emit: (event: string, payload: any) => emitted.push({ event, payload }) } as any

		handleSecretEncryptedEdit({
			message: ({ key: { remoteJid: LID, fromMe: false, id: 'ENVELOPE2' }, message: {} } as unknown) as WAMessage,
			envelope,
			ev
		})

		expect(emitted).toHaveLength(0)
	})
})

describe('failure codes (AEDIT-xx)', () => {
	const fakeLogger = () => {
		const calls: any[][] = []
		const warn = (payload: any, message?: string) => {
			calls.push([payload, message])
		}
		const noop = () => {}
		return { calls, logger: { warn, debug: noop, info: noop, error: noop, trace: noop } as any }
	}

	const emitCollector = () => {
		const emitted: any[] = []
		return { ev: { emit: (event: string, payload: any) => emitted.push({ event, payload }) } as any, emitted }
	}

	beforeEach(() => {
		_resetMessageSecretStore()
		configureMessageSecretStore({
			file: join(mkdtempSync(join(tmpdir(), 'june-secrets-')), 'msgsecrets.json'),
			flushIntervalMs: 60_000
		})
		_clearMessageSecrets()
		_resetMessageEditStats()
	})

	it('flags a structurally broken envelope before touching any key', () => {
		expect(envelopeShapeProblem({ encPayload: Buffer.alloc(40), encIv: Buffer.alloc(11) })).toMatch(/encIv is 11/)
		expect(envelopeShapeProblem({ encPayload: Buffer.alloc(0), encIv: Buffer.alloc(12) })).toMatch(/missing encPayload/)
		expect(envelopeShapeProblem({ encPayload: Buffer.alloc(16), encIv: Buffer.alloc(12) })).toMatch(/encPayload is 16/)
		expect(envelopeShapeProblem({ encPayload: Buffer.alloc(40), encIv: Buffer.alloc(12) })).toBeNull()
	})

	it('AEDIT-01: envelope with no target id', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const { logger } = fakeLogger()
		const { ev, emitted } = emitCollector()

		handleSecretEncryptedEdit({
			message: ({ key: { remoteJid: LID, id: 'ENV' }, message: {} } as unknown) as WAMessage,
			envelope: { targetMessageKey: {}, encPayload: Buffer.alloc(40), encIv: randomBytes(12) } as any,
			ev,
			logger
		})

		expect(emitted).toHaveLength(0)
		expect(getMessageEditStats().failures['AEDIT-01']).toBe(1)
	})

	it('AEDIT-02: nothing cached for the target, logged once however often it happens', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const { logger, calls } = fakeLogger()
		const { ev, emitted } = emitCollector()
		const { envelope } = buildEnvelope(randomBytes(32), 'never-seen')

		for (let attempt = 0; attempt < 3; attempt++) {
			handleSecretEncryptedEdit({
				message: ({ key: { remoteJid: LID, id: `ENV${attempt}` }, message: {} } as unknown) as WAMessage,
				envelope,
				ev,
				logger
			})
		}

		expect(emitted).toHaveLength(0)
		expect(getMessageEditStats().failures['AEDIT-02']).toBe(3)
		// one warn line, three silent repeats
		expect(calls.length).toBe(1)
		expect(calls[0][0].code).toBe('AEDIT-02')
	})

	it('AEDIT-03: cached secret but nothing authenticates', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const { logger } = fakeLogger()
		const { ev, emitted } = emitCollector()

		rememberMessageSecret(
			({
				key: { id: TARGET_ID, remoteJid: LID, fromMe: false },
				message: { conversation: 'Hey', messageContextInfo: { messageSecret: randomBytes(32) } }
			} as unknown) as WAMessage
		)

		// encrypted under a different secret than the one that is cached
		const { envelope } = buildEnvelope(randomBytes(32), 'wrong-key')

		handleSecretEncryptedEdit({
			message: ({ key: { remoteJid: LID, fromMe: false, id: 'ENV' }, message: {} } as unknown) as WAMessage,
			envelope,
			ev,
			logger
		})

		expect(emitted).toHaveLength(0)
		expect(getMessageEditStats().failures['AEDIT-03']).toBe(1)
	})

	it('AEDIT-04: malformed envelope even though the secret is known', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const { logger } = fakeLogger()
		const { ev } = emitCollector()

		const secret = randomBytes(32)
		rememberMessageSecret(
			({
				key: { id: TARGET_ID, remoteJid: LID, fromMe: false },
				message: { conversation: 'Hey', messageContextInfo: { messageSecret: secret } }
			} as unknown) as WAMessage
		)

		const { envelope } = buildEnvelope(secret, 'short-iv')

		handleSecretEncryptedEdit({
			message: ({ key: { remoteJid: LID, id: 'ENV' }, message: {} } as unknown) as WAMessage,
			envelope: { ...(envelope as any), encIv: randomBytes(8) },
			ev,
			logger
		})

		expect(getMessageEditStats().failures['AEDIT-04']).toBe(1)
	})

	it('AEDIT-05: a secret-encrypted envelope of an unknown type is reported once by value', () => {
		const { logger, calls } = fakeLogger()

		recordMessageEditFailure('AEDIT-05', { detail: 'REVOKE', logger })
		recordMessageEditFailure('AEDIT-05', { detail: 'REVOKE', logger })
		recordMessageEditFailure('AEDIT-05', { detail: 'PIN', logger })

		expect(calls.length).toBe(2)
		expect(getMessageEditStats().failures['AEDIT-05']).toBe(3)
	})

	it('counts successful decryptions separately from failures', async () => {
		const { handleSecretEncryptedEdit } = await import('../../Utils/process-message')
		const { logger } = fakeLogger()
		const { ev, emitted } = emitCollector()

		const secret = randomBytes(32)
		rememberMessageSecret(
			({
				key: { id: TARGET_ID, remoteJid: LID, fromMe: false },
				message: { conversation: 'Hey', messageContextInfo: { messageSecret: secret } }
			} as unknown) as WAMessage
		)

		handleSecretEncryptedEdit({
			message: ({ key: { remoteJid: LID, fromMe: false, id: 'ENV' }, message: {} } as unknown) as WAMessage,
			envelope: buildEnvelope(secret, 'Fine').envelope,
			ev,
			logger
		})

		expect(emitted).toHaveLength(1)
		const stats = getMessageEditStats()
		expect(stats.decrypted).toBe(1)
		expect(stats.failures['AEDIT-03']).toBeUndefined()
		// every code carries a human-readable meaning for a status screen
		expect(stats.codes['AEDIT-02']).toBe('original message secret is not cached')
	})
})
