import { executeWMexQuery } from '../../Socket/mex.js'
import type { BinaryNode } from '../../WABinary/index.js'

const runWithContent = (content: Buffer, options?: { allowBinaryResponse?: boolean }) =>
	executeWMexQuery<{ id: string }>(
		{},
		'test-query',
		'xwa2_newsletter_join_v2',
		async () => ({
			 tag: 'iq',
			 attrs: {},
			 content: [{ tag: 'result', attrs: {}, content }]
		} as BinaryNode),
			() => 'test-tag',
			options
	)

describe('executeWMexQuery', () => {
	it('parses a normal JSON response using the official GraphQL shape', async () => {
		await expect(
			runWithContent(Buffer.from('{"data":{"xwa2_newsletter_join_v2":{"id":"120363405182019728@newsletter"}}}'))
		).resolves.toEqual({ id: '120363405182019728@newsletter' })
	})

	it('parses JSON surrounded by binary framing bytes', async () => {
		const framed = Buffer.concat([
			Buffer.from([0x08, 0x01, 0x12, 0x16]),
			Buffer.from('{"data":{"xwa2_newsletter_join_v2":{"id":"120363405182019728@newsletter"}}}'),
			Buffer.from([0x00, 0x01])
		])
		await expect(runWithContent(framed)).resolves.toEqual({ id: '120363405182019728@newsletter' })
	})

	it('preserves GraphQL error handling', async () => {
		await expect(
			runWithContent(Buffer.from('{"errors":[{"message":"not authorized","extensions":{"error_code":403}}]}'))
		).rejects.toThrow('GraphQL server error: not authorized')
	})

	it('accepts a binary acknowledgement on join/leave without failing the caller', async () => {
		// the join itself succeeded; only the body shape differs. Reported to
		// w-mex-report.txt instead of surfacing as a JSON.parse error.
		await expect(runWithContent(Buffer.from([0x08, 0x01, 0x12, 0x16, 0x31, 0x32, 0x30, 0x33]))).resolves.toBeUndefined()
	})

	it('accepts a successful binary acknowledgement when explicitly enabled', async () => {
		await expect(
			runWithContent(Buffer.from([0x08, 0x01, 0x12, 0x16, 0x31, 0x32, 0x30, 0x33]), {
				allowBinaryResponse: true
			})
		).resolves.toBeUndefined()
	})
})
