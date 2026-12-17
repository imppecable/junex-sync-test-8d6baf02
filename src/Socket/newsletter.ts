import { Boom } from '@hapi/boom'
import type { NewsletterCreateResponse, SocketConfig, WAMediaUpload } from '../Types'
import type { NewsletterMetadata, NewsletterUpdate } from '../Types'
import { QueryIds, XWAPaths } from '../Types'
import { generateMessageIDV2 } from '../Utils/generics'
import { generateProfilePicture } from '../Utils/messages-media'
import { getBinaryNodeChild, normalizeNewsletterJid } from '../WABinary'
import { makeGroupsSocket } from './groups'
import { executeWMexQuery as genericExecuteWMexQuery } from './mex'

const parseNewsletterCreateResponse = (response: NewsletterCreateResponse): NewsletterMetadata => {
	const { id, thread_metadata: thread, viewer_metadata: viewer } = response
	return {
			id: normalizeNewsletterJid(id),
		owner: undefined,
		name: thread.name.text,
		creation_time: parseInt(thread.creation_time, 10),
		description: thread.description.text,
		invite: thread.invite,
		subscribers: parseInt(thread.subscribers_count, 10),
		verification: thread.verification,
		picture: {
			id: thread.picture.id,
			directPath: thread.picture.direct_path
		},
		mute_state: viewer.mute
	}
}

const parseNewsletterMetadata = (result: unknown): NewsletterMetadata | null => {
	if (typeof result !== 'object' || result === null) {
		return null
	}

	if ('id' in result && typeof result.id === 'string') {
		return { ...(result as NewsletterMetadata), id: normalizeNewsletterJid(result.id) }
	}

	if ('result' in result && typeof result.result === 'object' && result.result !== null && 'id' in result.result) {
		return { ...(result.result as NewsletterMetadata), id: normalizeNewsletterJid(result.result.id as string) }
	}

	return null
}

