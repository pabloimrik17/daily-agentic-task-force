// Everything up to the last `@` before the path goes, whatever it holds: a password can carry a raw
// `@`, a quote or a `#`, and a URL can be glued to the punctuation of the message around it.
const USER_INFO = /:\/\/[^\s/]*@/g;

// A password can carry a raw `/` too: `https://user:pa/ss@host`. Only a colon before the first `/`
// that no port explains tells it from a path with an `@`, so `https://host:8443/widgets@v2` stays. The
// match never runs into a second URL glued to the first.
const USER_INFO_WITH_SLASH =
    /:\/\/(?![^\s/:@]+:\d+\/)[^\s/:@[]*(?=:)(?:(?!:\/\/)[^\s@])+@(?:[^\s/]*@)?/g;

// `user@host:path`. A path has to follow the colon at once, so `someone@example.com: text` stays, and
// Git reads a local path where a slash comes before the colon. The one other text that may follow is
// ssh's own refusal, `user@host: Permission denied (publickey).`, which names the user of the URL.
const SCP_USER = /(?<![^\s'"`(<])[^\s/'"`(<]+@([\w.-]+:(?=[\w~./]| Permission denied \())/g;

/** `text` with the user name, password and token of every URL in it removed; host and path stay. */
export const withoutUserInfo = (text: string): string =>
    text
        .replaceAll(USER_INFO, "://")
        .replaceAll(USER_INFO_WITH_SLASH, "://")
        .replaceAll(SCP_USER, "$1");
