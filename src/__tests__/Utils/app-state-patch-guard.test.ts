import { proto } from '../../../WAProto/index.js'
import {
	assertAppStatePatchReady,
	chatModificationToAppPatch,
	describeAppStatePatch,
	newLTHashState
} from '../../Utils/chat-utils'

describe('app state patch guard', () => {
	it('refuses a collection without a verified synced version', () => {
		expect(() => assertAppStatePatchReady('regular_low', 0)).toThrow(/no verified synced local state/)
		expect(() => assertAppStatePatchReady('regular_low', undefined)).toThrow(/no verified synced local state/)
		// the error identifies the missing verified state
		try {
			assertAppStatePatchReady('regular_high', 0)
		} catch (error: any) {
			expect(error.message).toContain('version 0')
			expect(error.output?.statusCode).toBe(400)
		}
	})

	it('refuses a collection parked on a missing sync key, before anything is encoded', () => {
		expect(() => assertAppStatePatchReady('regular_low', 7, { blocked: true })).toThrow(/blocked on a missing sync key/)
	})

	it('lets a synced collection through', () => {
		expect(() => assertAppStatePatchReady('regular_low', 1)).not.toThrow()
		expect(() => assertAppStatePatchReady('critical_unblock_low', 42, { blocked: false })).not.toThrow()
	})
})

describe('dry run description', () => {
	it('shows exactly what a pin patch would carry, without sending', () => {
		const patchCreate = chatModificationToAppPatch({ pin: true }, '2349131838683@s.whatsapp.net')
		const state = { ...newLTHashState(), version: 12 }
		const encoded = proto.SyncdPatch.create({})

		const described = describeAppStatePatch(patchCreate, state, encoded)

		expect(described.collection).toBe('regular_low')
		expect(described.index).toEqual(['pin_v1', '2349131838683@s.whatsapp.net'])
		expect(described.syncAction).toBe('pinAction')
		expect(described.apiVersion).toBe(5)
		// syncVersion is what lands on the wire: state.version - 1
		expect(described.syncVersion).toBe(11)
		expect(described.nextVersion).toBe(12)
	})

	it('describes a raw unencoded version 0 state as -1 (not the encoded wire version)', () => {
		const patchCreate = chatModificationToAppPatch({ pin: true }, '1@lid')
		const described = describeAppStatePatch(patchCreate, newLTHashState(), null)

		expect(described.syncVersion).toBe(-1)
		expect(described.patchBytes).toBe(0)
	})

	it('describes a clear patch with its starred-messages index', () => {
		const patchCreate = chatModificationToAppPatch(
			{ clear: true, lastMessages: [{ key: { id: 'X', remoteJid: '1@lid' }, messageTimestamp: 1 } as any] },
			'1@lid'
		)
		const described = describeAppStatePatch(patchCreate, { ...newLTHashState(), version: 3 }, null)

		expect(described.collection).toBe('regular_high')
		expect(described.index).toEqual(['clearChat', '1@lid', '1', '0'])
		expect(described.syncAction).toBe('clearChatAction')
	})
})
