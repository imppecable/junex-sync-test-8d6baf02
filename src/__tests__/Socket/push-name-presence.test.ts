import { pushNamePresence } from '../../Socket/push-name-presence'

describe('push name presence', () => {
	it('does not send presence for a partial update with no name', () => {
		expect(pushNamePresence('old', undefined, false)).toBeUndefined()
		expect(pushNamePresence('old', undefined, true)).toBeUndefined()
	})
	it('does not send presence for an empty or unchanged name', () => {
		expect(pushNamePresence('old', '', false)).toBeUndefined()
		expect(pushNamePresence('same', 'same', true)).toBeUndefined()
	})
	it('sends unavailable for a real name change when online-on-connect is disabled', () => {
		expect(pushNamePresence('old', 'new', false)).toEqual({
			tag: 'presence', attrs: { name: 'new', type: 'unavailable' }
		})
	})
	it('sends available for a real name change when online-on-connect is enabled', () => {
		expect(pushNamePresence('old', 'new', true)).toEqual({
			tag: 'presence', attrs: { name: 'new', type: 'available' }
		})
	})
	it('announces a first name with the configured presence', () => {
		expect(pushNamePresence(undefined, 'first', false)?.attrs.type).toBe('unavailable')
	})
})
