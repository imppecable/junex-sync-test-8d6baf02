import { buildRetryResendAddressing, isOwnDeviceJid } from '../../Socket/messages-send'

const ME_PN = '2348012345678@s.whatsapp.net'
const ME_LID = '99887766554433@lid'
const MY_OTHER_DEVICE_PN = '2348012345678:3@s.whatsapp.net'
const MY_OTHER_DEVICE_LID = '99887766554433:3@lid'
const FRIEND_PN = '2348099999999@s.whatsapp.net'
const GROUP = '120363000000000000@g.us'

describe('isOwnDeviceJid', () => {
	it('matches our own PN device', () => {
		expect(isOwnDeviceJid(MY_OTHER_DEVICE_PN, ME_PN, ME_LID)).toBe(true)
	})

	it('matches our own device when it is addressed by LID', () => {
		expect(isOwnDeviceJid(MY_OTHER_DEVICE_LID, ME_PN, ME_LID)).toBe(true)
	})

	it('does not match a LID device when we have no LID', () => {
		expect(isOwnDeviceJid(MY_OTHER_DEVICE_LID, ME_PN, undefined)).toBe(false)
	})

	it('does not match someone else', () => {
		expect(isOwnDeviceJid(FRIEND_PN, ME_PN, ME_LID)).toBe(false)
	})
})

describe('buildRetryResendAddressing', () => {
	it('addresses a group resend to the group with the participant', () => {
		expect(buildRetryResendAddressing(GROUP, FRIEND_PN, ME_PN, ME_LID)).toEqual({
			to: GROUP,
			participant: FRIEND_PN
		})
	})

	it('names the chat as recipient when the device is one of ours (by LID too)', () => {
		for (const own of [MY_OTHER_DEVICE_PN, MY_OTHER_DEVICE_LID]) {
			expect(buildRetryResendAddressing(FRIEND_PN, own, ME_PN, ME_LID)).toEqual({
				to: own,
				recipient: FRIEND_PN
			})
		}
	})

	it('sends straight to the peer device otherwise', () => {
		expect(buildRetryResendAddressing(FRIEND_PN, '2348099999999:2@s.whatsapp.net', ME_PN, ME_LID)).toEqual({
			to: '2348099999999:2@s.whatsapp.net'
		})
	})
})
