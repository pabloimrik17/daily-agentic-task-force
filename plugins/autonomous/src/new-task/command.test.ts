// The frontmatter keeps /autonomous:hit-and-loop the person's to start and limits what it runs
// without a prompt; the text carries the rules an agent follows before and after the one write to
// a tracker. This checks the wording, and that the helper calls it spells are ones `cli.ts`
// accepts; whether an agent follows it is shown by real sessions.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { main } from "./cli.ts";

const COMMAND = readFileSync(new URL("../../commands/hit-and-loop.md", import.meta.url), "utf8");
const TEXT = COMMAND.replaceAll(/\s+/g, " ");

/** The `key: value` lines between the `---` line that opens the file and the next one. */
const frontmatter = (markdown: string): Map<string, string> => {
    const lines = markdown.split("\n").map((line) => line.trimEnd());
    const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
    return new Map(
        lines.slice(1, Math.max(end, 1)).map((line) => {
            const colon = line.indexOf(":");
            return [line.slice(0, colon), line.slice(colon + 1).trim()];
        }),
    );
};

type Rule = [name: string, sentence: string];

const states = (...rules: Rule[]): void => {
    it.each(rules)("%s", (_name, sentence) => {
        expect(TEXT).toContain(sentence);
    });
};

describe("Only a person starts the command", () => {
    const fields = frontmatter(COMMAND);

    it("keeps the model from invoking it", () => {
        expect(fields.get("disable-model-invocation")).toBe("true");
    });

    it("pre-approves bun and the two skills it invokes, and nothing else", () => {
        expect(fields.get("allowed-tools")).toBe(
            "Bash(bun:*), Skill(autonomous:labelling-new-tasks), Skill(autonomous:labelling-new-tasks *), Skill(autonomous:loop), Skill(autonomous:loop *)",
        );
    });
});

describe("Flags and prompt", () => {
    states(
        [
            "reads the arguments first, never through a shell",
            "Do this first, with or without `--apply`, by reading: never paste the arguments into a shell command.",
        ],
        [
            "writes the reading once, before any tool call",
            "Your first output, before any tool call, is the reading, written once, in a few short lines:",
        ],
        [
            "gives each word before the prompt a verdict",
            "- each word before the prompt, as typed, with its verdict: an accepted flag, the value of the flag before it, or refused;",
        ],
        [
            "says where the prompt starts",
            "- the first word of the prompt, or that the prompt is missing;",
        ],
        [
            "creates only with an accepted `--apply`",
            "- creation if `--apply` is among the accepted flags, or else preview.",
        ],
        ["refuses in the reading's own message", "Then refuse in that same message, or go on."],
        [
            "starts the prompt at the first word that is no flag or value",
            "The prompt starts at the first word that is neither a flag nor a flag's value.",
        ],
        [
            "takes everything after it as prompt",
            "From there on everything is prompt, even a word that looks like a flag: an `--apply` there is text.",
        ],
        [
            "accepts the task loop's flags and values",
            "The flags are `--apply`, `--force`, `--json`, `--interval <minutes>`, an integer from 1 to 9007199254740991 in digits, and `--session-manager <rex|aoe>`.",
        ],
    );

    it("asks for the reading ahead of the first command", () => {
        const reading = TEXT.indexOf("Your first output, before any tool call,");
        expect(reading).toBeGreaterThan(-1);
        expect(reading).toBeLessThan(TEXT.indexOf("cli.ts"));
    });
});

describe("Input errors", () => {
    states(
        [
            "refuses a flag it does not accept, naming it",
            "Refuse, naming the flag, when a word before the prompt starts with `--` and is not one of these flags (`--task`, `--grills`, `--parallel` and `--interval=5` are not),",
        ],
        [
            "refuses a missing, invalid or repeated value",
            "when a value is missing or invalid, or when `--interval` or `--session-manager` is given twice.",
        ],
        [
            "refuses a value joined with an equals sign, as typed",
            "Judge each word as typed: `--interval=5` is refused, never read as `--interval 5`.",
        ],
        ["refuses an empty prompt", "Refuse when the prompt is empty, saying that it is missing."],
    );
});

