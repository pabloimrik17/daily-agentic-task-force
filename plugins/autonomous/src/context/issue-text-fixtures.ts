// Answers of the query in issue-text.ts, in the shape GitHub gave for public issues on 2027-01-02.

export const OWNER = { __typename: "User", login: "demo-owner" };
export const STRANGER = { __typename: "User", login: "demo-stranger" };
export const MAINTAINER = { __typename: "User", login: "demo-maintainer" };
export const BOT = { __typename: "Bot", login: "demo-bot" };

const OPENED = {
    url: "https://github.com/demo/one/issues/10",
    title: "Synthetic issue",
    body: "First line.\r\n\r\nSecond line.",
    author: STRANGER as unknown,
    authorAssociation: "NONE" as unknown,
    lastEditedAt: null as unknown,
    editor: null as unknown,
    timelineItems: { nodes: [] as unknown[] } as unknown,
};

export type IssueNode = typeof OPENED;

export const issueNode = (fields: Partial<IssueNode> = {}): IssueNode => ({ ...OPENED, ...fields });

export const issueAnswer = (issue: unknown): { data: { repository: { issue: unknown } } } => ({
    data: { repository: { issue } },
});

export const EARLY = "2026-12-30T19:30:47Z";
export const LATE = "2026-12-30T19:30:58Z";

export const edited = (editor: unknown, lastEditedAt = EARLY): Partial<IssueNode> => ({
    lastEditedAt,
    editor,
});

export const renamed = (actor: unknown, createdAt = LATE): Partial<IssueNode> => ({
    timelineItems: { nodes: [{ createdAt, actor }] },
});

export const opened = { author: OWNER, authorAssociation: "OWNER" };
