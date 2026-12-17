import { proto } from '../../WAProto/index.js';
import type { PaymentInviteOptions, PaymentResult, RequestPaymentOptions, SendPaymentOptions } from '../Types/index.js';
import type { WAMessageKey } from '../Types/index.js';
export type PaymentDeps = {
    relayMessage: (jid: string, message: proto.IMessage, opts: {
        messageId: string;
    }) => Promise<unknown>;
    userJid?: string;
    meJid?: string;
};
/**
 * Request a payment — sends a `requestPaymentMessage` card with the amount,
 * currency and an optional note. The amount is given in the currency's
 * major units (500 = 500 KES); it is sent as `amount1000` (thousandths)
 * and as a `Money` value in the currency's minor units.
 *
 * This only sends the request message. Moving money still needs a payment
 * provider (WhatsApp Pay / UPI / M-Pesa); the library does not settle it.
 */
export declare const requestPayment: (jid: string, options: RequestPaymentOptions, deps: PaymentDeps) => Promise<PaymentResult>;
/**
 * Mark a payment as sent against a request — a `sendPaymentMessage`
 * referencing the request's key. `transactionData` is the opaque data
 * from the payment provider; without a provider it is just a note that
 * the payment was made.
 */
export declare const sendPayment: (jid: string, options: SendPaymentOptions, deps: PaymentDeps) => Promise<PaymentResult>;
/** Decline a payment request, referencing it by its message key. */
export declare const declinePaymentRequest: (jid: string, requestMessageKey: WAMessageKey, deps: PaymentDeps) => Promise<PaymentResult>;
/** Cancel your own payment request, referencing it by its message key. */
export declare const cancelPaymentRequest: (jid: string, requestMessageKey: WAMessageKey, deps: PaymentDeps) => Promise<PaymentResult>;
/**
 * Invite someone to a payment service — a `paymentInviteMessage` card.
 * serviceType: 1 = FBPAY, 2 = NOVI, 3 = UPI.
 */
export declare const sendPaymentInvite: (jid: string, options: PaymentInviteOptions | undefined, deps: PaymentDeps) => Promise<PaymentResult>;
//# sourceMappingURL=payment.d.ts.map