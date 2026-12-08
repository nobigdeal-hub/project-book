-- 연동 계정: 연동 코드의 해시 하나가 계정 하나
CREATE TABLE IF NOT EXISTS accounts (
  account TEXT PRIMARY KEY,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT
);

-- 기록 한 항목 (책 한 권, 설정, 내 사진 배경 하나)
CREATE TABLE IF NOT EXISTS items (
  account TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  data TEXT,
  rev INTEGER NOT NULL,
  PRIMARY KEY (account, kind, id)
);
CREATE INDEX IF NOT EXISTS items_by_rev ON items (account, rev);
