import { jest } from '@jest/globals'
import { EventEmitter } from 'events'
import P from 'pino'
import { proto } from '../../../WAProto/index.js'
import { chatModificationToAppPatch, encodeSyncdPatch, newLTHashState } from '../../Utils/chat-utils'

let fakeSocket: any
jest.unstable_mockModule('../../Socket/socket.js', () => ({ makeSocket: () => fakeSocket }))
const { makeChatsSocket } = await import('../../Socket/chats')

function makeFixture(version?: number, remotePatch?: Buffer) {
	const ev: any = new EventEmitter()
	ev.createBufferedFunction = (fn: any) => fn
	ev.buffer = () => {}
	ev.flush = () => {}
	const ws = new EventEmitter()
	const syncKeyId = Buffer.from('fake-key-id').toString('base64')
	let state = version === undefined ? undefined : { ...newLTHashState(), version }
	const queries: any[] = []
	const keys = {
		async get(type: string, ids: string[]) {
			if (type === 'app-state-sync-version') return state ? { [ids[0]!]: state } : {}
			if (type === 'app-state-sync-key') return ids.includes(syncKeyId) ? { [syncKeyId]: { keyData: Buffer.alloc(32, 7) } } : {}
			return {}
		},
		async set(data: any) { if (data['app-state-sync-version']?.regular_high) state = data['app-state-sync-version'].regular_high },
		async transaction(fn: () => Promise<any>) { return fn() }
	}
	fakeSocket = {
		ev, ws, authState: { creds: { myAppStateKeyId: syncKeyId, me: { id: '111@s.whatsapp.net' } }, keys },
		generateMessageTag: () => 'synthetic', sendNode: async () => {}, onUnexpectedError: () => {},
		signalRepository: { lidMapping: { getLIDForPN: async () => undefined } },
		registerSocketEndHandler: () => {},
		query: async (node: any) => {
			queries.push(node)
			return { tag: 'iq', attrs: {}, content: [{ tag: 'sync', attrs: {}, content: [{ tag: 'collection', attrs: { name: 'regular_high', version: String(state?.version || 0) }, content: remotePatch ? [{ tag: 'patch', attrs: {}, content: remotePatch }] : [] }] }] }
		}
	}
	const sock = makeChatsSocket({ logger: P({level:'silent'}), appStateMacVerification: {snapshot:false,patch:false}, options: {}, emitOwnEvents: false, appStatePatchDryRun: false } as any)
	return { sock, queries, getState: () => state }
}
const clearPatch = () => chatModificationToAppPatch({ clear: true, lastMessages: [{ key: { id:'synthetic', remoteJid:'123@lid' }, messageTimestamp: 1 } as any] }, '123@lid')

describe('appPatch real socket flow with mock transport', () => {
	it('resyncs first, then sends an encoded clear patch when a version exists', async () => {
		const {sock,queries,getState} = makeFixture(3)
		await sock.appPatch(clearPatch())
		expect(queries).toHaveLength(2)
		const sent = queries[1].content[0].content[0]
		expect(sent.attrs.name).toBe('regular_high')
		expect(sent.attrs.version).toBe('3')
		expect(getState()?.version).toBe(4)
	})
	it('resyncs then refuses a still-unsynced collection without sending a patch', async () => {
		const {sock,queries,getState} = makeFixture()
		await expect(sock.appPatch(clearPatch())).rejects.toThrow(/no verified synced local state/)
		expect(queries).toHaveLength(1)
		expect(getState()).toBeUndefined()
	})
	it('refuses a collection newly blocked during resync and blocks future writes', async () => {
		const missingKeyId = Buffer.from('missing-key').toString('base64')
		const encoded = await encodeSyncdPatch(clearPatch(), missingKeyId, { ...newLTHashState(), version: 3 }, async () => ({ keyData: Buffer.alloc(32, 9) }))
		const remotePatch = Buffer.from(proto.SyncdPatch.encode(encoded.patch).finish())
		const {sock, queries, getState} = makeFixture(3, remotePatch)
		await expect(sock.appPatch(clearPatch())).rejects.toThrow(/blocked on a missing sync key/)
		expect(queries.length).toBeGreaterThan(0)
		expect(getState()?.version).toBe(3)
		const count = queries.length
		await expect(sock.appPatch(clearPatch())).rejects.toThrow(/blocked on a missing sync key/)
		expect(queries).toHaveLength(count)
	})

})
