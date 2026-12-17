import { proto } from '../../../WAProto/index.js'
import { generateWAMessageContent, getContentType, normalizeMessageContent } from '../../Utils/messages'

const makeWav = (durationSeconds: number) => {
	const sampleRate = 8000
	const dataLength = sampleRate * durationSeconds * 2
	const wav = Buffer.alloc(44 + dataLength)
	wav.write('RIFF', 0)
	wav.writeUInt32LE(36 + dataLength, 4)
	wav.write('WAVEfmt ', 8)
	wav.writeUInt32LE(16, 16)
	wav.writeUInt16LE(1, 20)
	wav.writeUInt16LE(1, 22)
	wav.writeUInt32LE(sampleRate, 24)
	wav.writeUInt32LE(sampleRate * 2, 28)
	wav.writeUInt16LE(2, 32)
	wav.writeUInt16LE(16, 34)
	wav.write('data', 36)
	wav.writeUInt32LE(dataLength, 40)
	return wav
}

describe('sound sticker messages', () => {
	it('round-trips a wrapped sound sticker and normalizes it to a sticker with embedded audio', () => {
		const outgoing = proto.Message.fromObject({
			audioStickerMessage: {
				message: {
					stickerMessage: {
						url: 'https://mmg.test/sticker',
						mimetype: 'image/webp',
						isAnimated: true,
						emojis: '🎵',
						fileSha256: new Uint8Array(32).fill(1),
						audioMessage: {
							url: 'https://mmg.test/audio',
							mimetype: 'audio/ogg; codecs=opus',
							seconds: 4,
							fileSha256: new Uint8Array(32).fill(2),
							mediaKey: new Uint8Array(32).fill(3)
						}
					}
				}
			}
		})
		const decoded = proto.Message.decode(proto.Message.encode(outgoing).finish())
		const normalized = normalizeMessageContent(decoded)

		expect(decoded.audioStickerMessage?.message?.stickerMessage?.audioMessage?.seconds).toBe(4)
		expect(normalized?.stickerMessage?.isAnimated).toBe(true)
		expect(normalized?.stickerMessage?.emojis).toBe('🎵')
		expect(normalized?.stickerMessage?.audioMessage?.mimetype).toBe('audio/ogg; codecs=opus')
		expect(getContentType(normalized)).toBe('stickerMessage')
	})

	it('prepares both media parts and builds the outbound sound-sticker wrapper', async () => {
		const uploads: string[] = []
		const content = await generateWAMessageContent(
			{
				audioSticker: {
					sticker: Buffer.from('test animated webp bytes'),
					audio: Buffer.from('test ogg opus bytes'),
					seconds: 4,
					emojis: '🎵'
				}
			},
			{
				upload: async (_path, { mediaType }) => {
					uploads.push(mediaType)
					return { mediaUrl: `https://mmg.test/${mediaType}`, directPath: `/${mediaType}` }
				}
			}
		)

		const sticker = content.audioStickerMessage?.message?.stickerMessage
		expect(uploads.sort()).toEqual(['audio', 'sticker'])
		expect(sticker?.isAnimated).toBe(true)
		expect(sticker?.emojis).toBe('🎵')
		expect(sticker?.audioMessage?.seconds).toBe(4)
		expect(sticker?.audioMessage?.mimetype).toContain('audio/ogg')
	})

	it('rejects audio longer than ten seconds', async () => {
		await expect(
			generateWAMessageContent(
				{
					audioSticker: {
						sticker: Buffer.from('test animated webp bytes'),
						audio: Buffer.from('test ogg opus bytes'),
						seconds: 10.1
					}
				},
				{
					upload: async (_path, { mediaType }) => ({
						mediaUrl: `https://mmg.test/${mediaType}`,
						directPath: `/${mediaType}`
					})
				}
			)
		).rejects.toThrow('Sound sticker audio must be 10 seconds or shorter')
	})

	it('rejects an over-limit duration measured from the supplied file', async () => {
		await expect(
			generateWAMessageContent(
				{
					audioSticker: {
						sticker: Buffer.from('test animated webp bytes'),
						audio: makeWav(11)
					}
				},
				{
					upload: async (_path, { mediaType }) => ({
						mediaUrl: `https://mmg.test/${mediaType}`,
						directPath: `/${mediaType}`
					})
				}
			)
		).rejects.toThrow('Sound sticker audio must be 10 seconds or shorter')
	})
})
