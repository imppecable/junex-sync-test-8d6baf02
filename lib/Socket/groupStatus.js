import crypto from 'crypto';
import { proto } from '../../WAProto/index.js';
import { generateWAMessageContent, generateWAMessageFromContent } from '../Utils/messages.js';
/**
 * Post a group-status update using WhatsApp's groupStatusMessageV2 wrapper.
 *
 * The inner content uses the same AnyMessageContent shapes as sendMessage,
 * including text, image, video, audio, sticker, and other supported content.
 */
export const sendGroupStatus = async (jid, content, deps, options = {}) => {
    const { relayMessage, waUploadToServer, userJid } = deps;
    // Build/upload the inner message exactly as a normal Baileys message.
    const inner = await generateWAMessageContent(content, {
        ...options,
        upload: waUploadToServer
    });
    const messageSecret = crypto.randomBytes(32);
    // WhatsApp expects the same secret on both the outer message and the
    // wrapped inner message. The wrapper must be generated before relaying so
    // the generated message ID and group participant are preserved.
    const wrapped = generateWAMessageFromContent(jid, {
        messageContextInfo: { messageSecret },
        groupStatusMessageV2: {
            message: {
                ...inner,
                messageContextInfo: { messageSecret }
            }
        }
    }, { userJid });
    await relayMessage(jid, wrapped.message, { messageId: wrapped.key.id });
    return wrapped;
};
//# sourceMappingURL=groupStatus.js.map