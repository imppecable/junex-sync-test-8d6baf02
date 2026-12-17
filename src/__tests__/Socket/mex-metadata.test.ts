import { decodeNewsletterMetadata } from '../../Socket/mex'
import { NEWSLETTER_JOIN_ACK_BINARY, NEWSLETTER_METADATA_BINARY } from '../Fixtures/w-mex-binary'

const metadataPayload = Buffer.from(NEWSLETTER_METADATA_BINARY, 'hex')
const joinAckPayload = Buffer.from(NEWSLETTER_JOIN_ACK_BINARY, 'hex')

describe('decodeNewsletterMetadata', () => {
	it('decodes the real 586-byte metadata payload WhatsApp sent', () => {
		const metadata = decodeNewsletterMetadata(metadataPayload)

		expect(metadata).toMatchObject({
			id: '120363419521878542@newsletter',
			name: '✯➳𝐗𝐂𝐀𝐒𝐏𝐄𝐑 𝐒𝐏𝐀𝐂𝐄 ✦✵✰',
			description: 'EVERYTHING SERIOUS',
			state: 'ACTIVE',
			verification: 'UNVERIFIED',
			subscribers: 1631,
			invite: '0029Vb6XJQQHrDZi1RzKu90t'
		})
	})

	it('converts the microsecond creation timestamp to seconds', () => {
		const metadata = decodeNewsletterMetadata(metadataPayload)

		// 1792770608709221 µs -> 2026-10-23T15:50:08Z
		expect(metadata?.creation_time).toBe(1792770608)
		expect(new Date(metadata!.creation_time * 1000).toISOString()).toBe('2026-10-23T15:50:08.000Z')
	})

	it('keeps the picture path and rebuilds the full url', () => {
		const picture = decodeNewsletterMetadata(metadataPayload)?.picture

		expect(picture.directPath).toContain('/m1/v/t24/AQOfKNagrSf8uBKw2tdBdVqugOp7t9EZdu8R5atUtvnSFtG0S1Nh6Erww')
		expect(picture.directPath.endsWith('&_nc_cat=102')).toBe(true)
		expect(picture.url).toBe(`https://pps.whatsapp.net${picture.directPath}`)
		// the description must not leak into the url
		expect(picture.directPath).not.toContain('EVERYTHING')
	})

	it('returns only what a 45-byte join ack contains', () => {
		const metadata = decodeNewsletterMetadata(joinAckPayload)

		expect(metadata).toEqual({ id: '120363405182019728@newsletter', state: 'ACTIVE' })
	})

	it('returns null for binary payloads that carry no channel id', () => {
		expect(decodeNewsletterMetadata(Buffer.from([0x04, 0x00, 0x01, 0x02, 0x03]))).toBeNull()
		expect(decodeNewsletterMetadata(Buffer.alloc(0))).toBeNull()
	})

	it('never throws on arbitrary bytes', () => {
		const noise = Buffer.from(Array.from({ length: 1024 }, (_, i) => (i * 37) % 256))

		expect(() => decodeNewsletterMetadata(noise)).not.toThrow()
	})
})
