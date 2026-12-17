import { jest } from '@jest/globals'
import { Browsers } from '../../Utils/browser-utils'
import { fetchLatestBaileysVersion } from '../../Utils/generics'

describe('connection version and Android browser defaults', () => {
	afterEach(() => {
		jest.restoreAllMocks()
	})

	it('uses the current WhatsApp Web revision when it can be discovered', async () => {
		jest.spyOn(global, 'fetch').mockResolvedValue({
			ok: true,
			text: async () => 'var config = {"client_revision": 1234567890};'
		} as Response)

		const result = await fetchLatestBaileysVersion()

		expect(result.version).toEqual([2, 3000, 1234567890])
		expect(result.isLatest).toBe(true)
	})

	it('reports fallback revision as not latest if revision discovery fails', async () => {
		jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network unavailable'))

		const result = await fetchLatestBaileysVersion()

		expect(result.version).toEqual([2, 3000, expect.any(Number)])
		expect(result.isLatest).toBe(false)
		expect(result.error).toBeInstanceOf(Error)
	})

	it('provides the Android 15 phone browser tuple used by default', () => {
		expect(Browsers.androidPhone('Chrome')).toEqual(['Chrome', 'Android', '15'])
	})
})
