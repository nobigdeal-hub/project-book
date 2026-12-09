-- 카카오 로그인: 카카오 계정 하나에 연동 코드 하나를 묶어 둔다.
-- user: 카카오 회원번호를 서버 비밀값으로 해시한 것 (번호 그대로는 저장하지 않음)
-- code_enc: 연동 코드를 서버 비밀값으로 암호화한 것
CREATE TABLE IF NOT EXISTS logins (
  user TEXT PRIMARY KEY,
  code_enc TEXT NOT NULL,
  created_at TEXT
);

-- 로그인을 마치고 앱으로 돌아갈 때 쓰는 한 번짜리 표 (5분 안에 한 번만 쓸 수 있음)
CREATE TABLE IF NOT EXISTS login_tickets (
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL,
  expires INTEGER NOT NULL
);
