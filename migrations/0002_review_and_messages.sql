ALTER TABLE submissions ADD COLUMN review_operation TEXT;
ALTER TABLE messages ADD COLUMN reply TEXT NOT NULL DEFAULT '';
