import { proto } from '../../WAProto/index.js';
export type MessageEditContext = {
    /** 32-byte secret of the message being edited */
    messageSecret: Uint8Array;
    /** JID spellings (LID / PN, no device suffix) of the original sender */
    senderCandidates: string[];
    /** JID spellings (LID / PN, no device suffix) of the account that edited */
    editorCandidates: string[];
};
export type DecryptedMessageEdit = {
    message: proto.Message;
    editedMessage: proto.IMessage;
    key: Buffer;
    sender: string;
    editor: string;
};
/** `MESSAGE_EDIT` is 2; the proto also allows the enum name to arrive as a string. */
export declare const isMessageEditEnvelope: (envelope?: proto.Message.ISecretEncryptedMessage | null) => boolean;
/** Find a MESSAGE_EDIT envelope inside a (possibly wrapped) message. */
export declare const extractSecretEncryptedMessage: (message?: proto.IMessage | null) => proto.Message.ISecretEncryptedMessage | null;
/** Use-case info: originalMsgId ‖ originalSender ‖ editor ‖ "Message Edit". */
export declare const messageEditInfo: (originalMsgId: string, originalSender: string, editor: string) => Buffer;
export declare const deriveMessageEditKey: (messageSecret: Uint8Array, originalMsgId: string, originalSender: string, editor: string) => Buffer;
/** New content of a decrypted edit, whatever shape the client used. */
export declare const editedMessageOf: (decoded?: proto.IMessage | null) => proto.IMessage | null;
/**
 * Structural problems with an envelope that no key can fix: an IV that is not
 * 12 bytes, a payload too short to carry a GCM tag, or no payload at all.
 * Returns a short reason, or `null` when the envelope looks usable.
 */
export declare const envelopeShapeProblem: (envelope?: proto.Message.ISecretEncryptedMessage | null) => string | null;
/**
 * Decrypt a MESSAGE_EDIT envelope.
 *
 * Every (sender, editor) spelling is attempted; the GCM tag rejects the wrong
 * ones. Returns `null` when the payload cannot be authenticated — never throws,
 * so a bad envelope cannot break the receive path.
 */
export declare const decryptMessageEdit: (envelope: proto.Message.ISecretEncryptedMessage, { messageSecret, senderCandidates, editorCandidates }: MessageEditContext) => DecryptedMessageEdit | null;
//# sourceMappingURL=message-edit-secret.d.ts.map