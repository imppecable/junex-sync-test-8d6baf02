import { proto } from '../../WAProto/index.js';
import type { StickerPack, StickerPackResult, WAMediaUploadFunction } from '../Types/index.js';
import type { ILogger } from '../Utils/logger.js';
export type StickerPackDeps = {
    relayMessage: (jid: string, message: proto.IMessage, opts: {
        messageId: string;
    }) => Promise<unknown>;
    upload: WAMediaUploadFunction;
    userJid?: string;
    logger?: ILogger;
};
/**
 * Send a sticker pack — a ZIP of up to 60 WebP stickers plus a tray icon,
 * delivered as a `stickerPackMessage` the receiver can add to their sticker
 * collection.
 *
 * Wire shape, recovered from the official app's `FMessageStickerPack`
 * builder: the pack ZIP is uploaded as media type `sticker-pack`
 * (HKDF info "WhatsApp Sticker Pack Keys"), the tray icon is uploaded as
 * `thumbnail-sticker-pack` ("WhatsApp Sticker Pack Thumbnail Keys") and is
 * encrypted under the pack's own mediaKey — the proto carries no separate
 * mediaKey for it, so the receiver derives it from the pack's key. The
 * message carries the pack id, name, publisher, description, the per-sticker
 * metadata (file name in the ZIP, emojis, animated/lottie flags) and the
 * thumbnail's direct path + hashes; the tray icon is also inside the ZIP
 * under `trayIconFileName`.
 */
export declare const sendStickerPack: (jid: string, pack: StickerPack, deps: StickerPackDeps) => Promise<StickerPackResult>;
//# sourceMappingURL=stickerPack.d.ts.map