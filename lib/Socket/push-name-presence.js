/** Return an explicit presence only for an actual, nonempty push-name change. */
export function pushNamePresence(previousName, nextName, markOnlineOnConnect) {
    if (typeof nextName !== 'string' || nextName.length === 0 || previousName === nextName)
        return undefined;
    return {
        tag: 'presence',
        attrs: { name: nextName, type: markOnlineOnConnect ? 'available' : 'unavailable' }
    };
}
//# sourceMappingURL=push-name-presence.js.map