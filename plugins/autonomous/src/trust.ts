// Who may instruct the agent through a pull request: the repository's owner, a member or a
// collaborator, or a configured review bot. Neutral on purpose, so the tracker comment readers can
// reuse it with no pull request types.
export const TRUSTED_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"] as const;

export type IsBot = (login: string) => boolean;

const hasTrustedAssociation = (association: string | null): boolean =>
    TRUSTED_ASSOCIATIONS.some((trusted) => trusted === association);

export function isTrustedAuthor(
    author: { login: string; association: string | null },
    isBot: IsBot,
): boolean {
    return isBot(author.login) || hasTrustedAssociation(author.association);
}

// Whose hidden marker of the runner counts on a pull request (spec review-bots, "Whose hidden
// markers count"). `isOwn`: the `gh` account the runner reads with wrote the comment, which no one
// else can post as, whatever its association. A review bot's never counts: it repeats what it reads.
export const isMarkerAuthor = (
    author: { login: string; association: string | null; isOwn: boolean },
    isBot: IsBot,
): boolean => !isBot(author.login) && (author.isOwn || hasTrustedAssociation(author.association));
