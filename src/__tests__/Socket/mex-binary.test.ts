import nodeFs from 'node:fs'
import nodePath from 'node:path'
import nodeOs from 'node:os'

import { executeWMexQuery } from '../../Socket/mex'

// A w:mex query is stubbed so the whole round trip is exercised without a socket.
const binaryResult = (payload: Buffer | string) => async () =>
	({
		tag: 'iq',
		attrs: {},
		content: [
			{
				tag: 'result',
				attrs: {},
				content: Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8')
			}
		]
	}) as any

const jsonResult = (body: unknown) =>
	binaryResult(Buffer.from(JSON.stringify({ data: { xwa2_newsletter: body } }), 'utf8'))

// the shape WhatsApp actually sends: 0x04, a binary byte, 0x01, then the text
const newsletterBinary = (jid: string, tail = ' ACTIVE  1772261791 J.X.O') =>
	Buffer.concat([Buffer.from([0x04, 0xff, 0x01]), Buffer.from(`${jid}1791386920650818${tail}`, 'utf8')])

const run = (dataPath: string, payload: Buffer | string, options = {}) =>
	executeWMexQuery<any>({ input: { key: 'x', type: 'INVITE' } }, '6563316087068696', dataPath, binaryResult(payload) as any, () => 'tag', options)

describe('w:mex binary payloads', () => {
	let dir: string

	beforeEach(() => {
		dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'mex-binary-'))
		process.env.JUNE_ROOT = dir
	})

	afterEach(() => {
		delete process.env.JUNE_ROOT
		nodeFs.rmSync(dir, { recursive: true, force: true })
	})

	it('returns the channel id from a binary metadata payload instead of throwing', async () => {
		const result = await run('xwa2_newsletter', newsletterBinary('120363405182019728@newsletter'))
		expect(result).toMatchObject({ id: '120363405182019728@newsletter' })
	})

	it('accepts a binary ack on join/leave instead of failing', async () => {
		const ack = Buffer.concat([Buffer.from('\x04:'), Buffer.from('120363405182019728@newsletter')])
		await expect(run('xwa2_newsletter_join_v2', ack)).resolves.toBeUndefined() // ack, not metadata
	})

	it('writes the raw bytes to w-mex-report.txt so the payload can be inspected later', async () => {
		await run('xwa2_newsletter', newsletterBinary('120363405182019728@newsletter'))
		const file = nodePath.join(dir, 'w-mex-report.txt')
		expect(nodeFs.existsSync(file)).toBe(true)
		const report = nodeFs.readFileSync(file, 'utf8')
		expect(report).toContain('non-JSON payload xwa2_newsletter')
		expect(report).toContain('120363405182019728@newsletter')
		expect(report).toMatch(/hex {2}: 04/)
	})

	it('still throws for a binary payload on an endpoint we cannot interpret', async () => {
		await expect(run('xwa2_something_else', Buffer.from([0x04, 0xff, 0x01]))).rejects.toThrow(/non-JSON payload/)
	})

	it('keeps the normal JSON path untouched', async () => {
		const result = await executeWMexQuery<any>(
			{},
			'6563316087068696',
			'xwa2_newsletter',
			jsonResult({ id: '120363419521878542@newsletter', state: { type: 'ACTIVE' } }) as any,
			() => 'tag'
		)
		expect(result.id).toBe('120363419521878542@newsletter')
	})

	it('does not fail the caller when the diagnostics file cannot be written', async () => {
		process.env.JUNE_ROOT = '/proc/definitely-not-writable'
		const result = await run('xwa2_newsletter', newsletterBinary('120363402430393036@newsletter'))
		expect(result).toMatchObject({ id: '120363402430393036@newsletter' })
	})
})
