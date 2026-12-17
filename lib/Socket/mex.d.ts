import type { BinaryNode } from '../WABinary/index.js';
/**
 * Best-effort decode of a binary newsletter metadata payload. Every field is
 * optional: a field whose anchor is missing is simply left out, and a payload
 * without a channel id decodes to null so the caller can fall back to throwing.
 */
export declare const decodeNewsletterMetadata: (content: any) => Record<string, any> | null;
export declare const executeWMexQuery: <T>(variables: Record<string, unknown>, queryId: string, dataPath: string, query: (node: BinaryNode) => Promise<BinaryNode>, generateMessageTag: () => string, options?: {
    allowBinaryResponse?: boolean;
}) => Promise<T>;
//# sourceMappingURL=mex.d.ts.map