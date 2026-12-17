import P from 'pino'
import { makeLibSignalRepository } from '../../Signal/libsignal'
import type { SignalKeyStoreWithTransaction } from '../../Types'
import { initAuthCreds } from '../../Utils/auth-utils'
import { generateSignalPubKey } from '../../Utils/crypto'

function actor() {
	const creds = initAuthCreds()
	const db: Record<string, Record<string, any>> = {}
	const keys = {
		async get(type: string, ids: string[]) {
			return Object.fromEntries(ids.filter(id => db[type]?.[id] != null).map(id => [id, db[type]![id]]))
		},
		async set(data: Record<string, Record<string, any>>) {
			for (const [type, entries] of Object.entries(data)) {
				db[type] ??= {}
				for (const [id, value] of Object.entries(entries)) {
					if (value === null) delete db[type]![id]
					else db[type]![id] = value
				}
			}
		},
		async transaction<T>(fn: () => Promise<T>) { return fn() },
		isInTransaction: () => false
	} as SignalKeyStoreWithTransaction
	return { creds, db, repo: makeLibSignalRepository({ creds, keys }, P({ level: 'silent' })) }
}

async function sendFromAliceToBob(scope?: string, mapped = false) {
	const alice = actor()
	const bob = actor()
	const aliceJid = '11111111111@s.whatsapp.net'
	const bobJid = '22222222222@s.whatsapp.net'
	if (mapped) await bob.repo.lidMapping.storeLIDPNMappings([{ pn: aliceJid, lid: '33333333333@lid' }])
	try {
		await alice.repo.injectE2ESession({
			jid: bobJid,
			session: {
				registrationId: bob.creds.registrationId,
				identityKey: generateSignalPubKey(bob.creds.signedIdentityKey.public),
				signedPreKey: {
					keyId: bob.creds.signedPreKey.keyId,
					publicKey: generateSignalPubKey(bob.creds.signedPreKey.keyPair.public),
					signature: bob.creds.signedPreKey.signature
				}
			}
		})
		const encrypted = await alice.repo.encryptMessage({ jid: bobJid, data: Buffer.from('real signal message') })
		const decrypted = await bob.repo.decryptMessage({ jid: aliceJid, ...encrypted, sessionScope: scope })
		expect(Buffer.from(decrypted).toString()).toBe('real signal message')
		const stored = Object.keys(bob.db.session || {})
		expect(stored).toHaveLength(1)
		expect(stored[0]!.endsWith('_status')).toBe(scope === 'status')
		if (mapped) expect(stored[0]).toContain('33333333333')
		expect((await bob.repo.validateSession(aliceJid, scope)).exists).toBe(true)
		if (scope === 'status') expect((await bob.repo.validateSession(aliceJid)).exists).toBe(false)
		await bob.repo.deleteSession([aliceJid], scope)
		expect((await bob.repo.validateSession(aliceJid, scope)).exists).toBe(false)
	} finally {
		alice.repo.close?.()
		bob.repo.close?.()
	}
}

describe('real libsignal sessions', () => {
	it('round trips an ordinary encrypted message', async () => sendFromAliceToBob())
	it('round trips a status-scoped message in a separate session', async () => sendFromAliceToBob('status'))
	it('preserves status scope through PN to LID mapping and deletion', async () => sendFromAliceToBob('status', true))
})
