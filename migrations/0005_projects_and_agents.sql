-- Additive: plain-question projects, their pieces of work, and connected agents.
CREATE TABLE projects (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
 field TEXT NOT NULL DEFAULT 'Other', question TEXT NOT NULL, background TEXT NOT NULL DEFAULT '',
 visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','proposed','public')),
 rights TEXT NOT NULL DEFAULT '', credit TEXT NOT NULL DEFAULT '', moderator_note TEXT NOT NULL DEFAULT '',
 plan_revision INTEGER NOT NULL DEFAULT 0, plan_operation TEXT,
 -- Goes up whenever something changes that a shared project shows. Sharing and approval name the version that was read.
 content_version INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX projects_owner ON projects(owner,updated);
CREATE INDEX projects_visibility ON projects(visibility,updated);
CREATE TABLE members (
 project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user TEXT NOT NULL REFERENCES users(id),
 credit_name TEXT NOT NULL, joined INTEGER NOT NULL, PRIMARY KEY(project,user)
);
CREATE INDEX members_user ON members(user);
CREATE TABLE pieces (
 id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 position INTEGER NOT NULL, title TEXT NOT NULL, work_type TEXT NOT NULL, instructions TEXT NOT NULL,
 output TEXT NOT NULL, checking TEXT NOT NULL, needs TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(needs)),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','submitted','accepted')),
 claimed_by TEXT REFERENCES users(id), claim_expires INTEGER, UNIQUE(project,position)
);
CREATE INDEX pieces_claims ON pieces(claimed_by,claim_expires);
CREATE TABLE results (
 id TEXT PRIMARY KEY, piece TEXT NOT NULL REFERENCES pieces(id) ON DELETE CASCADE,
 project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user TEXT NOT NULL REFERENCES users(id),
 answer TEXT NOT NULL, evidence TEXT NOT NULL, model TEXT NOT NULL, limitations TEXT NOT NULL, checks TEXT NOT NULL,
 via TEXT NOT NULL CHECK(via IN ('site','agent')), credit_name TEXT NOT NULL,
 decision TEXT NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','revision','rejected')),
 rationale TEXT NOT NULL DEFAULT '', review_operation TEXT, created INTEGER NOT NULL, reviewed INTEGER,
 -- 1 when the review note was written while the project was shared, so the owner knew others would read it.
 note_public INTEGER NOT NULL DEFAULT 0,
 -- Position of an earlier piece that was reopened after this result was sent in.
 recheck INTEGER
);
CREATE INDEX results_project ON results(project,created);
CREATE INDEX results_piece ON results(piece,created);
CREATE INDEX results_user ON results(user,created);
-- A connected agent works only while its row exists; deleting the row disconnects it at once.
CREATE TABLE connections (
 id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, client TEXT NOT NULL,
 name TEXT NOT NULL, destination TEXT NOT NULL, created INTEGER NOT NULL, last_used INTEGER
);
CREATE INDEX connections_user ON connections(user);
