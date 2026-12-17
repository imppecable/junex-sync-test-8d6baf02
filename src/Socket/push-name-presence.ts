import type { BinaryNode } from '../WABinary'

/** Return an explicit presence only for an actual, nonempty push-name change. */
export function pushNamePresence(
	previousName: string | undefined,
	nextName: string | undefined,
	markOnlineOnConnect: boolean
): BinaryNode | undefined {
	if (typeof nextName !== 'string' || nextName.length === 0 || previousName === nextName) return undefined
	return {
		tag: 'presence',
		attrs: { name: nextName, type: markOnlineOnConnect ? 'available' : 'unavailable' }
	}
}
