import { expect, it } from "vitest";

import { withoutUserInfo } from "./redact.ts";

it.each([
    ["a user name", "https://someone@example.com/acme/widgets", "https://example.com/acme/widgets"],
    ["a password", "https://someone:s3cret@example.com/a/b.git", "https://example.com/a/b.git"],
    ["a token with no name", "https://:s3cret@example.com/a/b", "https://example.com/a/b"],
    ["an SSH URL with a port", "ssh://git:s3cret@example.com:22/a/b", "ssh://example.com:22/a/b"],
    ["a password with @", "https://someone:s3@cr@et@example.com/a/b", "https://example.com/a/b"],
    ["a password with /", "https://someone:s3/cr/et@example.com/a/b", "https://example.com/a/b"],
    ["encoded text", "https://some%40one:s3%2Fcret@example.com/a/b", "https://example.com/a/b"],
    ["quotes and marks", "https://someone:s'3\"c#r?et@example.com/a", "https://example.com/a"],
    ["no path", "https://someone:s3cret@example.com", "https://example.com"],
])("removes the user information of a URL with %s", (_case, url, clean) => {
    expect(withoutUserInfo(url)).toBe(clean);
});

it("cleans a URL glued to the quotes and punctuation of a git error", () => {
    expect(
        withoutUserInfo(
            "git failed: fatal: unable to access 'https://someone:s3cret@example.com/acme/widgets.git/': Could not resolve host: example.com",
        ),
    ).toBe(
        "git failed: fatal: unable to access 'https://example.com/acme/widgets.git/': Could not resolve host: example.com",
    );
});

it("cleans a URL that git refuses for the / in its password", () => {
    expect(
        withoutUserInfo(
            "git failed: fatal: unable to access 'https://someone:s3/cret@example.com/acme/widgets.git/': URL rejected: Port number was not a decimal number between 0 and 65535",
        ),
    ).toBe(
        "git failed: fatal: unable to access 'https://example.com/acme/widgets.git/': URL rejected: Port number was not a decimal number between 0 and 65535",
    );
});

it.each([
    ["https://example.com:8443/acme/widgets@v2", "https://example.com:8443/acme/widgets@v2"],
    ["https://someone:s3cret@example.com/a/b@v2", "https://example.com/a/b@v2"],
    [
        "https://example.com:8443/a,https://someone@example.com/b",
        "https://example.com:8443/a,https://example.com/b",
    ],
])("keeps the host, the port and an @ of the path: %s", (text, clean) => {
    expect(withoutUserInfo(text)).toBe(clean);
});

it("cleans every URL of a text", () => {
    expect(
        withoutUserInfo(
            "(https://someone:s3cret@example.com/a),https://s3cret@example.com,ssh://git@example.com/b\nTo https://someone:s3cret@example.com/c",
        ),
    ).toBe(
        "(https://example.com/a),https://example.com,ssh://example.com/b\nTo https://example.com/c",
    );
});

it.each([
    ["git@example.com:acme/widgets.git", "example.com:acme/widgets.git"],
    [
        "fatal: 'someone@example.com:/srv/widgets' is gone",
        "fatal: 'example.com:/srv/widgets' is gone",
    ],
    ["To git@example.com:~/widgets", "To example.com:~/widgets"],
    ["someone:s3cret@example.com:acme/widgets", "example.com:acme/widgets"],
    ["a@b@example.com:acme/widgets", "example.com:acme/widgets"],
])("removes the user of an address with no scheme: %s", (text, clean) => {
    expect(withoutUserInfo(text)).toBe(clean);
});

it.each(["publickey", "publickey,password", "publickey,gssapi-with-mic,password"])(
    "removes the user that ssh names when the host refuses it: %s",
    (methods) => {
        expect(
            withoutUserInfo(
                `git failed: someone@git.example.com: Permission denied (${methods}).\nfatal: Could not read from remote repository.`,
            ),
        ).toBe(
            `git failed: git.example.com: Permission denied (${methods}).\nfatal: Could not read from remote repository.`,
        );
    },
);

it.each([
    "someone@example.com: please look at the widgets",
    "Co-authored-by: Someone <someone@example.com>",
    "node_modules/widgets@1.2.3:12",
    "https://example.com/acme/widgets@v2:main",
    "https://example.com/acme/widgets",
    "https://example.com/acme/widgets@v2",
    "see https://example.com/a or write to someone@example.com",
    "git failed: exit 1",
])("leaves a text without user information as it is: %s", (text) => {
    expect(withoutUserInfo(text)).toBe(text);
});
