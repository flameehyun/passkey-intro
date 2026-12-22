# 자기소개 페이지 + 패스키로 잠근 비공개 영역 (과제 8)

[![verify](https://github.com/flameehyun/passkey-intro/actions/workflows/verify.yml/badge.svg)](https://github.com/flameehyun/passkey-intro/actions/workflows/verify.yml)

과제 1의 자기소개 페이지를 그대로 두고, 그 아래에 **WebAuthn 패스키로만 열리는 본인 전용 비공개 영역**을 붙였습니다.
비밀번호는 어디에도 없습니다. 비공개 영역의 내용은 모두 과제용으로 직접 만든 **가상의 내용**이고, 공개 영역의 이름·사진·연락처는 과제 1에서 공개한 소개 내용을 그대로 둔 것입니다.

- 결과 URL: https://passkey-intro.flameehyun.workers.dev
- 공개 페이지: `/` (과제 1 내용 + "여기부터 비공개" 경계)
- 비공개 영역: `/private` (HTML에는 비공개 내용이 없고, 인증 뒤 API로만 받음)
- 이력서: `/resume` (웹). PDF는 받을 때 고른다: `/resume.pdf` (이력서 1쪽) 또는 `/resume-with-essay.pdf` (이력서 + 자기소개서 3쪽). 공개 페이지에 이미 공개한 정보만

## 화면

| 로그인 전 (잠금) | 본인 계정 | 테스터 계정 |
|---|---|---|
| ![잠금](evidence/test/screens/03-로그인없이-잠금화면.png) | ![A](evidence/test/screens/01-A-로그인후.png) | ![B](evidence/test/screens/02-B-로그인후.png) |
| **로그인된 기기 · 보안 기록** | **메모 쓰기** | **마지막 패스키 삭제 막힘** |
| ![기기](evidence/test/screens/09-기기목록-보안기록.png) | ![메모](evidence/test/screens/11-메모-쓰기.png) | ![막힘](evidence/test/screens/07-마지막패스키-삭제막힘.png) |
| **한 번 더 확인 뒤 연장** | **지원 현황 보드** | **휴대폰 폭 (375px)** |
| ![재확인](evidence/test/screens/13-한번더확인-연장.png) | ![보드](evidence/test/screens/14-지원현황-보드.png) | ![휴대폰](evidence/test/screens/16-폭-375-휴대폰.png) |

흐름도: [docs/flow.svg](docs/flow.svg) · 제출 문서: [설명서](docs/설명서.md) · [짧은 확인 방법](docs/짧은_확인방법.md) · [AI와 내 판단](docs/AI와_내판단.md)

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
| 비공개 메모 | `public/js/passkey.js` `createItem()`, `updateItem()`, `deleteItem()` | `src/routes/private.ts` `POST /items`, `PATCH`·`DELETE /items/:id` (남의 메모 403) |
| 패스키 관리 | `public/js/passkey.js` `passkeys()`, `renamePasskey()`, `deletePasskey()` | `src/routes/passkeys.ts` `GET /api/passkeys`, `PATCH`·`DELETE /api/passkeys/:id` |
| 한 번 더 확인·연장 | `public/js/passkey.js` `call()` → `stepUp()`, `extend()` | `src/routes/reauth.ts` `POST /api/reauth/options`, `/verify`, `/extend` |
| 지원 현황 보드 | `public/js/passkey.js` `apps()`, `createApp()`, `updateApp()`, `deleteApp()` | `src/routes/applications.ts` `/api/private/applications` |
| 로그인된 기기 | `public/js/passkey.js` `sessions()`, `endSession()`, `revokeOthers()` | `src/routes/sessions.ts` `GET /api/sessions`, `DELETE /api/sessions/:id`, `POST /api/sessions/revoke-others` |
| 보안 기록 | `public/js/passkey.js` `activity()` | `src/routes/sessions.ts` `GET /api/activity`, 기록은 `src/lib/activity.ts` |
| 문지기 | — | `src/middleware/session.ts` `requireSession` (세션 없으면 401) |
| 챌린지 | — | `src/lib/challenge.ts` (5분, 검증 전에 먼저 지움 → 재사용 불가) |
| 횟수 제한 | — | `src/middleware/ratelimit.ts` (인증 요청 IP당 1분 30번, 넘으면 429) |

## 서버에 저장하는 것

`credentials` 테이블에는 자격 증명 ID, **공개키**, 서명 횟수, 전송 방식, AAGUID(인증기 종류), 동기화 여부, 사람이 붙인 이름만 저장합니다.
공개키는 서명을 *확인*만 할 수 있고 로그인에 쓸 수는 없어서, 비밀번호와 달리 유출돼도 대신 로그인할 수 없습니다. 개인키는 기기(또는 Google 비밀번호 관리자·보안 키) 안에만 있고 서버로 오지 않습니다.

## 보안 보강

- **횟수 제한**: 로그인 없이 부를 수 있는 `/api/register/*`, `/api/login/*` 는 IP당 1분 30번까지(넘으면 429). IP는 해시로만 저장
- **패스키를 지우면 그 패스키로 연 다른 세션도 끝냄**: 세션마다 어떤 패스키로 열었는지 기록 (`sessions.credential_id`)
- **요청 본문 16KB 제한**(413), **다른 사이트 Origin 거절**(403), 끝난 세션·챌린지 자동 정리
- **로그인된 기기 관리**: 내 계정으로 열린 세션(브라우저·OS, 어떤 패스키로 열었는지, 마지막 사용)을 보고 하나씩 또는 "다른 기기 모두" 로그아웃. 남의 세션은 지울 수 없음(404)
- **패스키 자동완성 로그인**: 잠금 화면의 입력 칸을 누르면 저장된 패스키가 추천되고, 고르면 바로 열림 (`autocomplete="username webauthn"`)
- **최근 보안 기록**: 로그인 성공·실패(서명 위조, 챌린지 재사용), 패스키 추가·삭제·이름 바꾸기, 로그아웃. IP·전체 User-Agent는 저장하지 않고 계정마다 최근 100건만 보관
- **화면 출력은 모두 이스케이프**: 패스키 이름에 HTML을 넣어도 글자로만 보임 (검증 기록에 XSS 확인 포함)
- **모든 페이지**에 CSP(스크립트는 같은 사이트 파일만, 인라인 스크립트 없음), HSTS, 카메라·위치 등 권한 차단, 다른 사이트에 끼워 넣기 금지. `/private` 는 캐시 금지
- **지운 패스키를 기기에서도 정리 (WebAuthn Signal API)**: 목록을 열 때 기기에 남은 패스키 목록·이름을 맞추고, 지운 패스키로 로그인하면 기기에 "이 패스키는 없다"고 알림 (지원 브라우저만)
- **지난번 로그인 이후 실패한 시도 알림**: 로그인하자마자 맨 위에 경고
- **한 번 더 확인 (재인증)**: 패스키 추가·삭제, 기기 로그아웃, 세션 연장은 지문·얼굴 확인 뒤 5분 안에만 됨(아니면 401 `reauth_required` → 화면이 확인 창을 띄우고 다시 보냄). 확인 챌린지는 이 계정·이 세션에 묶여, 다른 계정의 패스키는 403
- **자리 비움 자동 잠금**: 화면은 10분 동안 동작이 없으면 1분 전에 경고하고 잠그며 로그아웃, 서버는 15분 동안 요청이 없던 세션을 지움. 세션 남은 시간을 보여 주고, 연장은 처음 연 때부터 최대 8시간
- **지원 현황 보드**: 회사·직무·단계·다음 일정·"이력서에서 앞세울 점"을 카드로 관리(가상). 메모와 같은 규칙으로 남의 카드는 403

## 검증 기록

| 기록 | 대상 | 결과 |
|---|---|---|
| [evidence/test/검증기록.md](evidence/test/검증기록.md) | 시험용 배포 주소(HTTPS, 실제와 같은 코드·다른 DB) + 실제 주소 읽기 전용 확인 | 146/146 |
| [evidence/local/검증기록.md](evidence/local/검증기록.md) | 로컬 | 136/136 |
| [GitHub Actions](https://github.com/flameehyun/passkey-intro/actions/workflows/verify.yml) | 올릴 때마다 자동: 타입 검사 + 로컬 서버에서 전체 검증 | 배지 참고 |

## 로컬에서 실행

```bash
npm install
npm run db:migrate:local
npm run dev                 # http://localhost:8787
```

검증 기록 만들기 (대상 DB를 비우고 시작하므로 실제 주소에는 쓰지 않음):

```bash
npm run evidence            # 로컬 (서버 실행 중일 때) → evidence/local/
npm run evidence:test       # 시험용 배포 주소 + 실제 주소 읽기 전용 → evidence/test/
npm run build:resume        # public/resume.html → resume.pdf, resume-with-essay.pdf
```

브라우저 가상 인증기(Chrome DevTools WebAuthn)로 계정 두 개를 만들고, 로그인 없이 열기·다른 계정 자료·챌린지 재사용·로그아웃 뒤 재사용·패스키 삭제 뒤 로그인을 모두 요청/응답 쌍으로 남깁니다. 세션 쿠키 값은 가립니다.

## 배포 (Cloudflare)

```bash
npx wrangler login          # 1. 본인 Cloudflare 계정으로 로그인 (브라우저가 열림)
npm run deploy              # 2. D1 만들기 → 테이블 → 배포 → 주소(RP_ID·ORIGIN) 채우고 다시 배포
#                             3. 배포 주소/private 에서 실제 기기로 계정 '주인', '테스터' 가입
npm run seed:remote         # 4. 두 계정에 가상 비공개 항목 넣기
npm run deploy:close        # 5. 가입 닫기 (이후 새 계정 만들기는 403)
npm run deploy:test         # (검증용) 같은 코드를 passkey-intro-test 주소·DB에 배포
```

## 참고

- 비공개 영역 화면 디자인 시안: 가짜 API로 모든 상태를 볼 수 있는 시안은 과제 폴더의 `디자인_시안/` 에 따로 있습니다.
