-- NHS Edition has secret rarities that score above 100 (+1000) and below 0 (-50).
-- The original table only allowed a fixed list of scores, so rebuild it without that restriction.
CREATE TABLE answers_new (
  run_id TEXT NOT NULL REFERENCES runs(id),
  round INTEGER NOT NULL,
  raw_answer TEXT,
  answer TEXT,
  tier TEXT,
  score INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(run_id,round)
);
INSERT INTO answers_new(run_id,round,raw_answer,answer,tier,score,created_at) SELECT run_id,round,raw_answer,answer,tier,score,created_at FROM answers;
DROP TABLE answers;
ALTER TABLE answers_new RENAME TO answers;
