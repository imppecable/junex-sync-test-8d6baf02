import type { WAMessage } from '../Types/Message.js';
import { type SpamReportOptions, type SpamReportResult, type SpamReportTargetResult } from '../Types/Report.js';
import { type BinaryNode } from '../WABinary/index.js';
export type ReportDeps = {
    query: (node: BinaryNode) => Promise<BinaryNode>;
    meJid?: string;
    updateBlockStatus?: (jid: string, action: 'block' | 'unblock') => Promise<void>;
};
/**
 * Build the report IQ for one message. Shape from whatsapp-rust (the only
 * public client that sends one) plus the official app's flow strings and
 * `wi_trace_id`:
 *
 * <iq xmlns="spam" type="set" to="s.whatsapp.net">
 *   <spam_list spam_flow="…" wi_trace_id="…" [jid="…"] [source="…"] [subject="…"]>
 *     <message id="…" t="…" from="…">
 *       <raw v="3" mediatype="…">…</raw>
 *     </message>
 *   </spam_list>
 * </iq>
 *
 * The `<raw>` bytes are the whitelisted-field content the reporting token is
 * an HMAC over, so the server can verify the reported content. The token
 * itself is NOT sent here — it was attached to the original message.
 * The `source` attribute (the reported member inside a group) and the `jid`
 * attribute come from the app's own spam report builder (`J9G`).
 */
export declare const buildSpamReportNode: (message: WAMessage, options: SpamReportOptions, meJid?: string) => BinaryNode;
/**
 * Build the report IQ for a target JID (contact, group, channel) with no
 * fixed message list: the `spam_list` carries the target `jid` plus the
 * flow, `source` (reported member inside a group) and `subject`, and any
 * messages passed in `options.messages`. This is the shape the app sends
 * for an overflow-menu report, whose default flow is `overflow_menu_report`.
 */
export declare const buildTargetReportNode: (jid: string, options?: SpamReportOptions, meJid?: string) => BinaryNode;
/**
 * Report one or more messages (one spam IQ per message — the only shape
 * demonstrated in public code). Returns the server's `report_id` per
 * message. The reported account receives nothing; the report goes only to
 * the server for review.
 */
export declare const reportSpam: (messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/**
 * Report a target by JID (contact, group, channel) in a single IQ — the
 * overflow-menu report shape. `options.flow` picks the flow (default
 * `overflow_menu_report`); `options.source` names the reported member
 * inside a group; `options.messages` attaches messages to the report.
 * Returns one summary: the target, the flow, whether the server accepted
 * it, the `report_id`, and the stanza that was sent.
 */
export declare const reportTarget: (jid: string, deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportTargetResult>;
/** Report a 1:1 contact (flow `chat`). */
export declare const reportContact: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/** Report a group (flow `group_info_report`). */
export declare const reportGroup: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/** Report a personal status post (flow `status_post_report`). */
export declare const reportStatus: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/** Report a channel / newsletter (flow `newsletter_info_report`). */
export declare const reportNewsletter: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/** Report a channel status (flow `channel_status_report`). */
export declare const reportChannelStatus: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/** Report an event (flow `event_info_report`). */
export declare const reportEvent: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
/**
 * Report a contact and block them — the "Report and block" dialog action.
 * The report and the block are separate IQs; reporting alone blocks nobody.
 */
export declare const reportAndBlock: (jid: string, messages: WAMessage[], deps: ReportDeps, options?: SpamReportOptions) => Promise<SpamReportResult[]>;
//# sourceMappingURL=report.d.ts.map