import eslint from "@eslint/js";
import prettierConfig from "eslint-config-prettier/flat";
import perfectionist from "eslint-plugin-perfectionist";
import regexpPlugin from "eslint-plugin-regexp";
import pluginTsdoc from "eslint-plugin-tsdoc";
import unicorn from "eslint-plugin-unicorn";
import pluginYml from "eslint-plugin-yml";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const CODE = "{ts,tsx,mts,cts,js,jsx,mjs,cjs}";

const TEST_FILES = [
    `**/*.{test,spec,integration,integration-platform,browser,harness,mock,stories,test-d,spike}.${CODE}`,
    `**/{__tests__,__spikes__,mock,mocks,test,tests,e2e,testing,fixtures}/**/*.${CODE}`,
    `**/vitest-*setup*.${CODE}`,
    `**/*-fixtures.${CODE}`,
];

export default defineConfig(
    {
        ignores: [
            "node_modules/**",
            "coverage/**",
            // Agent scaffolding, not source. Mirrored in 4 sibling configs; see AGENTS.md.
            "openspec/**",
            ".agents/**",
            ".claude/**",
            ".junie/**",
            ".opencode/**",
            ".pi/**",
            ".agent/**",
            ".amazonq/**",
            ".codex/**",
            ".cursor/**",
            ".gemini/**",
            ".github/agents/**",
            ".github/prompts/**",
            ".github/skills/**",
            ".github/copilot-instructions.md",
            "**/CHANGELOG.md",
            // Vendored Claude Code mod API declarations, third-party code pinned to
            // the tested Claude Code version (stonks design D17).
            "plugins/stonks/mod/types/claude-code.d.ts",
            // Written by Claude Code beside a plugin manifest on every load; git-ignored.
            "plugins/*/.claude-plugin/types/**",
        ],
    },
    {
        files: [tseslint.globs.jsts],
        extends: [
            eslint.configs.recommended,
            tseslint.configs.strictTypeChecked,
            tseslint.configs.stylisticTypeChecked,
            regexpPlugin.configs["flat/recommended"],
            unicorn.configs.recommended,
        ],
        // Type-aware linting reaches the root config files too: tsconfig's
        // `include` (`.ts`, `.tsx`, `.mts`, `.cts`) has no exclusions.
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        plugins: { perfectionist },
        rules: {
            "array-callback-return": "error",
            "arrow-body-style": "error",
            "default-case": "error",
            "default-case-last": "error",
            eqeqeq: "error",
            "func-names": ["error", "as-needed"],
            "id-denylist": ["error", "e", "cb", "callback", "fn", "aux", "temp"],
            "id-length": [
                "error",
                {
                    min: 3,
                    max: 40,
                    properties: "never",
                    exceptions: [
                        "i",
                        "j",
                        "k",
                        "x",
                        "y",
                        "a",
                        "b",
                        "t",
                        "z",
                        "_",

                        "id",
                        "Id",
                        "ID",
                        "it",
                        "to",
                        "at",
                        "in",
                        "of",
                        "on",
                        "ok",
                        "ms",
                        "vm",
                        "ui",
                        "io",
                        "db",
                        "qa",
                    ],
                },
            ],
            "max-classes-per-file": ["error", { max: 8 }],
            "max-depth": "error",
            "max-lines": ["error", { max: 650 }],
            "max-lines-per-function": ["error", { max: 700 }],
            "max-nested-callbacks": ["error", { max: 4 }],
            "max-params": ["error", { max: 10 }],
            "no-alert": "error",
            "no-array-constructor": "error",
            // Revisit when a slow loop shows up.
            "no-await-in-loop": "off",
            "no-bitwise": "error",
            "no-caller": "error",
            "no-constant-binary-expression": ["error", { checkRelationalComparisons: true }],
            "no-constructor-return": "error",
            "no-else-return": "error",
            "no-eq-null": "error",
            "no-eval": "error",
            "no-extra-bind": "error",
            "no-implicit-coercion": ["error", { boolean: false }],
            "no-iterator": "error",
            "no-lonely-if": "error",
            "no-loop-func": "error",
            "no-multi-assign": "error",
            "no-multi-str": "error",
            "no-negated-condition": "error",
            "no-nested-ternary": "error",
            "no-new-wrappers": "error",
            "no-plusplus": ["error", { allowForLoopAfterthoughts: true }],
            "no-return-assign": "error",
            "no-script-url": "error",
            "no-self-compare": "error",
            "no-unassigned-vars": "error",
            // Revisit when it understands callbacks.
            "no-unmodified-loop-condition": "off",
            "no-unneeded-ternary": "error",
            "no-unreachable-loop": "error",
            "no-useless-assignment": "error",
            "no-useless-call": "error",
            "no-useless-concat": "error",
            "no-useless-return": "error",
            "prefer-arrow-callback": "error",
            "prefer-exponentiation-operator": "error",
            "prefer-object-has-own": "error",
            "prefer-object-spread": "error",
            "prefer-promise-reject-errors": "error",
            "prefer-regex-literals": "error",
            "prefer-template": "error",
            "preserve-caught-error": "error",

            "@typescript-eslint/ban-ts-comment": [
                "error",
                { "ts-expect-error": "allow-with-description" },
            ],
            "@typescript-eslint/consistent-type-exports": "error",
            "@typescript-eslint/consistent-type-imports": "error",
            "@typescript-eslint/default-param-last": "error",
            "@typescript-eslint/dot-notation": [
                "error",
                { allowIndexSignaturePropertyAccess: true },
            ],
            "@typescript-eslint/explicit-function-return-type": "error",
            "@typescript-eslint/method-signature-style": ["error", "property"],
            "@typescript-eslint/no-import-type-side-effects": "error",
            "@typescript-eslint/no-invalid-void-type": ["error", { allowAsThisParameter: true }],
            "@typescript-eslint/no-magic-numbers": [
                "error",
                {
                    ignore: [-1, 0, 1],
                    enforceConst: true,
                    ignoreArrayIndexes: true,
                    ignoreEnums: true,
                    ignoreNumericLiteralTypes: true,
                    ignoreReadonlyClassProperties: true,
                    ignoreTypeIndexes: false,
                    ignoreDefaultValues: false,
                    ignoreClassFieldInitialValues: false,
                },
            ],
            "@typescript-eslint/no-shadow": "error",
            "@typescript-eslint/no-unused-expressions": ["error", { allowTernary: true }],
            "@typescript-eslint/no-unused-vars": [
                "error",
                {
                    enableAutofixRemoval: { imports: true },
                    argsIgnorePattern: "^_",
                    varsIgnorePattern: "^_",
                    caughtErrorsIgnorePattern: "^_",
                },
            ],
            "@typescript-eslint/no-use-before-define": "error",
            "@typescript-eslint/no-useless-empty-export": "error",
            // Revisit when source files may use `!`.
            "@typescript-eslint/non-nullable-type-assertion-style": "off",
            "@typescript-eslint/promise-function-async": "error",
            "@typescript-eslint/require-array-sort-compare": "error",
            "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
            "@typescript-eslint/strict-void-return": "error",
            "@typescript-eslint/switch-exhaustiveness-check": "error",

            "perfectionist/sort-exports": "error",
            "perfectionist/sort-named-exports": [
                "error",
                { groups: ["value-export", "type-export"] },
            ],
            "perfectionist/sort-named-imports": [
                "error",
                { groups: ["value-import", "type-import"] },
            ],

            "regexp/confusing-quantifier": "error",
            "regexp/no-empty-alternative": "error",
            "regexp/no-lazy-ends": "error",
            "regexp/no-potentially-useless-backreference": "error",
            "regexp/no-useless-flag": "error",
            "regexp/optimal-lookaround-quantifier": "error",

            "unicorn/comment-content": [
                "error",
                { checkUniformCase: false, ignore: [String.raw`\bapplications?\b`] },
            ],
            // Revisit when `arrow-body-style` is dropped.
            "unicorn/consistent-arrow-return-style": "off",
            // Revisit when we want `is` or `has` in every name.
            "unicorn/consistent-boolean-name": "off",
            "unicorn/consistent-class-member-order": [
                "error",
                {
                    order: [
                        "static-field",
                        "static-block",
                        "static-method",
                        "private-field",
                        "public-field",
                        "constructor",
                        "public-method",
                        "private-method",
                    ],
                },
            ],
            "unicorn/consistent-destructuring": "error",
            "unicorn/consistent-function-style": "error",
            "unicorn/custom-error-definition": "error",
            // Revisit when we drop `eslint-config-prettier`.
            "unicorn/empty-brace-spaces": "off",
            "unicorn/filename-case": "error",
            "unicorn/id-match": "error",
            // Revisit when we want one style for optional loop sources.
            "unicorn/iteration-fallback-style": "off",
            "unicorn/name-replacements": [
                "error",
                {
                    replacements: {
                        acc: { accumulator: false },
                        arg: { argument: false },
                        args: { arguments: false },
                        ctx: { context: false },
                        doc: { document: false, documentation: false },
                        docs: { documents: false },
                        env: { environment: false },
                        envs: { environments: false },
                        err: { error: false },
                        fn: { function: false },
                        func: { function: false },
                        i: { index: false },
                        param: { parameter: false },
                        params: { parameters: false },
                        prod: { production: false },
                        prop: { property: false },
                        props: { properties: false },
                        ref: { reference: false },
                        src: { source: false },
                    },
                },
            ],
            "unicorn/no-array-front-mutation": "error",
            // Revisit when oxfmt re-indents comments without asterisks.
            "unicorn/no-asterisk-prefix-in-documentation-comments": "off",
            "unicorn/no-async-promise-finally": "error",
            "unicorn/no-barrel-files": "error",
            "unicorn/no-caught-error-message-rewrite": "error",
            "unicorn/no-invalid-file-input-accept": "error",
            "unicorn/no-keyword-prefix": [
                "error",
                { disallowedPrefixes: ["new"], checkProperties: false },
            ],
            // Revisit when its fix respects separate sentences.
            "unicorn/no-manually-wrapped-comments": "off",
            "unicorn/no-missing-local-resource": "error",
            // Revisit when oxfmt keeps the parentheses.
            "unicorn/no-nested-ternary": "off",
            // Revisit when our APIs stop using `null`.
            "unicorn/no-null": "off",
            "unicorn/no-repeated-call-wrappers": "error",
            "unicorn/no-two-element-array-literal-loop": "error",
            "unicorn/no-unnecessary-default-arguments": "error",
            "unicorn/no-unreadable-new-expression": "error",
            "unicorn/no-unsafe-dom-html": "error",
            "unicorn/no-unused-properties": "error",
            "unicorn/no-useless-undefined": ["error", { checkArrowFunctionBody: false }],
            // Revisit when oxfmt lets us choose.
            "unicorn/number-literal-case": "off",
            "unicorn/prefer-dispose": "error",
            "unicorn/prefer-error-is-error": "error",
            "unicorn/prefer-export-from": ["error", { checkUsedVariables: false }],
            // Revisit when Node has `Map#getOrInsertComputed()`.
            "unicorn/prefer-get-or-insert-computed": "off",
            "unicorn/prefer-import-meta-properties": "error",
            // Revisit when TypeScript includes it.
            "unicorn/prefer-iterator-concat": "off",
            // Revisit when Node has `Iterator.zip()`.
            "unicorn/prefer-iterator-zip": "off",
            "unicorn/prefer-json-import": "error",
            "unicorn/prefer-regexp-escape": "error",
            "unicorn/prefer-short-arrow-method": "error",
            // Revisit when Node has `Temporal`.
            "unicorn/prefer-temporal": "off",
            // Revisit when Node has `Uint8Array#toBase64()`.
            "unicorn/prefer-uint8array-base64": "off",
            // Revisit when Node has `Uint8Array#toHex()`.
            "unicorn/prefer-uint8array-hex": "off",
            // Revisit when it reads types.
            "unicorn/require-array-sort-compare": "off",
            "unicorn/require-post-message-target-origin": "error",
            "unicorn/single-line-block-comment-style": ["error", "single-line"],
            "unicorn/string-content": "error",
            // Revisit when we drop `eslint-config-prettier`.
            "unicorn/template-indent": "off",
            "unicorn/try-complexity": "error",
        },
    },
    {
        files: [tseslint.globs.ts],
        plugins: { tsdoc: pluginTsdoc },
        rules: { "tsdoc/syntax": "error" },
    },
    prettierConfig,
    {
        files: TEST_FILES,
        rules: {
            "max-lines": "off",
            "max-nested-callbacks": "off",
            "@typescript-eslint/no-magic-numbers": "off",
            "@typescript-eslint/no-non-null-assertion": "off",
            "@typescript-eslint/non-nullable-type-assertion-style": "error",
            "@typescript-eslint/unbound-method": "off",
            "unicorn/max-nested-calls": "off",
            "unicorn/no-global-object-property-assignment": "off",
            "unicorn/no-top-level-assignment-in-function": "off",
            "unicorn/no-unnecessary-default-arguments": "off",
            "unicorn/no-unused-properties": "off",
            // Revisit when it lets an async function return a promise.
            "unicorn/no-useless-promise-resolve-reject": "off",
            "unicorn/prefer-dom-node-html-methods": "off",
            "unicorn/require-css-escape": "off",
        },
    },
    {
        files: [`**/scripts/**/*.${CODE}`],
        rules: {
            "unicorn/no-process-exit": "off",
            "unicorn/prefer-module": "off",
        },
    },
    {
        files: [
            `{packages,apps}/*/{index,client,server,testing,react,node,browser}.${CODE}`,
            `{packages,apps}/*/src/{index,client,server,testing,react,node,browser}.${CODE}`,
            `**/src/app/**/*.${CODE}`,
        ],
        rules: { "unicorn/no-barrel-files": "off" },
    },
    // .js, .jsx, .mjs and .cjs are outside the TypeScript project; type-checked rules
    // would trip the parser rather than lint them.
    {
        files: [tseslint.globs.js],
        extends: [tseslint.configs.disableTypeChecked],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
        rules: {
            "dot-notation": "error",
            "no-var": "error",
            "prefer-const": "error",
            "prefer-rest-params": "error",
            "prefer-spread": "error",
            "@typescript-eslint/explicit-function-return-type": "off",
        },
    },
    {
        files: ["**/*.cjs"],
        rules: { "@typescript-eslint/no-require-imports": "off" },
    },
    // Re-arms what flat/prettier disables but oxfmt does not check. The block-style and
    // colon-indicator rules stay off: they fight oxfmt.
    // Revisit on eslint-plugin-yml upgrades: block-style can return with yml/indent once
    // its fix stops rewriting `|2` block scalars (broken in 3.9.0).
    {
        extends: [pluginYml.configs["flat/standard"], pluginYml.configs["flat/prettier"]],
        rules: {
            "yml/block-mapping": "off",
            "yml/block-sequence": "off",
            "yml/file-extension": ["error", { extension: "yml" }],
            "yml/no-boolean-key": "error",
            "yml/no-multiple-empty-lines": "error",
            "yml/no-trailing-spaces": "error",
            "yml/no-trailing-zeros": "error",
        },
    },
    // `claude plugin eval` discovers cases as `<eval dir>/**/case.yaml` (see
    // `claude plugin eval --help`); a `.yml` name would not be picked up.
    {
        files: ["plugins/*/evals/**/case.yaml"],
        rules: {
            "yml/file-extension": "off",
        },
    },
);