describe("Settling the destination", () => {
    states(
        [
            "asks below the threshold or on a conflict",
            "Ask when your confidence is below `threshold` or when the evidence conflicts.",
        ],
        [
            "treats the directory as a hint",
            "The directory is only a hint, but a prompt that names another repository than the directory's is a conflict: ask which one.",
        ],
        ["offers only enabled trackers", "A destination is one of these, in an enabled source:"],
        [
            "takes no Beads repository label with a comma",
            "A repository label with a comma, which `bd` would split in two, is no destination.",
        ],
        [
            "refuses a comma label only when nothing else will do",
            "If the person named Beads or that label, or no other destination is left, refuse: name the folder and say that it must be renamed.",
        ],
        [
            "offers only the trackers where the repository resolves",
            "With several that nothing decides between, ask, offering only those.",
        ],
        // `/ws/my-app` ends in `app` too, and `check` passes it as a repository of its own.
        [
            "counts only candidates whose repository folder is exactly the settled one",
            "Those that pass and whose `repository`'s last path segment is exactly that folder name are the possible ones.",
        ],
        ["does not ask when one is possible", "With one, use it without a question."],
        [
            "says why when none is possible, with or without reasons",
            "With none, refuse with the `reasons`. If `check` gave no `reasons`, say that no enabled tracker has a destination for that repository.",
        ],
        [
            "refuses an unreadable list",
            "A list you cannot read is a refusal, unless the destination is settled without it.",
        ],
        [
            "uses the Linear CLI the task loop reads",
            "In every step use only the `linear` CLI for Linear: the task loop sees only the tasks it lists.",
        ],
    );

    it("the command offers no other Linear tool than the loop's CLI", () => {
        expect(TEXT).not.toContain("the session's Linear tool, such as");
        expect(TEXT).not.toContain("such as an MCP server, needs no file");
    });
});

describe("The destination resolves to one repository", () => {
    states(
        [
            "leaves the answer to the helper",
            "Whether it resolves is the answer of `check`, never your own comparison:",
        ],
        [
            "offers nothing else for a named destination that fails",
            "If it does not pass, refuse with its `reasons`, and offer no other.",
        ],
        [
            "checks everything before the create call",
            "Run `check` again, always, with everything the task will carry:",
        ],
        [
            "checks the full label list for Beads",
            "For Beads, `<destination>` is now the full label list, the scope, stage and autonomy included.",
        ],
        [
            "refuses any Beads label with a comma, naming it",
            "Refuse when any label of that list holds a comma, which `bd` would split in two, and name the label.",
        ],
        [
            "creates only after a pass",
            "Go on only with exit code 0. Refuse with its `reasons` on exit code 3.",
        ],
    );

    it("the command refuses any Beads label with a comma before it creates", () => {
        const step = TEXT.slice(TEXT.indexOf("### 4."), TEXT.indexOf("### 5."));
        expect(step).toMatch(/\bcomma\b/);
    });
});

describe("The team of a Linear task", () => {
    states([
        "asks which of several teams",
        "A Linear project with several teams: ask which, unless the prompt or the conversation names one.",
    ]);
});

describe("The stage is the person's choice", () => {
    states(
        [
            "never infers it",
            "The stage is the person's choice. Take it from the prompt only when the prompt says it.",
        ],
        [
            "asks the three options and suggests none",
            "Otherwise ask one question with exactly these three options, in this order, whatever the work looks like, and mark or suggest none:",
        ],
        [
            "lists the three options",
            "1. `grill-me` 2. `proposal` with `AFK` 3. `proposal` with `HITL`",
        ],
        [
            "asks only the autonomy of a proposal",
            "`proposal` without an autonomy asks only `AFK` or `HITL`.",
        ],
        [
            "asks the full question otherwise",
            "An autonomy without a stage, or any other stage, asks the full question.",
        ],
        ["gives grill-me no autonomy", "`grill-me` carries no autonomy label."],
    );
});

describe("Repository ready for the stage", () => {
    states(["gives the last check the stage", "--stage <grill-me|proposal>"]);
});

describe("Scope and bug mark", () => {
    states(
        [
            "settles them with the labelling skill",
            "Invoke the `autonomous:labelling-new-tasks` skill with the Skill tool",
        ],
        [
            "gives the skill the named labels",
            "The stage, the autonomy and, for Beads, the repository label are named labels,",
        ],
    );
});

