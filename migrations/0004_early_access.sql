-- Additive: existing accounts, credentials and research records are unchanged.
CREATE TABLE profiles (
 user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 participation TEXT NOT NULL CHECK(participation IN ('volunteer','researcher','both')),
 interests TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(interests)),
 research_note TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL
);
CREATE INDEX profiles_participation ON profiles(participation);
