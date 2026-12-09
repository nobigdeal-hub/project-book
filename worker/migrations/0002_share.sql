-- 친구에게 보여 주는 읽기 전용 책장 (공유 링크 하나가 한 줄)
-- owner: 공유 링크를 만든 기기만 아는 열쇠의 해시. 이 열쇠가 있어야 고치거나 끌 수 있다.
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT,
  bg TEXT,
  updated_at INTEGER NOT NULL,
  created_at TEXT
);

-- 공유 책장에 보이는 책 한 권 (제목·표지·날짜·별점만. 남긴 생각은 올리지 않는다)
CREATE TABLE IF NOT EXISTS share_books (
  share TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (share, id)
);
