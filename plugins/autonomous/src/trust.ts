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

export interface Actor {
    login: string;
    type: string; // GraphQL's __typename
}

// Who wrote an issue's text, as GitHub tells it.
export interface IssueWriters {
    author: Actor | null; // null for a deleted account
    association: string | null; // the author's, with the repository
    lastEditedAt: string | null; // null when no one has edited the description
    editor: Actor | null; // null beside a `lastEditedAt` when GitHub names no one
    lastRename: { createdAt: string; actor: Actor | null } | null; // null when never renamed
}

// `reason` names the writer's role, never the login nor any of the text. It completes "the
// description is not trusted: ".
export type Verdict = { trusted: true } | { trusted: false; reason: string };

// Plain data: it travels as JSON in a stage's context.
export interface TextTrust {
    authorTrusted: boolean;
    description: Verdict;
    title: Verdict;
}

const TRUSTED: Verdict = { trusted: true };

export const TRUSTED_TEXT: TextTrust = {
    authorTrusted: true,
    description: TRUSTED,
    title: TRUSTED,
};

// Why an original description is left out. True of a stranger, a bot and a deleted account alike.
export const AUTHOR_NOT_TRUSTED =
    "the issue's author is not a person whom GitHub names as the repository's owner, a member or a collaborator";

const isPerson = (actor: Actor): boolean => actor.type === "User";

// Never a configured review bot, whatever its login: those may instruct only through a pull request.
const isTrustedPerson = ({ author, association }: IssueWriters): boolean =>
    author !== null &&
    isPerson(author) &&
    isTrustedAuthor({ login: author.login, association }, () => false);

const isSameLogin = (a: Actor, b: Actor | null): boolean =>
    a.login.toLowerCase() === b?.login.toLowerCase();

const untrusted = (reason: string): Verdict => ({ trusted: false, reason });

type Act = "wrote" | "edited" | "renamed";

const UNNAMED: Record<Act, string> = {
    wrote: "GitHub names no author for it",
    edited: "GitHub names no one for its last edit",
    renamed: "GitHub names no one for its last rename",
};

const judgeWriter = (writer: Actor | null, act: Act, issue: IssueWriters): Verdict => {
    if (writer === null) {
        return untrusted(UNNAMED[act]);
    }
    if (!isPerson(writer)) {
        const role = writer.type === "Bot" ? "a bot" : "an account that is not a person";
        return untrusted(`${role} ${act} it last`);
    }
    return !isSameLogin(writer, issue.author) || isTrustedPerson(issue)
        ? TRUSTED
        : untrusted(
              "its author wrote it last and is not the repository's owner, a member or a collaborator",
          );
};

const SECOND_MS = 1000;

const seconds = (instant: string): number => Math.floor(Date.parse(instant) / SECOND_MS);

// GitHub's times are in seconds: in the same one, which came first is unknown.
const isRenamedBefore = ({ lastRename }: IssueWriters, edit: string): boolean =>
    lastRename === null || seconds(lastRename.createdAt) < seconds(edit);

export const judgeWriters = (issue: IssueWriters): TextTrust => {
    const { author, lastEditedAt, editor, lastRename } = issue;
    const description =
        lastEditedAt === null
            ? judgeWriter(author, "wrote", issue)
            : judgeWriter(editor, "edited", issue);
    // Whoever edits the description approves the title it stands under.
    const isTitleApproved =
        description.trusted && lastEditedAt !== null && isRenamedBefore(issue, lastEditedAt);
    const title =
        lastRename === null
            ? judgeWriter(author, "wrote", issue)
            : judgeWriter(lastRename.actor, "renamed", issue);
    return {
        authorTrusted: isTrustedPerson(issue),
        description,
        title: isTitleApproved ? TRUSTED : title,
    };
};

// Null when both are trusted.
export const whyNotTrusted = ({ description, title }: TextTrust): string | null => {
    if (!description.trusted && !title.trusted && description.reason === title.reason) {
        return `neither the description nor the title is trusted: ${title.reason}`;
    }
    const reasons = [
        ...(description.trusted ? [] : [`the description is not trusted: ${description.reason}`]),
        ...(title.trusted ? [] : [`the title is not trusted: ${title.reason}`]),
    ];
    return reasons.length === 0 ? null : reasons.join("; ");
};