describe("The machine accepts the scope", () => {
    states(
        ["gives the last check the scope", "--scope <work|personal>"],
        [
            "refuses an unreadable machine scope",
            "Exit code 3, or a `scopes` that holds `error`, is a refusal with the reason it gives.",
        ],
    );
});

describe("Nothing undecided is created", () => {
    states(
        [
            "ends a refusal with no task",
            "To **refuse** is to end the command with the reason, no task created",
        ],
        [
            "favours no option in a refusal",
            "A refusal over a missing choice names it and may list its options, all alike. The choice is the person's: recommend or favour none, even for a person who is unsure.",
        ],
        [
            "favours none in a later message either",
            "The same holds for every later message about the refused run.",
        ],
        [
            "asks only through AskUserQuestion",
            "Ask every question with AskUserQuestion, never in plain text.",
        ],
        [
            "refuses when a question cannot settle it",
            "When that tool is not available, the question is dismissed, or the answer does not settle it, refuse, naming what is missing.",
        ],
        [
            "refuses what the skill would leave undecided",
            "What the skill would leave undecided or for triage is a refusal that names it.",
        ],
        // Esc on a question ends the turn, and only the question's text and its option labels stay.
        [
            "says in the question itself what is missing without an answer",
            "End the text of every question of steps 1 to 3, not its header or an option, with one short sentence that says which is missing, the repository, tracker, team, stage or autonomy, such as `Without an answer, the stage is missing and no task is created.`",
        ],
        [
            "says it in each question of one call",
            "With several questions in one call, each carries its own.",
        ],
        [
            "says it in the questions the skill composes",
            "Its scope and bug questions also end by saying that without an answer the scope or the bug mark is missing and no task is created.",
        ],
    );
});

describe("Title and description", () => {
    states(
        ["writes both in English", "Write a title and a short description in English."],
        [
            "carries the context and invents nothing",
            "Bring in the context of the conversation that the prompt refers to, and invent no requirement.",
        ],
        [
            "ends with the original prompt",
            "End the description with the line `Original prompt:` and the prompt in a fenced code block, in its own language.",
        ],
        [
            "replaces secrets and machine details",
            "In the title and in the whole description, the prompt included, put a placeholder in place of any secret, absolute path or other detail of the machine.",
        ],
    );
});

describe("Creating the task", () => {
    states(
        [
            "creates one task with every label and the bug mark",
            "Create one task, in one call that carries every label and the bug mark.",
        ],
        [
            "asks no confirmation, looks for no duplicate and never splits",
            "Ask for no confirmation, look for no duplicates, and never split the prompt.",
        ],
        ["never adds no-loop", "Never add `no-loop`."],
        [
            "runs the create call alone, so no clean-up hides its result",
            "Run the create call as a command of its own, joined to no other,",
        ],
        [
            "quotes every value of a shell command",
            "In shell commands, put every value in single quotes, and write a single quote inside a value as `'\\''`.",
        ],
        [
            "gives the description through a file",
            "Write the description to a file there with the Write tool, and give its absolute path as `<file>`.",
        ],
        [
            "marks a bug in Linear",
            "- **Linear**, with one `--label` per label and `--label='bug'` for a bug.",
        ],
        [
            "creates a Linear task",
            "```bash linear issue create --no-input --yes --no-use-default-template --team='<key>' --project='<project id>' --title='<title>' --label='<name>' --description-file='<file>' ```",
        ],
        ["marks a bug in Beads", "- **Beads**, with `--type bug` for a bug."],
        [
            "creates a Beads task",
            "```bash bd -C '<directory>' create --silent --title='<title>' --labels='<name>,<name>' --body-file='<file>' ```",
        ],
        [
            "marks a bug in GitHub",
            "- **GitHub**, with one `--label` per label and `--type Bug` for a bug.",
        ],
        [
            "creates a GitHub task",
            "```bash gh issue create --repo='<owner/name>' --title='<title>' --label='<name>' --body-file='<file>' ```",
        ],
        [
            "gives the labelling helper the flag form it accepts",
            "the labelling skill's own take `--label '<name>'`, with a space.",
        ],
    );
});

