import { normalizeNewsletterJid } from '../../WABinary/jid-utils.js'
import { parseNewsletterDirectoryEntry, parseNewsletterDirectoryResult } from '../../Socket/newsletterDirectory.js'

describe('newsletter JID normalization', () => {
	it('adds @newsletter to a bare numeric channel ID', () => {
		expect(normalizeNewsletterJid('120363405182019728')).toBe('120363405182019728@newsletter')
	})

	it('trims whitespace and does not duplicate an existing suffix', () => {
		expect(normalizeNewsletterJid(' 120363405182019728@newsletter ')).toBe('120363405182019728@newsletter')
	})

	it('normalizes directory entry and vertical IDs', () => {
		expect(parseNewsletterDirectoryEntry({ id: '120363405182019728' })?.id).toBe(
			'120363405182019728@newsletter'
		)
		expect(
			parseNewsletterDirectoryResult({
				vertical_metadata: [{ vertical: 'NEWS', newsletter_ids: ['120363405182019728'] }]
			}).verticals[0]?.newsletterIds
		).toEqual(['120363405182019728@newsletter'])
	})
})
