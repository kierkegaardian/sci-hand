-- Separate from public task results. A decision never changes evidence visibility.
CREATE TABLE papers (
  id TEXT PRIMARY KEY,
  doi TEXT NOT NULL,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  anchors TEXT NOT NULL DEFAULT '{}',
  reviewer TEXT NOT NULL REFERENCES users(id),
  pilot INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK(state IN ('proposed','open','withdrawn')),
  created INTEGER NOT NULL
);
CREATE UNIQUE INDEX current_paper ON papers(doi) WHERE state='open';
CREATE UNIQUE INDEX proposed_paper ON papers(doi,reviewer) WHERE state='proposed';
CREATE TABLE paper_checks (
  id TEXT PRIMARY KEY,
  paper TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  instructions TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  decision TEXT,
  rationale TEXT,
  reviewed INTEGER,
  UNIQUE(paper,kind)
);
CREATE TABLE paper_entries (
  id TEXT PRIMARY KEY,
  job TEXT NOT NULL REFERENCES paper_checks(id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users(id),
  expires INTEGER NOT NULL,
  agent INTEGER NOT NULL,
  submitted INTEGER,
  outcome TEXT,
  location TEXT,
  evidence TEXT,
  explanation TEXT,
  tool TEXT,
  UNIQUE(job,user)
);
CREATE INDEX paper_entries_user ON paper_entries(user,submitted);