describe("A label the tracker lacks", () => {
    states(
        [
            "reads the label names of a GitHub repository",
            "For GitHub, also read the repository's label names: ```bash gh label list --repo='<owner/name>' --limit=1001 --json name ```",
        ],
        [
            "refuses a scope, stage or autonomy label that is there only in another case",
            "Refuse when the task's scope, stage or autonomy label is there only in another case, such as `Proposal` for `proposal`:",
        ],
        [
            "names both spellings and the rename",
            "Name both spellings, and say that the label must be renamed by hand.",
        ],
        ["refuses unreadable label names", "A list you cannot read is a refusal too."],
        [
            "refuses a label list that is not whole",
            "With more than 1000 names the list is not whole: refuse.",
        ],
        [
            "does not retry without the label",
            "A label the tracker lacks is a refusal there, never a retry without it.",
        ],
        [
            "names the label and the bootstrap",
            "For a missing label, name the label and `/autonomous:run --bootstrap-labels`.",
        ],
        [
            "repeats only without the Bug type",
            "Only a GitHub repository without the issue type `Bug` gets another call: the same one without the type, once.",
        ],
    );
});

describe("Unclear creation errors", () => {
    states(
        [
            "refuses when nothing was created",
            "- **It clearly created nothing**, a call the person's permissions refuse included: refuse with the reason.",
        ],
        [
            "takes any other result as unclear",
            "- **Anything else is unclear**, such as a timeout or an output without an id.",
        ],
        ["looks for the task first", "Then look for the task before anything else,"],
        [
            "takes only a task of the settled destination",
            "The task is the one with the exact title, the original prompt at the end of its description and, for Beads, the settled repository label or, for Linear, the settled team.",
        ],
        ["does not choose between several matches", "More than one match is a failed look."],
        [
            "takes no match that lacks one of the task's labels, and creates no second",
            "A match that lacks one of the task's scope, stage or autonomy labels is a failed look, not a look that found none.",
        ],
        [
            "reads the labels of the GitHub issues",
            "`gh issue list --repo='<owner/name>' --state=all --limit=50 --json number,title,body,createdAt,url,labels`",
        ],
        [
            "does not trust a full page of GitHub issues",
            "If it returns 50 issues, all newer than `<time>`, without the task among them, the look failed.",
        ],
        ["goes on with a task it finds", "If you find it, go to step 6 with it."],
        [
            "looks once and creates nothing more",
            "Look once, and never make the create call again: the first one may still be stored.",
        ],
        [
            "ends saying the task may exist",
            "When the look fails or finds none, end the command, starting no loop, and say that the task may exist, with its title and destination.",
        ],
    );

    it("the command never repeats an unclear create call", () => {
        const unclear = TEXT.slice(
            TEXT.indexOf("**Anything else is unclear**"),
            TEXT.indexOf("### 6."),
        );
        expect(unclear).not.toContain("make the create call once more");
        expect(unclear).toMatch(/\bnever\b[^.:;]+\b(?:again|second|repeat)/i);
    });

    it("the command compares the destination of a task it finds", () => {
        const rule = /The task is the one with .*?\./.exec(TEXT)?.[0] ?? "";
        expect(rule).toMatch(/label|team|repository|destination/);
    });

    it("the command says what a full page of 50 means", () => {
        const look = TEXT.slice(TEXT.indexOf("Then look for the task"), TEXT.indexOf("### 6."));
        expect(look).toContain("--limit=50");
        expect(look.replace("--limit=50", "")).toMatch(/\b50\b|full page|truncat/);
    });
});

describe("Report of the created task", () => {
    states(
        ["ends the turn with the report", "Then end the turn with the report as its message:"],
        [
            "starts the loop in the next turn",
            "the report ends this turn and the loop starts in the next.",
        ],
        [
            "starts a cue that ends at once",
            "Start this cue in the background (Bash `run_in_background`), which ends at once: ```bash bun --version ```",
        ],
        ["shows the title and link", "- the task's title and link;"],
        [
            "shows the destination",
            "- its destination: the tracker, the project and team for Linear, and the repository;",
        ],
        ["shows the labels", "- its labels and bug mark,"],
        [
            "shows the exact loop command",
            "- `/autonomous:loop --apply <flags> --task <source>:<id>`, filled in,",
        ],
        ["shows a Beads id as the link", "show the id wherever this file says link."],
    );
});

