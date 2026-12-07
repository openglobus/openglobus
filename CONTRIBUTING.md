# Contributing to OpenGlobus

Thank you for contributing to OpenGlobus.

## Development Setup

1. Fork and clone the repository.
2. Install dependencies:

```sh
npm install
```

3. Run checks locally before opening a PR:

```sh
npm run lint
npm run test
npm run build
```

Useful commands:

- `npm run dev` - watch and build development bundle into `lib/`
- `npm run serve` - run local web server
- `npm run dev_serve` - run watcher and server in parallel
- `npm run docs` - generate API docs in `docs/`
- `npm run format` - apply formatting via Prettier

Style references:

- `STYLEGUIDE.md`
- `.editorconfig`
- `.prettierrc.js`
- `eslint.config.mjs`

## Branch and Commit Naming

- Branch names should follow:
    - `feature/<issue_id>_<short_name>`
    - `bugfix/<issue_id>_<short_name>`
- Include issue reference in commits and PR description (for example, `#123`).

## Pull Requests

- Keep PRs focused and minimal.
- Link the related issue in the PR.
- Ensure all CI checks are green.
- Fill out the PR template checklist.

Local validation checklist:

- [ ] `npm run lint`
- [ ] `npm run test`
- [ ] `npm run format`
- [ ] `npm run build`

## Extensions

The `extensions/` folder of this repository holds only examples of the extension mechanism. Pull requests that add new extensions here are not accepted.

To make your own extension:

1. Create a repository from [openglobus/extension-template](https://github.com/openglobus/extension-template).
2. Publish it to npm with the `openglobus-extension` keyword and `@openglobus/og` in `peerDependencies`.
3. Add it to [openglobus/extensions-catalog](https://github.com/openglobus/extensions-catalog), then it appears on the extensions page.

The extension stays in your repository, you maintain and release it. Official extensions are maintained by the OpenGlobus team, the maintainers decide which extensions are official.

## Reporting Bugs

Use GitHub Issues and include:

- OpenGlobus version
- environment details (browser/OS/tooling)
- minimal reproduction steps
- expected vs actual behavior

## Improving Documentation

Documentation contributions are welcome:

- update README or examples when behavior changes
- improve API docs comments in source code
- run `npm run docs` to verify generated documentation
