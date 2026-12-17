import { randomBytes } from 'crypto'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { WAMessage } from '../../Types'
import {
	_clearMessageSecrets,
	_resetMessageSecretStore,
	configureMessageSecretStore,
	flushMessageSecretStore,
	getMessageSecret,
	getMessageSecretStoreInfo,
	rememberMessageSecret
} from '../../Utils/message-secret-store'
import { _resetMessageEditStats, getMessageEditStats } from '../../Utils/message-edit-diagnostics'

const LID = '79887280914666@lid'
const PN = '2348012345678@s.whatsapp.net'
const ID = 'AC2D16FCBFA3A488B57039E9DF7872A6'

const messageWithSecret = (id: string, secret: Buffer, chat = LID): WAMessage =>
	({
		key: { id, remoteJid: chat, remoteJidAlt: chat === LID ? PN : LID, fromMe: false },
		message: { conversation: 'Hey', messageContextInfo: { messageSecret: secret } },
		messageTimestamp: 1796042804
	} as unknown as WAMessage)

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'june-secrets-')), 'msgsecrets.json')

describe('message secret store persistence', () => {
	beforeEach(() => {
		_resetMessageSecretStore()
		_resetMessageEditStats()
	})

	afterEach(() => _resetMessageSecretStore())

	it('survives a restart: reloads the secret and the chat it belongs to', () => {
		const file = tempFile()
		const secret = randomBytes(32)

		configureMessageSecretStore({ file })
		rememberMessageSecret(messageWithSecret(ID, secret))
		flushMessageSecretStore()

		// simulate a process restart: nothing in memory, same file
		_clearMessageSecrets()
		expect(getMessageSecret({ id: ID, remoteJid: '146227312210096@lid' })).toBeNull()

		configureMessageSecretStore({ file })

		const restored = getMessageSecret({ id: ID, remoteJid: '146227312210096@lid' })
		expect(restored).not.toBeNull()
		expect(Buffer.from(restored!.secret)).toEqual(secret)
		// the envelope names the chat from the editor's side; the real chat must come back
		expect(restored!.chatId).toBe(LID)
		expect(restored!.sender).toBe(LID)
	})

	it('writes the file with owner-only permissions', () => {
		const file = tempFile()
		configureMessageSecretStore({ file })
		rememberMessageSecret(messageWithSecret(ID, randomBytes(32)))
		flushMessageSecretStore()

		if (process.platform !== 'win32') {
			expect(statSync(file).mode & 0o777).toBe(0o600)
		}
	})

	it('drops entries past the 15 minute edit window when loading', () => {
		const file = tempFile()
		configureMessageSecretStore({ file })
		rememberMessageSecret(messageWithSecret(ID, randomBytes(32)))
		flushMessageSecretStore()

		// age every entry beyond the TTL
		const payload = JSON.parse(readFileSync(file, 'utf8'))
		payload.entries.forEach((entry: any) => (entry.cachedAt = Date.now() - 16 * 60 * 1000))
		writeFileSync(file, JSON.stringify(payload))

		_clearMessageSecrets()
		configureMessageSecretStore({ file })

		expect(getMessageSecret({ id: ID })).toBeNull()
		expect(getMessageSecretStoreInfo().entries).toBe(0)
	})

	it('drops an entry the moment the edit window closes, even without a prune', () => {
		const file = tempFile()
		configureMessageSecretStore({ file })
		rememberMessageSecret(messageWithSecret(ID, randomBytes(32)))

		// inside the window: usable
		expect(getMessageSecret({ id: ID })).not.toBeNull()

		// push the record 15 min + 1 s into the past without touching the store again
		const record = getMessageSecret({ id: ID })!
		record.cachedAt = Date.now() - 15 * 60 * 1000 - 1000

		expect(getMessageSecret({ id: ID })).toBeNull()
		// and it is really gone, not just hidden
		expect(getMessageSecretStoreInfo().entries).toBe(0)
	})

	it('reports the 15 minute window in its own info', () => {
		configureMessageSecretStore({ file: tempFile() })
		expect(getMessageSecretStoreInfo().ttlMs).toBe(15 * 60 * 1000)
	})

	it('ignores a corrupt file, counts AEDIT-06 and keeps working', () => {
		const file = tempFile()
		writeFileSync(file, '{ not json')

		configureMessageSecretStore({ file })
		expect(getMessageEditStats().failures['AEDIT-06']).toBe(1)

		// still usable afterwards
		rememberMessageSecret(messageWithSecret(ID, randomBytes(32)))
		expect(getMessageSecret({ id: ID })).not.toBeNull()
	})

	it('reports an unwritable file without throwing', () => {
		const file = tempFile()
		// a directory where the file should be: every write fails
		mkdirSync(file)

		configureMessageSecretStore({ file })
		expect(() => {
			rememberMessageSecret(messageWithSecret(ID, randomBytes(32)))
			flushMessageSecretStore()
		}).not.toThrow()

		expect(getMessageEditStats().failures['AEDIT-06']).toBeGreaterThanOrEqual(1)
		// the in-memory cache still answers
		expect(getMessageSecret({ id: ID })).not.toBeNull()
	})

	it('honours the entry cap, evicting the oldest message first', () => {
		const file = tempFile()
		configureMessageSecretStore({ file, maxEntries: 4 })

		for (let index = 0; index < 10; index++) {
			rememberMessageSecret(messageWithSecret(`ID${index}`, randomBytes(32)))
		}
		flushMessageSecretStore()

		const payload = JSON.parse(readFileSync(file, 'utf8'))
		expect(payload.entries.length).toBeLessThanOrEqual(4)
		expect(getMessageSecret({ id: 'ID9' })).not.toBeNull()
		expect(getMessageSecret({ id: 'ID0' })).toBeNull()
	})

	it('always persists: an unconfigured store still writes to the working directory', () => {
		const cwd = process.cwd()
		const dir = mkdtempSync(join(tmpdir(), 'june-secrets-cwd-'))
		process.chdir(dir)

		try {
			const secret = randomBytes(32)
			rememberMessageSecret(messageWithSecret(ID, secret))

			// no configuration call anywhere: the default file has to exist
			expect(getMessageSecretStoreInfo().persisted).toBe(true)
			expect(getMessageSecretStoreInfo().file).toBe(join(dir, 'msgsecrets.json'))

			flushMessageSecretStore()
			expect(statSync(join(dir, 'msgsecrets.json')).isFile()).toBe(true)
		} finally {
			process.chdir(cwd)
		}
	})

	it('cannot be turned off: passing no file still persists to the default', () => {
		const cwd = process.cwd()
		const dir = mkdtempSync(join(tmpdir(), 'june-secrets-off-'))
		process.chdir(dir)

		try {
			configureMessageSecretStore({ file: (null as unknown) as string })
			rememberMessageSecret(messageWithSecret(ID, randomBytes(32)))
			flushMessageSecretStore()

			expect(statSync(join(dir, 'msgsecrets.json')).isFile()).toBe(true)
		} finally {
			process.chdir(cwd)
		}
	})

	it('persists the secret of a message we sent ourselves', () => {
		const file = tempFile()
		const secret = randomBytes(32)

		configureMessageSecretStore({ file })
		rememberMessageSecret({
			key: { id: ID, remoteJid: LID, fromMe: true },
			message: { conversation: 'mine', messageContextInfo: { messageSecret: secret } }
		} as unknown as WAMessage)
		flushMessageSecretStore()

		_clearMessageSecrets()
		configureMessageSecretStore({ file })

		const restored = getMessageSecret({ id: ID })
		expect(restored?.fromMe).toBe(true)
		expect(Buffer.from(restored!.secret)).toEqual(secret)
	})
})