describe("Hand-over to the task loop", () => {
    states(
        [
            "calls the loop through the Skill tool",
            "Call the Skill tool with `autonomous:loop` and the args `--apply <flags> --task <source>:<id>`.",
        ],
        [
            "says nothing when the cue ends",
            "When the cue ends, write nothing and show nothing of its output.",
        ],
        [
            "follows the loop's file when the tool cannot run it",
            "If the tool cannot run it, follow the steps of `${CLAUDE_PLUGIN_ROOT}/commands/loop.md` with those arguments.",
        ],
        ["follows it to its end", "Either way follow that command to its end:"],
        [
            "adds no text once the loop runs",
            "Once the task loop has started, its rules govern every message: add no text of your own.",
        ],
    );
});

describe("A loop that does not start", () => {
    states(
        ["keeps the task", "leave the task as it is, and never delete it or create it again."],
        [
            "ends with the link and the command",
            "End with a last message that holds the task's link and the filled-in loop command of the report.",
        ],
    );
});

describe("Preview without --apply", () => {
    states(
        [
            "creates, starts and asks nothing",
            "Create nothing, start nothing, write no file and ask nothing, neither with a tool nor in the text.",
        ],
        ["runs only read-only commands", "Go through steps 1 to 4 with read-only commands,"],
        [
            "runs no create-side mode of the skill",
            "In step 3 run only the skill's `prepare` and `decide`.",
        ],
        ["shows the draft", "- the draft title and description;"],
        [
            "shows the destination and labels",
            "- the destination and the labels, as far as they are settled;",
        ],
        ["shows the questions", "- each question the command would ask, with its options;"],
        [
            "shows the refusals",
            "- each refusal already known: that the command would refuse, and why;",
        ],
        ["leaves the id open", "with `<id>` left as a placeholder,"],
    );
});

const CALL = /bun "\$\{CLAUDE_PLUGIN_ROOT\}\/src\/new-task\/cli\.ts" (.*?) ```/g;
const DESTINATION = /`(--\w+)='<[^>]+>'`(?: per label)? for (\w+)/g;
const CALLS = Array.from(TEXT.matchAll(CALL), (match) => match[1] ?? "");
const DESTINATIONS = new Map(
    Array.from(TEXT.matchAll(DESTINATION), (match) => [
        (match[2] ?? "").toLowerCase(),
        match[1] ?? "",
    ]),
);

/** One command line per choice of every `<a|b>` the text offers. */
const expand = (call: string): string[] => {
    const [placeholder, choices] = /<([\w-]+(?:\|[\w-]+)+)>/.exec(call) ?? [];
    return placeholder === undefined || choices === undefined
        ? [call]
        : choices.split("|").flatMap((value) => expand(call.replace(placeholder, () => value)));
};

const silent = (): void => undefined;

// With no configuration to read, a call that parses is refused (3), and one that does not is a
// usage error (1).
const exitCode = async (call: string): Promise<number> => {
    const source = /--source (\w+)/.exec(call)?.[1] ?? "";
    const destination = `${DESTINATIONS.get(source)}=x`;
    const line = call.replace("<destination>", () => destination);
    return main(line.split(" ", Number.MAX_SAFE_INTEGER), {
        env: {},
        readConfig: () => {
            throw new Error("no configuration");
        },
        chezmoi: async () => Promise.resolve({ ok: false, error: "not run" }),
        stdout: silent,
        stderr: silent,
    });
};

describe("The helper calls the text spells", () => {
    it("spells facts once and check twice", () => {
        expect(CALLS.map((call) => call.split(" ", 1)[0])).toStrictEqual([
            "facts",
            "check",
            "check",
        ]);
    });

    it("uses only modes, flags and values that cli.ts accepts", async () => {
        const codes = await Promise.all(
            CALLS.flatMap((call) => expand(call)).map(async (call) => [call, await exitCode(call)]),
        );

        expect(codes.filter(([, code]) => code !== 3)).toStrictEqual([]);
    });
});
