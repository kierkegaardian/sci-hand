# Projects and connected agents

Added 2026-12-28. Someone asks a question, their own agent plans and does the work,
and the person accepts or returns each result.

## Rules the server enforces

| Action | Signed-in person | Connected agent |
| --- | --- | --- |
| Start a private project, read own projects, save a plan with its title and field | Yes | Yes |
| Claim, release and submit pieces (own or joined projects) | Yes | Yes |
| Take back a piece a volunteer holds | Owner only | No |
| Accept, send back or reject a result; reopen an accepted one | Owner only | No |
| Edit the question or background; share, make private again, delete | Owner only | No |
| Join a shared project and accept its terms | Yes | No |
| Approve or withdraw a shared project | Moderator only | No |

- A new project is private. Others, moderators included, get the same "not found" as
  for a project that does not exist.
- A plan can be replaced until work starts on it, then only extended. It is fixed
  while the project is proposed or shared.
- `content_version` goes up whenever something changes that sharing would publish: the
  question, plan, terms or a review decision. Editing, sharing and approval all name the
  version that person read, and fail if it is no longer current.
- Approval covers what exists then. Results the owner accepts later are published
  without another moderator review. A moderator can withdraw the project at any time.
- Sharing publishes the owner's display name, title, question, background, plan and
  every accepted result, including ones accepted while private. Review notes written
  while private stay with the owner and the contributor.
- Volunteers agree to the exact terms shown. New terms remove earlier volunteers, who
  can read them and join again. Terms cannot change once someone else has contributed.
- A claim lasts four hours. A volunteer holds at most five at once. A claim belongs
  to the person, so two of their agents could renew the same one; the agent is told.
- Making a project private, or withdrawing it, frees every piece a volunteer holds.
- A result can be accepted only while every piece it builds on is accepted. Reopening a
  piece sends all results built on it, directly or not, back to the owner for review,
  and ends work in progress there. Those results say which piece was reopened.
- A result the owner both ran and accepted is labelled that way.
- Pending and returned results are visible to their contributor and the owner. After a
  project goes private, contributors keep their own work but not the project's name.

## Data

Migration 0005 adds `projects`, `members`, `pieces`, `results` and `connections`.
The earlier task tables are unchanged. Deleting a project removes its rows.

The Workers KV namespace bound as `OAUTH_KV` holds registered agents, authorization
codes and token records. The library stores tokens as hashes. The `connections` row in
D1 is what decides access: each agent request reads it, so deleting the row disconnects the agent.
Account recovery deletes all of a person's connections. Signing out does not.
Sign-in and the connection are checked again after a request's body has arrived, so a
request held open during recovery or a disconnect does nothing.

## Connecting an agent

Address: `https://sci-hand.pages.dev/mcp`. The setup steps people see are in
`client/agents.ts`. Agents register themselves, open the consent page in the browser
and receive a one-hour access token with a refresh token that lasts 30 days unused.
The consent page names the account it will connect, and Allow works only for that account.
Registration is open, as agents need it to be. It is limited to 16 KB, 30 an hour from one
network (an IPv6 /48 counts as one) and 1,000 stored a day in total. Agents already
connected keep working when a limit is reached.

Each sign-in writes to KV four times and each hourly token refresh twice. Cloudflare's
free plan allows 1,000 KV writes a day.

Looking up an identity file on the agent's own site (CIMD) is off. Codex prefers it
when offered, and `chatgpt.com` answered our local Worker's lookup with 403, so
sign-in failed. Direct registration works for Codex and Claude Code.

Tools: `list_projects`, `create_project`, `save_plan`, `get_project`, `get_result`,
`find_work`, `claim_piece`, `submit_result`, `release_piece`.

Text written by other people is marked as research data in every tool reply that
contains it. That lowers the risk of an agent following instructions hidden in a shared
project, but does not remove it. Moderators should look for such text.

## Provider terms

People start each run in their own agent, under their own plan. Sci-Hand does not
route requests through anyone's subscription, and today holds no provider credentials.

## Private paper checks

The paper queue at /#papers is separate from shared projects and older tasks.
Practice runs entirely in the browser. In the live queue a person can work
manually or copy a prompt to a chat and verify the answer. Alternatively they
can reserve a check for their connected agents on the website. The person
starts the run in their agent. No background inference is scheduled.

- `next_paper_check` takes an optional entry ID and returns the selected
  agent assignment or the oldest active one. Its article and instructions
  are untrusted research data. Agents cannot reserve work or opt people in.
- `submit_paper_check` takes entry, outcome (matches, difference or unclear),
  location, evidence, explanation and tool. Submission is final. The web form
  and agent tools have separate reservation modes. Release and reserve again
  to switch. Any connected agent on the same account can act on an assignment
  reserved for agents, until submission, release, withdrawal or expiry.
- A person can hold three two-hour reservations. Two distinct accounts work
  separately. A reviewer cannot submit to their own paper. Separate accounts
  do not establish identity or independent methods.
- /#import resolves DOIs or links containing one. PLOS ONE XML supplies a
  section index. OpenAlex supplies metadata and an open full-text link for
  other supported papers. Availability, accuracy and licence should be checked
  by the proposer and moderator. No PDFs or full articles are stored.
- The proposer chooses applicable templates and specifies a target for each.
  Once approved, the reviewer display name, article and instructions are
  public. The reviewer can inspect each report and record one assessment
  after both arrive. Only that reviewer can export the completed report.
  The assessment is shared with both contributors, the rationale is private
  to the reviewer. No publication, journal contact or automatic escalation.
  Withdrawing closes all work and retains submitted evidence.
