# Security Policy

## Supported versions

OASPress is pre-1.0. Security fixes target the latest release of the current `0.x` line; older releases are not patched, and the `0.x` line makes no backward-stability promises (breaking changes are documented in the changelog).

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1   | No        |

## Reporting a vulnerability

Please do **not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Use one of these private channels:

1. **Email** [security@oaspress.dev](mailto:security@oaspress.dev). Please include:
   - the affected version (`oaspress --version`, or the version in your `package.json`);
   - a minimal reproduction — steps or a link to a repository isolating the issue;
   - expected vs. actual behavior;
   - your assessment of the impact, if you have one.
2. **GitHub private vulnerability reporting**: [report an advisory](https://github.com/openappsys/oaspress/security/advisories/new).

We aim to acknowledge new reports within 48 hours and to keep you informed as triage and fixes progress. This is a best-effort response target for a community-maintained project, not a guaranteed service level — no fix timelines are promised. Please test only against sites and content you own or operate, and allow a reasonable time for a fix before publishing technical details (we are happy to credit you, unless you prefer to stay anonymous).

## Scope

Of particular interest:

- **Generated-site XSS surface** — OASPress renders markdown into static HTML at build time. Escaping or sanitization weaknesses anywhere in that pipeline can become stored XSS in every generated page, including: embedded HTML in markdown, frontmatter values propagated into templates and `<head>` tags, code-block and demo-block rendering, the page-script `src` rewriting, search result keyword highlighting, and the image preview enhancement.
- **Supply chain** — dependencies of the CLI and build pipeline, and the published npm packages themselves (including any install scripts).

Not in scope: vulnerabilities in third-party plugins or themes not maintained in this repository, and issues in the static hosting environment serving the output.
