# Contributing to OASPress

Thank you for your interest in improving OASPress — a framework-agnostic documentation site framework that turns markdown and a single `oaspress.config.ts` into static HTML / CSS with a native Web Components shell and a zero-framework client runtime.

Contributions of every size are welcome: a one-line docs fix, a carefully reported bug, a well-argued feature idea, or a new plugin are all equally valuable.

## Ways to contribute

### Report a bug

Open a [bug report](https://github.com/openappsys/oaspress/issues/new?template=bug_report.yml) with:

- your OASPress, Node.js, and pnpm versions;
- minimal reproduction steps;
- expected vs. actual behavior;
- a link to a minimal reproduction repository, if possible.

Please search existing issues first and avoid reporting security vulnerabilities through public issues (see [SECURITY.md](SECURITY.md)).

### Suggest a feature

Open a [feature request](https://github.com/openappsys/oaspress/issues/new?template=feature_request.yml). Describe the problem or use case first — the clearest requests explain what you are trying to build, not only the API you would like. Config sketches are welcome but optional.

### Improve documentation

The documentation site is served at [oaspress.dev](https://oaspress.dev) and its source lives in this repository (`docs/` is the example site that doubles as the docs). Docs are maintained in three languages — Chinese (default), English, and Arabic — so please update all three when a change affects user-visible behavior.

### Contribute plugins

Official plugins live under `packages/` (`oaspress-plugin-mermaid`, `oaspress-plugin-katex`) as workspace packages sharing the framework's version line. Plugins implement the single `OaspressPlugin` contract and plug into the `plugins` array in `oaspress.config.ts` — the same contract covers content hooks (`markdownIt`, `clientScripts`, `head`, `pageHead`, `publicAssets`) and lifecycle hooks (`transformHead`, `transformHtml`, `buildEnd`). See the docs site for the plugin guide. If you are considering a larger extension, open a feature request first so the contract stays coherent.

## Development setup

Requirements: Node.js `^22.18.0 || ^24.0.0 || >=26.0.0` and pnpm >= 12 (the repository pins `packageManager`).

```bash
pnpm install

# Build the framework package (the CLI entry ends up at packages/oaspress/dist/cli.js)
pnpm --filter oaspress build

# Unit tests (pure-function tests under tests/unit/)
pnpm vitest run

# Type checking across all workspace packages
pnpm typecheck

# Build the example documentation site through the freshly built CLI
cd docs && node ../packages/oaspress/dist/cli.js build && cd ..

# End-to-end tests (Playwright; the config builds and previews the example site automatically)
npx playwright test
```

Unit tests live in `tests/unit/` and need no build artifacts. End-to-end tests live in `tests/e2e/` and can be filtered, e.g. `npx playwright test tests/e2e/a11y-check`. For iterating on the example site, `pnpm dev` builds the framework and starts the dev server on port 4180.

## Commit and pull request conventions

Commit messages follow the conventional-commit prefixes used throughout the repository history: `feat`, `fix`, `docs`, `test`, `ci`, `chore`, usually with a scope, e.g. `feat(oaspress): ...`. Keep one logical change per pull request, and describe what the change does for users rather than how it was built.

Before submitting, self-check your diff:

- no references to other software projects or products by name anywhere — commit messages, code comments, and docs describe features neutrally by what they do;
- all contributed code, text, and assets are original work.

For user-visible changes, add an entry under the `## [未发布]` (unreleased) section of `CHANGELOG.md`. The [pull request template](.github/PULL_REQUEST_TEMPLATE.md) walks through the full checklist.

## License

OASPress is dual-licensed under the MIT License and the Apache License 2.0, at your option — see [`LICENSE`](LICENSE), [`LICENSE-MIT`](LICENSE-MIT), and [`LICENSE-APACHE`](LICENSE-APACHE) (SPDX: `MIT OR Apache-2.0`). By contributing, you agree that your contributions are made available under the same dual license.

**Copyright**: each contributor retains the copyright to their own contributions; there is no copyright assignment and no CLA. This is the default arrangement of most open-source projects without a CLA — the project license grants everyone (including the maintainers) broad usage rights, while authorship stays with the author. If your employer claims rights to your contributions, make sure you are authorized to contribute before opening a pull request.
