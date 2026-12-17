import { Boom } from '@hapi/boom';
import nodeFs from 'node:fs';
import nodePath from 'node:path';
import { getBinaryNodeChild, S_WHATSAPP_NET } from '../WABinary/index.js';
const wMexQuery = (variables, queryId, query, generateMessageTag) => {
    return query({
        tag: 'iq',
        attrs: {
            id: generateMessageTag(),
            type: 'get',
            to: S_WHATSAPP_NET,
            xmlns: 'w:mex'
        },
        content: [
            {
                tag: 'query',
                attrs: { query_id: queryId },
                content: Buffer.from(JSON.stringify({ variables }), 'utf-8')
            }
        ]
    });
};
/**
 * Decode a w:mex result body. Some newsletter mutations can include binary
 * framing bytes before or after the JSON GraphQL envelope. Keep the official
 * JSON behavior for normal responses, but only discard bytes outside the
 * outermost JSON object/array; bytes inside JSON strings must remain intact.
 */
const parseWMexContent = (content) => {
    if (Array.isArray(content)) {
        throw new Boom('w:mex returned nested binary nodes instead of a JSON payload', {
            statusCode: 400,
            data: { content }
        });
    }
    const raw = typeof content === 'string' ? content : Buffer.from(content).toString('utf8');
    try {
        return JSON.parse(raw);
    }
    catch {
        const firstObject = raw.indexOf('{');
        const firstArray = raw.indexOf('[');
        const first = firstObject === -1 ? firstArray : firstArray === -1 ? firstObject : Math.min(firstObject, firstArray);
        const lastObject = raw.lastIndexOf('}');
        const lastArray = raw.lastIndexOf(']');
        const last = Math.max(lastObject, lastArray);
        if (first !== -1 && last > first) {
            try {
                return JSON.parse(raw.slice(first, last + 1));
            }
            catch {
                // Fall through to the same structured error used for malformed JSON.
            }
        }
        throw new Boom(`w:mex returned a non-JSON payload (${Buffer.byteLength(raw, 'utf8')} bytes, hex ${Buffer.from(raw, 'utf8').subarray(0, 48).toString('hex')})`, { statusCode: 400, data: { raw: raw.slice(0, 200) } });
    }
};
/**
 * WhatsApp sometimes answers a w:mex query with a BINARY payload instead of the
 * GraphQL JSON envelope:
 *
 *   metadata ... 586 bytes, 04 <binary> "120363419521878542@newsletter" <timestamps>
 *                "ACTIVE" <name> <picture path> <description> <invite> <subscribers>
 *                "PREVIEW" "UNVERIFIED"
 *   ack      ...  45 bytes, 04 ":" "120363405182019728@newsletter" "ACTIVE" + NUL padding
 *
 * The request succeeded - only the body shape differs. A JSON-only reader turns
 * that into a failure that never happened, so: keep the raw bytes on disk for
 * inspection and hand the caller whatever the payload actually contains.
 */
const BINARY_ACK_RE = /xwa2_newsletter_(join|leave|mute|unmute)_v2/;
const reportedBinaryPaths = new Set();
const writeBinaryReport = (dataPath, content) => {
    try {
        const raw = typeof content === 'string' ? content : Buffer.from(content).toString('utf8');
        const bytes = Buffer.from(raw, 'utf8');
        const file = nodePath.join(process.env.JUNE_ROOT || process.cwd(), 'w-mex-report.txt');
        nodeFs.appendFileSync(file, [
            `[${new Date().toISOString()}] non-JSON payload ${dataPath}`,
            `  bytes: ${bytes.length}`,
            `  hex  : ${bytes.toString('hex')}`,
            `  utf8 : ${JSON.stringify(raw)}`,
            ''
        ].join('\n'));
        if (nodeFs.statSync(file).size > 256 * 1024)
            nodeFs.writeFileSync(file, '');
    }
    catch {
        // diagnostics must never break the caller
    }
    if (!reportedBinaryPaths.has(dataPath)) {
        reportedBinaryPaths.add(dataPath);
        console.warn(`[ w:mex ] ${dataPath} answered with a non-JSON payload (raw bytes in w-mex-report.txt)`);
    }
};
/**
 * The binary payload interleaves control bytes (field separators) with UTF-8
 * text. Every byte >= 0x20 belongs to a text run; control bytes split runs.
 */
const binaryTextRuns = (bytes) => {
    const runs = [];
    let current = [];
    for (const byte of bytes) {
        if (byte >= 0x20) {
            current.push(byte);
        }
        else {
            if (current.length)
                runs.push(Buffer.from(current).toString('utf8'));
            current = [];
        }
    }
    if (current.length)
        runs.push(Buffer.from(current).toString('utf8'));
    return runs.filter(run => run.length > 0);
};
const NEWSLETTER_PICTURE_HOST = 'https://pps.whatsapp.net';
const NEWSLETTER_INVITE_LENGTH = 23;
/**
 * Best-effort decode of a binary newsletter metadata payload. Every field is
 * optional: a field whose anchor is missing is simply left out, and a payload
 * without a channel id decodes to null so the caller can fall back to throwing.
 */
