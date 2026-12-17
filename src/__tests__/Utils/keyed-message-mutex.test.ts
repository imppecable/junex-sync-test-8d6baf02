import { makeKeyedMutex } from '../../Utils/make-mutex'

describe('message mutex keyed ordering', () => {
	it('serializes the same chat without blocking a different chat', async () => {
		const mutex = makeKeyedMutex()
		const events: string[] = []
		let release!: () => void
		const gate = new Promise<void>(resolve => { release = resolve })
		const first = mutex.mutex('chat-a', async () => { events.push('a1-start'); await gate; events.push('a1-end') })
		const second = mutex.mutex('chat-a', () => { events.push('a2') })
		const other = mutex.mutex('chat-b', () => { events.push('b') })
		await other
		expect(events).toEqual(['a1-start', 'b'])
		release()
		await Promise.all([first, second])
		expect(events).toEqual(['a1-start', 'b', 'a1-end', 'a2'])
	})
})
