// Who may instruct the agent through a pull request: the repository's owner, a member or a
// collaborator, or a configured review bot. Neutral on purpose, so the tracker comment readers can
// reuse it with no pull request types.
const TRUSTED_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"] as const;

export function isTrustedAuthor(
    author: { login: string; association: string | null },
    isBot: (login: string) => boolean,
): boolean {
    return isBot(author.login)
        ? true
        : TRUSTED_ASSOCIATIONS.some((trusted) => trusted === author.association);
}
