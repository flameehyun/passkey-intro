# 자기소개 페이지 + 패스키로 잠근 비공개 영역 (과제 8)

과제 1의 자기소개 페이지를 그대로 두고, 그 아래에 **WebAuthn 패스키로만 열리는 본인 전용 비공개 영역**을 붙였습니다.
비밀번호는 어디에도 없습니다. 비공개 영역의 내용은 모두 과제용으로 직접 만든 **가상의 내용**입니다.

- 공개 페이지: `/` (과제 1 내용 + "여기부터 비공개" 경계)
- 비공개 영역: `/private` (HTML에는 비공개 내용이 없고, 인증 뒤 API로만 받음)

## 구성

| 부분 | 쓴 것 |
|---|---|
| 패스키 | [@simplewebauthn/server](https://simplewebauthn.dev) · [@simplewebauthn/browser](https://simplewebauthn.dev) (라이브러리 방식) |
| 서버 | Cloudflare Workers + [Hono](https://hono.dev) |
| 저장소 | Cloudflare D1 (SQLite) |
| 세션 | 서버 세션. `__Host-sid` 쿠키(HttpOnly·Secure·SameSite=Strict, 2시간), DB에는 해시만 |

## 요청이 지나가는 곳

| 흐름 | 화면 쪽 | 서버 쪽 |
|---|---|---|
| 등록 | `public/js/passkey.js` `registerCeremony()` | `src/routes/register.ts` `POST /api/register/options`, `/verify` |
| 로그인 | `public/js/passkey.js` `login()` | `src/routes/login.ts` `POST /api/login/options`, `/verify` |
| 로그아웃 | `public/js/passkey.js` `logout()` | `src/routes/logout.ts` `POST /api/logout` |
| 비공개 자료 | `public/js/passkey.js` `items()` | `src/routes/private.ts` `GET /api/private/items`, `/items/:id` |
| 패스키 관리 | `public/js/passkey.js` `passkeys()`, `deletePasskey()` | `src/routes/passkeys.ts` `GET /api/passkeys`, `DELETE /api/passkeys/:id` |
| 문지기 | — | `src/middleware/session.ts` `requireSession` (세션 없으면 401) |
| 챌린지 | — | `src/lib/challenge.ts` (5분, 검증 전에 먼저 지움 → 재사용 불가) |

## 서버에 저장하는 것

`credentials` 테이블에는 자격 증명 ID, **공개키**, 서명 횟수, 전송 방식, AAGUID(인증기 종류), 동기화 여부, 사람이 붙인 이름만 저장합니다.
공개키는 서명을 *확인*만 할 수 있고 로그인에 쓸 수는 없어서, 비밀번호와 달리 유출돼도 대신 로그인할 수 없습니다. 개인키는 기기(또는 Google 비밀번호 관리자·보안 키) 안에만 있고 서버로 오지 않습니다.

## 로컬에서 실행

```bash
npm install
npm run db:migrate:local
npm run dev                 # http://localhost:8787
```

검증 기록 만들기 (빈 로컬 DB 기준, 다른 창에서 서버 실행 중일 때):

```bash
npm run evidence            # evidence/검증기록.md, evidence/screens/*.png
```

브라우저 가상 인증기(Chrome DevTools WebAuthn)로 계정 두 개를 만들고, 로그인 없이 열기·다른 계정 자료·챌린지 재사용·로그아웃 뒤 재사용·패스키 삭제 뒤 로그인을 모두 요청/응답 쌍으로 남깁니다. 세션 쿠키 값은 가립니다.

## 배포 (Cloudflare)

```bash
npx wrangler login          # 1. 본인 Cloudflare 계정으로 로그인 (브라우저가 열림)
npm run deploy              # 2. D1 만들기 → 테이블 → 배포 → 주소(RP_ID·ORIGIN) 채우고 다시 배포
#                             3. 배포 주소/private 에서 실제 기기로 계정 '주인', '테스터' 가입
npm run seed:remote         # 4. 두 계정에 가상 비공개 항목 넣기
npm run deploy:close        # 5. 가입 닫기 (이후 새 계정 만들기는 403)
```

## 참고

- 비공개 영역 화면 디자인 시안: 가짜 API로 모든 상태를 볼 수 있는 시안은 과제 폴더의 `디자인_시안/` 에 따로 있습니다.