export const makeNewsletterSocket = (config: SocketConfig) => {
	const sock = makeGroupsSocket(config)
	const { query, generateMessageTag } = sock

		const executeWMexQuery = <T>(
			variables: Record<string, unknown>,
			queryId: string,
			dataPath: string,
			options?: { allowBinaryResponse?: boolean }
		): Promise<T> => {
			return genericExecuteWMexQuery<T>(variables, queryId, dataPath, query, generateMessageTag, options)
	}

	const newsletterUpdate = async (jid: string, updates: NewsletterUpdate) => {
		const variables = {
			newsletter_id: normalizeNewsletterJid(jid),
			updates: {
				...updates,
				settings: null
			}
		}
		return executeWMexQuery(variables, QueryIds.UPDATE_METADATA, 'xwa2_newsletter_update')
	}

	return {
		...sock,
		get user() {
			const base = sock as any
			return base.user
		},
		get status() {
			const base = sock as any
			return base.getStatus ? base.getStatus() : base.status
		},
		newsletterCreate: async (name: string, description?: string): Promise<NewsletterMetadata> => {
			const variables = {
				input: {
					name,
					description: description ?? null
				}
			}
			const rawResponse = await executeWMexQuery<NewsletterCreateResponse>(
				variables,
				QueryIds.CREATE,
				XWAPaths.xwa2_newsletter_create
			)
			return parseNewsletterCreateResponse(rawResponse)
		},

		newsletterUpdate,

		newsletterSubscribers: async (jid: string) => {
			return executeWMexQuery<{ subscribers: number }>(
				{ newsletter_id: normalizeNewsletterJid(jid) },
				QueryIds.SUBSCRIBERS,
				XWAPaths.xwa2_newsletter_subscribers
			)
		},

		newsletterMetadata: async (type: 'invite' | 'jid', key: string) => {
			const variables = {
				fetch_creation_time: true,
				fetch_full_image: true,
				fetch_viewer_metadata: true,
				input: {
					key: type === 'jid' ? normalizeNewsletterJid(key) : key,
					type: type.toUpperCase()
				}
			}
			// A binary payload here is decoded by executeWMexQuery into `{ id }`, so a
			// channel link still resolves when WhatsApp changes the response encoding.
			const result = await executeWMexQuery<unknown>(variables, QueryIds.METADATA, XWAPaths.xwa2_newsletter_metadata)
			return parseNewsletterMetadata(result)
		},

			newsletterFollow: (jid: string) => {
				return executeWMexQuery(
					{ newsletter_id: normalizeNewsletterJid(jid) },
					QueryIds.FOLLOW,
					XWAPaths.xwa2_newsletter_join_v2,
					{ allowBinaryResponse: true }
				)
			},

		newsletterUnfollow: (jid: string) => {
				return executeWMexQuery({ newsletter_id: normalizeNewsletterJid(jid) }, QueryIds.UNFOLLOW, XWAPaths.xwa2_newsletter_leave_v2)
		},

		newsletterMute: (jid: string) => {
				return executeWMexQuery({ newsletter_id: normalizeNewsletterJid(jid) }, QueryIds.MUTE, XWAPaths.xwa2_newsletter_mute_v2)
		},

		newsletterUnmute: (jid: string) => {
				return executeWMexQuery({ newsletter_id: normalizeNewsletterJid(jid) }, QueryIds.UNMUTE, XWAPaths.xwa2_newsletter_unmute_v2)
		},

		newsletterUpdateName: async (jid: string, name: string) => {
			return await newsletterUpdate(jid, { name })
		},

		newsletterUpdateDescription: async (jid: string, description: string) => {
			return await newsletterUpdate(jid, { description })
		},

		newsletterUpdatePicture: async (jid: string, content: WAMediaUpload) => {
			const { img } = await generateProfilePicture(content)
			return await newsletterUpdate(jid, { picture: img.toString('base64') })
		},

		newsletterRemovePicture: async (jid: string) => {
			return await newsletterUpdate(jid, { picture: '' })
		},

		newsletterReactMessage: async (jid: string, serverId: string, reaction?: string) => {
			// WASmaxMessagePublishNewsletterRPC expects a message stanza ID (WAWebMsgKey.newId), not an IQ tag,
			// and reports rejections on the <ack error="..."> attribute rather than an <error> child node.
			const result = await query({
				tag: 'message',
				attrs: {
					to: normalizeNewsletterJid(jid),
					...(reaction ? {} : { edit: '7' }),
					type: 'reaction',
					server_id: serverId,
					id: generateMessageIDV2(sock.authState?.creds?.me?.id)
				},
				content: [
					{
						tag: 'reaction',
						attrs: reaction ? { code: reaction } : {}
					}
				]
			})
			if (result?.attrs?.error) {
				throw new Boom('Server rejected the newsletter reaction', {
					statusCode: Number(result.attrs.error) || 502,
					data: result
				})
			}
		},

		newsletterFetchMessages: async (jid: string, count: number, since: number, after: number) => {
			const messageUpdateAttrs: { count: string; since?: string; after?: string } = {
				count: count.toString()
			}
			if (typeof since === 'number') {
				messageUpdateAttrs.since = since.toString()
			}

			if (after) {
				messageUpdateAttrs.after = after.toString()
			}

			const result = await query({
				tag: 'iq',
					attrs: {
						id: generateMessageTag(),
						type: 'get',
						xmlns: 'newsletter',
						to: normalizeNewsletterJid(jid)
				},
				content: [
					{
						tag: 'message_updates',
						attrs: messageUpdateAttrs
					}
				]
			})
			return result
		},

		subscribeNewsletterUpdates: async (jid: string): Promise<{ duration: string } | null> => {
			const result = await query({
				tag: 'iq',
					attrs: {
						id: generateMessageTag(),
						type: 'set',
						xmlns: 'newsletter',
						to: normalizeNewsletterJid(jid)
				},
				content: [{ tag: 'live_updates', attrs: {}, content: [] }]
			})
			const liveUpdatesNode = getBinaryNodeChild(result, 'live_updates')
			const duration = liveUpdatesNode?.attrs?.duration
			return duration ? { duration: duration } : null
		},

			newsletterAdminCount: async (jid: string): Promise<number> => {
				const response = await executeWMexQuery<{ admin_count: number }>(
					{ newsletter_id: normalizeNewsletterJid(jid) },
				QueryIds.ADMIN_COUNT,
				XWAPaths.xwa2_newsletter_admin_count
			)
			return response.admin_count
		},

			newsletterChangeOwner: async (jid: string, newOwnerJid: string) => {
				await executeWMexQuery(
					{ newsletter_id: normalizeNewsletterJid(jid), user_id: newOwnerJid },
				QueryIds.CHANGE_OWNER,
				XWAPaths.xwa2_newsletter_change_owner
			)
		},

			newsletterDemote: async (jid: string, userJid: string) => {
				await executeWMexQuery(
					{ newsletter_id: normalizeNewsletterJid(jid), user_id: userJid },
					QueryIds.DEMOTE,
					XWAPaths.xwa2_newsletter_demote
				)
			},

			newsletterDelete: async (jid: string) => {
				await executeWMexQuery(
					{ newsletter_id: normalizeNewsletterJid(jid) },
					QueryIds.DELETE,
					XWAPaths.xwa2_newsletter_delete_v2
				)
		}
	}
}

export type NewsletterSocket = ReturnType<typeof makeNewsletterSocket>
