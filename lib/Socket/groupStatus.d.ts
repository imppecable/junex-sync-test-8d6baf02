import { proto } from '../../WAProto/index.js';
import type { AnyMessageContent, WAMessage } from '../Types/index.js';
import type { MediaGenerationOptions, WAMediaUploadFunction } from '../Types/Message.js';
export type GroupStatusDeps = {
    relayMessage: (jid: string, message: proto.IMessage, opts: {
        messageId: string;
    }) => Promise<unknown>;
    waUploadToServer: WAMediaUploadFunction;
    userJid?: string;
};
export type GroupStatusOptions = Pick<MediaGenerationOptions, 'backgroundColor' | 'font'>;
/**
 * Post a group-status update using WhatsApp's groupStatusMessageV2 wrapper.
 *
 * The inner content uses the same AnyMessageContent shapes as sendMessage,
 * including text, image, video, audio, sticker, and other supported content.
 */
export declare const sendGroupStatus: (jid: string, content: AnyMessageContent, deps: GroupStatusDeps, options?: GroupStatusOptions) => Promise<WAMessage>;
//# sourceMappingURL=groupStatus.d.ts.map