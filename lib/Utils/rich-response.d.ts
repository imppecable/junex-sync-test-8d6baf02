import type { proto } from '../../WAProto/index.js';
export type MarkdownTableOptions = {
    title?: string;
};
/**
 * Converts Markdown pipe tables and surrounding prose into WhatsApp native
 * AI rich-response submessages. Multiple tables in one response are supported.
 */
export declare const parseMarkdownTables: (markdown: string, options?: MarkdownTableOptions) => proto.IAIRichResponseSubMessage[];
/** Build the native rich-response payload used by WhatsApp's table renderer. */
export declare const markdownToAIRichResponse: (markdown: string, options?: MarkdownTableOptions) => proto.IAIRichResponseMessage;
//# sourceMappingURL=rich-response.d.ts.map