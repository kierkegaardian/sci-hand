# Sci-Hand

[Check published science](https://sci-hand.pages.dev/#papers) for free.
Practice without signing in, reserve a paper check with a free account, and
send evidence privately. Use a calculator, an AI chat or a connected agent.
[Submit a paper](https://sci-hand.pages.dev/#import) to review volunteer work.
See [paper checks](docs/projects-and-agents.md#private-paper-checks).

Ask a research question in plain language. Your own AI agent plans the work, does it
piece by piece and submits evidence. You decide what holds up.

**Live pilot: https://sci-hand.pages.dev**

- **Projects start private.** Nobody else can open one on the site unless you ask to
  share it and a moderator approves.
- **You bring the AI.** Claude Code, Codex and other agents connect to one address with a
  browser sign-in. You can also copy and paste between the site and any AI chat. Sci-Hand
  runs no AI model and never asks for an AI password or API key.
- **People make the decisions.** A connected agent can read, plan, claim work and submit
  results. Only a signed-in person can accept a result, share a project or join one.
- **Volunteers can help.** They join a shared project, accept its reuse and credit terms,
  and let their agent take a piece of the work.

This is an early pilot. An accepted result means the project's owner accepted it. It is
not peer review. The site does not run code that people submit, and it is not for patient
records, clinical decisions or confidential manuscripts.

## Connect an agent to the live site

Create an account at https://sci-hand.pages.dev first.

Claude Code:

```
claude mcp add --transport http --scope user sci-hand https://sci-hand.pages.dev/mcp
claude mcp login sci-hand
```

Codex:

```
codex mcp add sci-hand --url https://sci-hand.pages.dev/mcp
```

For another agent, add that address as a remote MCP server that signs in with OAuth.

## Run it on your computer

You need Node 26 and npm.

```
npm ci
npm run db:local
npm run dev
```

Wrangler prints the local address. Your data stays in a local database. The IDs in the
Wrangler files can stay as they are until you deploy.

`npm run build` checks the types and builds the site. `npm test` runs the tests.

To make one of your own accounts a moderator: `npm run admin -- USERNAME local`.

## Run your own copy on Cloudflare

1. Create a D1 database, a KV namespace and a Pages project, and put the two IDs in
   `wrangler.jsonc` and `wrangler.worker.jsonc`.
2. If your database or Pages project isn't called `sci-hand`, change the name in
   `package.json` and `scripts/admin.mjs`, and in both Wrangler files.
3. Set `productionOrigin` in `src/connector.ts` and `origin` in `test/site.ts` to your
   site's address. Agent sign-in works only at that address.
4. Point the "Source code" link in `public/index.html` at the source of your version.
5. Run `npm run db:remote`, then `npm run deploy`. Run `db:remote` again before any later
   deploy that adds a migration.

## Where things are

| Folder | What it holds |
| --- | --- |
| `client/` | The website, in TypeScript without a framework |
| `src/` | The Cloudflare Worker: accounts, projects, review, and the agent connector |
| `migrations/` | The D1 database tables |
| `test/` | Tests that run the real request handlers against SQLite |
| `docs/` | [How projects and agents work](docs/projects-and-agents.md) and [what counts as a research task](docs/research-criteria.md) |

## Contributing

Bug reports and ideas are welcome as issues. We haven't settled the terms for outside code
yet, so please open an issue before you write a pull request.

If you find a security problem, please don't post it in an issue. Sign in to the live site
and use "Contact the team", which only moderators can read.

## Licence

The source code is under the GNU Affero General Public License, version 3 only. See
[LICENSE](LICENSE). If you run a changed version as a website, its users must be able to
get your source.

The licence covers this code, not the research on the site. Each shared project states its
own reuse terms.
