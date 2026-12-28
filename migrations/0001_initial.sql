PRAGMA foreign_keys=ON;
CREATE TABLE users (
 id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 password TEXT NOT NULL, salt TEXT NOT NULL, recovery TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin')), created INTEGER NOT NULL
);
CREATE TABLE sessions (token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE INDEX session_user ON sessions(user);
CREATE TABLE limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE tasks (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
 field TEXT NOT NULL, question TEXT NOT NULL, inputs TEXT NOT NULL, prompt TEXT NOT NULL,
 output TEXT NOT NULL, verification TEXT NOT NULL, credit TEXT NOT NULL, rights TEXT NOT NULL,
 minutes INTEGER NOT NULL CHECK(minutes BETWEEN 5 AND 240), quota INTEGER NOT NULL CHECK(quota BETWEEN 2 AND 20),
 status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','open','closed','declined')),
 outcome TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE claims (
 id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), user TEXT NOT NULL REFERENCES users(id),
 expires INTEGER NOT NULL, submitted INTEGER NOT NULL DEFAULT 0, UNIQUE(task,user)
);
CREATE INDEX claims_task ON claims(task,expires);
CREATE TABLE submissions (
 id TEXT PRIMARY KEY, claim TEXT NOT NULL UNIQUE REFERENCES claims(id), task TEXT NOT NULL REFERENCES tasks(id),
 user TEXT NOT NULL REFERENCES users(id), answer TEXT NOT NULL, evidence TEXT NOT NULL,
 model TEXT NOT NULL, limitations TEXT NOT NULL, edits TEXT NOT NULL, credit_name TEXT NOT NULL,
 decision TEXT NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','revision','rejected')),
 rationale TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, reviewed INTEGER,
 reviewer TEXT REFERENCES users(id), task_version INTEGER NOT NULL
);
CREATE INDEX submissions_task ON submissions(task);
CREATE TABLE revisions (
 id TEXT PRIMARY KEY, submission TEXT NOT NULL REFERENCES submissions(id), snapshot TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE messages (
 id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE audit (
 id TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL,
 target TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL
);