export const decodeNewsletterMetadata = (content) => {
    try {
        const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
        const runs = binaryTextRuns(bytes);
        if (!runs.length)
            return null;
        const text = runs.join('\n');
        const idMatch = text.match(/(\d{15,20})@newsletter/);
        if (!idMatch)
            return null;
        const metadata = { id: `${idMatch[1]}@newsletter` };
        const state = text.match(/\b(ACTIVE|SUSPENDED|GEOSUSPENDED|UPDATING)\b/)?.[1];
        if (state)
            metadata.state = state;
        // microsecond timestamps; the first one is the channel creation time
        const created = text.match(/(1[6-9]\d{14})/)?.[1];
        if (created)
            metadata.creation_time = Math.floor(Number(created) / 1000000);
        // subscriber count sits immediately before the "PREVIEW" run
        const previewRunIndex = runs.findIndex(run => run.startsWith('PREVIEW'));
        const subscribers = previewRunIndex > 0 ? runs[previewRunIndex - 1]?.match(/(\d+)$/)?.[1] : undefined;
        if (subscribers)
            metadata.subscribers = Number(subscribers);
        const verification = previewRunIndex !== -1 ? runs[previewRunIndex + 1]?.match(/^(VERIFIED|UNVERIFIED)/)?.[1] : undefined;
        if (verification)
            metadata.verification = verification;
        // invite codes are a fixed length; neighbouring numeric fields may be glued to them
        const inviteRaw = text.match(/0029[0-9A-Za-z]{19,}/)?.[0];
        if (inviteRaw) {
            metadata.invite =
                subscribers && inviteRaw.length > NEWSLETTER_INVITE_LENGTH && inviteRaw.endsWith(subscribers)
                    ? inviteRaw.slice(0, -subscribers.length)
                    : inviteRaw.slice(0, NEWSLETTER_INVITE_LENGTH);
        }
        // the display-name run also carries the picture path and the description
        const pictureStart = text.indexOf('/m1/v/t24/');
        if (pictureStart !== -1) {
            const nameRun = runs.find(run => run.includes('/m1/v/t24/'));
            const withoutClock = nameRun?.replace(/^\d{10}/, '').replace(/^\uFFFD+/, '') ?? '';
            const name = (withoutClock.split(/(?<!\d)\d{16}(?!\d)/)[0] ?? '').replace(/\uFFFD/g, '').trim();
            // guard against picking up framing bytes as a display name
            if (name && name.length <= 120 && !/[@\n]|newsletter/i.test(name))
                metadata.name = name;
        }
        if (pictureStart !== -1) {
            // a picture path ends at its last query parameter value
            const params = [...text.slice(pictureStart, pictureStart + 500).matchAll(/[?&][A-Za-z_]+=[A-Za-z0-9\-_.%]+/g)];
            const lastParam = params[params.length - 1];
            let pictureEnd = lastParam ? pictureStart + (lastParam.index ?? 0) + lastParam[0].length : -1;
            if (pictureEnd > pictureStart) {
                let directPath = text.slice(pictureStart, pictureEnd);
                // the description can be glued straight onto a numeric last parameter
                const gluedDescription = directPath.match(/^(.*[?&][A-Za-z_]+=\d+)([A-Z]{3,})$/);
                if (gluedDescription?.[1]) {
                    directPath = gluedDescription[1];
                    pictureEnd = pictureStart + directPath.length;
                }
                metadata.picture = { directPath, url: `${NEWSLETTER_PICTURE_HOST}${directPath}` };
                // description: between the picture path and the timestamp that follows it
                const inviteIndex = metadata.invite ? text.indexOf(metadata.invite) : -1;
                const boundary = inviteIndex > pictureEnd ? inviteIndex : text.length;
                const description = text
                    .slice(pictureEnd, boundary)
                    .replace(/\d{16}$/, '')
                    .replace(/\uFFFD/g, '')
                    .trim();
                if (description && description.length < 500)
                    metadata.description = description;
            }
        }
        return metadata;
    }
    catch {
        return null;
    }
};
export const executeWMexQuery = async (variables, queryId, dataPath, query, generateMessageTag, options = {}) => {
    const result = await wMexQuery(variables, queryId, query, generateMessageTag);
    const child = getBinaryNodeChild(result, 'result');
    if (child?.content) {
        let data;
        try {
            data = parseWMexContent(child.content);
        }
        catch (error) {
            if (error instanceof Boom && error.message.startsWith('w:mex returned a non-JSON payload')) {
                writeBinaryReport(dataPath, child.content);
                // join/leave/mute only get a short ack - nothing useful to hand back
                if (BINARY_ACK_RE.test(dataPath || ''))
                    return undefined;
                // a binary payload on a metadata endpoint still carries the channel
                const metadata = decodeNewsletterMetadata(child.content);
                if (metadata)
                    return metadata;
                if (options.allowBinaryResponse)
                    return undefined;
            }
            throw error;
        }
        if (data.errors && data.errors.length > 0) {
            const errorMessages = data.errors.map((err) => err.message || 'Unknown error').join(', ');
            const firstError = data.errors[0];
            const errorCode = firstError.extensions?.error_code || 400;
            throw new Boom(`GraphQL server error: ${errorMessages}`, { statusCode: errorCode, data: firstError });
        }
        const response = dataPath ? data?.data?.[dataPath] : data?.data;
        if (typeof response !== 'undefined') {
            return response;
        }
    }
    const action = (dataPath || '').startsWith('xwa2_')
        ? dataPath.substring(5).replace(/_/g, ' ')
        : dataPath?.replace(/_/g, ' ');
    throw new Boom(`Failed to ${action}, unexpected response structure.`, { statusCode: 400, data: result });
};
//# sourceMappingURL=mex.js.map