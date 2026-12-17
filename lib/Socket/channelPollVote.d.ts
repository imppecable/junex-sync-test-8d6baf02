import { type BinaryNode } from '../WABinary/index.js';
/** Deps for the channel poll vote call — same shape as `ChannelStatusQueryDeps`. */
export type NewsletterPollVoteDeps = {
    query: (node: BinaryNode, timeoutMs?: number) => Promise<BinaryNode>;
    generateMessageTag: () => string;
};
/**
 * Vote on a channel (newsletter) poll, by option name.
 *
 * Wire shape — a plain `<message>` stanza, NOT an encrypted
 * pollUpdateMessage like a group vote:
 *
 * ```xml
 * <message to="<channel JID>" id="<tag>" type="poll" server_id="<parent poll server id>">
 *   <meta polltype="vote" />
 *   <votes>
 *     <vote>SHA-256(option name)</vote>
 *     ...
 *   </votes>
 * </message>
 * ```
 *
 * The vote is UNENCRYPTED: each `<vote>` node carries the raw SHA-256
 * hash of the option name (see `buildNewsletterPollVotes`). Evidence:
 * @hanzofc/baileys `newsletterSendPollVote` builds exactly this stanza,
 * and the decompiled WhatsApp APK agrees — `C0936Imf` sets
 * `polltype="vote"` on the poll meta node, `C5390Kez`
 * (IncomingPollMessageHandler) routes on type `poll` + polltype `vote`,
 * and `C5497Kgl` parses an incoming newsletter `<message>`'s
 * `<votes><vote>` children as raw bytes.
 *
 * `parentServerId` is the server id of the poll creation message in the
 * channel — the same id `newsletterReactMessage` takes for a channel
 * message. No message secret is needed (there is nothing to encrypt),
 * so unlike `sendPollVote` this takes no `pollInfo`.
 * @param jid channel (newsletter) JID the poll was posted in
 * @param parentServerId server id of the poll creation message in the channel
 * @param options voted option name(s)
 * @returns the id of the vote stanza that went out
 */
export declare const newsletterSendPollVote: (jid: string, parentServerId: string | number, options: string | string[], deps: NewsletterPollVoteDeps) => Promise<{
    id: string;
}>;
//# sourceMappingURL=channelPollVote.d.ts.map