/*
 * 검증 기록 자동 생성 (카드 5 ④ "안 열리는 것을 확인한 기록")
 *
 *   npm run evidence        로컬 (npm run dev 실행 중일 때)      → evidence/local/
 *   npm run evidence:test   시험용 배포 주소 (HTTPS)              → evidence/test/
 *                           + 실제 주소 읽기 전용 확인 (계정·자료는 건드리지 않음)
 *
 * 실제 지문 대신 브라우저의 "가상 인증기"(Chrome DevTools WebAuthn)를 씁니다.
 * 가상 인증기도 진짜 키 쌍을 만들고 서명하므로, 서버 쪽 검증은 실제 기기와 똑같이 돕니다.
 * 시작할 때 대상 DB를 비웁니다. 그래서 실제 주소(production)에는 이 스크립트를 돌리지 않습니다.
 * 세션 쿠키 값은 기록에 앞 4글자만 남기고 가립니다 (T08-C34).
 */
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const TARGET = process.argv[2] || 'local';
const TARGETS = {
  local: { base: 'http://localhost:8787', db: 'passkey-intro', flags: '--local' },
  test: { base: 'https://passkey-intro-test.flameehyun.workers.dev', db: 'passkey-intro-test', flags: '--env test --remote' },
};
const PROD = 'https://passkey-intro.flameehyun.workers.dev';
const T = TARGETS[TARGET];
if (!T) throw new Error('대상은 local 또는 test 만 됩니다');
const BASE = T.base;
const OUT = process.env.EVIDENCE_OUT || `evidence/${TARGET}`; // CI에서는 evidence/ci 로 따로 남김
mkdirSync(`${OUT}/screens`, { recursive: true });
process.env.WRANGLER_HIDE_BANNER = 'true';

// ── 기록 도구 ─────────────────────────────────────────────
const log = [];
const results = [];
const md = (s = '') => log.push(s);
const mask = (v) => (v ? `${v.slice(0, 4)}…(가림)` : '(없음)');
const short = (o, n = 260) => {
  const s = typeof o === 'string' ? o : JSON.stringify(o);
  return s.length > n ? s.slice(0, n) + '…(생략)' : s;
};
const check = (label, ok, detail = '') => {
  md(`- ${ok ? '✅' : '❌'} **${label}**${detail ? ` — ${detail}` : ''}`);
  results.push({ label, pass: !!ok });
  return ok;
};

/** 기록을 남기는 요청: 쿠키는 가려서 적는다 */
async function req(label, method, path, { sid, body, expect, base = BASE, origin, raw } = {}) {
  const headers = { Origin: origin || base };
  if (sid) headers.Cookie = `__Host-sid=${sid}`;
  if (body || raw) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text.slice(0, 200); }
  const pass = expect === undefined || res.status === expect;
  md(`- ${pass ? '✅' : '❌'} **${label}**`);
  const shownBody = raw ? `(${raw.length}바이트 본문)` : body ? short(body) : '';
  md(`  - 요청: \`${method} ${base === BASE ? '' : base}${path}\` · 쿠키: \`__Host-sid=${mask(sid)}\`${shownBody ? ` · 본문: \`${shownBody}\`` : ''}`);
  md(`  - 응답: **${res.status}** \`${short(data)}\`${expect !== undefined ? ` (기대 ${expect})` : ''}`);
  results.push({ label, pass });
  return { status: res.status, data, headers: res.headers };
}

/** 대상 DB에 SQL 실행 (읽기·정리용) */
function d1(sql) {
  const out = execSync(`npx wrangler d1 execute ${T.db} ${T.flags} --json --command "${sql.replace(/"/g, '\\"')}"`,
    { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(out)[0].results;
}

// ── 브라우저 준비 ──────────────────────────────────────────
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });

async function newPage(context, name) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal',
      hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { page, cdp, authenticatorId, name };
}
const cookieOf = async (context) => (await context.cookies(BASE)).find((c) => c.name === '__Host-sid');
const sidOf = async (context) => (await cookieOf(context))?.value;
const hashOf = (sid) => createHash('sha256').update(sid).digest('hex');
const shot = (page, file) => page.screenshot({ path: `${OUT}/screens/${file}.png`, fullPage: true });

async function signupUI(p, displayName, keyName) {
  await p.page.goto(`${BASE}/private`);
  await p.page.getByRole('button', { name: /이 기기에 패스키 만들기/ }).click();
  await p.page.fill('#dn', displayName);
  await p.page.fill('#kn', keyName);
  await p.page.getByRole('button', { name: /패스키 만들기/ }).last().click();
  await p.page.getByText('님의 비공개 영역').waitFor();
}

/** 브라우저 안에서 로그인 의식을 직접 돌리고, 검증 요청 본문을 돌려준다 */
async function loginInPage(p) {
  // 잠금 화면의 자동완성 로그인은 조금 늦게 시작해, 그보다 먼저 시작한 로그인을 끊는다. 자동완성이 뜬 뒤에 시작한다.
  if (/\/private$/.test(p.page.url())) {
    const shown = await p.page.waitForFunction(() => { const b = document.querySelector('.autofill'); return b && !b.hidden; }, null, { timeout: 3000 }).then(() => true, () => false);
    // 자동완성이 옵션을 받아 실제로 기다리기 시작한 뒤에 시작해야, 우리 로그인이 자동완성을 끊고(정상) 반대로 끊기지 않는다
    if (shown) await p.page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => e.name.endsWith('/api/login/options')), null, { timeout: 5000 }).catch(() => {});
    await p.page.waitForTimeout(400);
  }
  return p.page.evaluate(async () => {
    const W = window.SimpleWebAuthnBrowser;
    const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })
      .then(async (r) => ({ status: r.status, data: await r.json() }));
    const opts = await post('/api/login/options');
    const response = await W.startAuthentication({ optionsJSON: opts.data });
    const first = await post('/api/login/verify', { response });
    return { challenge: opts.data.challenge, response, first };
  });
}

md(`# 검증 기록 (${TARGET === 'test' ? '시험용 배포 주소, HTTPS' : '로컬'})`);
md();
md(`- 대상: \`${BASE}\`${TARGET === 'test' ? ` (실제 주소 \`${PROD}\`와 같은 코드, 다른 DB)` : ''}`);
md(`- 만든 시각: ${new Date().toISOString()}`);
md('- 인증기: 브라우저 가상 인증기(Chrome DevTools WebAuthn). 기기마다 따로 만든 키 쌍을 씀');
md('- 세션 쿠키(`__Host-sid`) 값은 앞 4글자만 남기고 가렸어요.');
md('- RESULT_LINE');
md();

// ── 0. 준비 ───────────────────────────────────────────────
d1('DELETE FROM sessions; DELETE FROM challenges; DELETE FROM items; DELETE FROM credentials; DELETE FROM users; DELETE FROM rate_limits;');
const ctxA = await browser.newContext();
const ctxB = await browser.newContext();
const A1 = await newPage(ctxA, 'A-노트북');
const B1 = await newPage(ctxB, 'B-보안키');

md('## 0. 준비: 빈 DB에서 계정 A(주인), B(테스터) 만들기');
await signupUI(A1, '주인', '노트북 Windows Hello');
check('계정 A를 화면에서 패스키로 가입', true, '표시 이름 "주인", 패스키 이름 "노트북 Windows Hello"');
md();

// ── 등록 (카드 2) ─────────────────────────────────────────
md('## 등록: 챌린지·저장하는 것·개인키 (T08-C19~C26)');
await B1.page.goto(`${BASE}/private`);
const reg1 = await B1.page.evaluate(async () => {
  const post = (b) => fetch('/api/register/options', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  const a = await post({ displayName: '테스터', label: '테스트 보안 키' });
  const b = await post({ displayName: '테스터', label: '테스트 보안 키' });
  return { a, b };
});
check('등록 옵션을 두 번 받으면 챌린지가 매번 다름 (C20)', reg1.a.challenge !== reg1.b.challenge,
  `1회: \`${reg1.a.challenge.slice(0, 12)}…\` / 2회: \`${reg1.b.challenge.slice(0, 12)}…\` (32바이트 난수)`);
const stored = d1(`SELECT challenge, type, display_name, expires_at FROM challenges WHERE type='register' AND display_name='테스터'`);
check('서버가 만든 챌린지를 검증 전까지 DB에 보관 (C19)', stored.length === 2 && stored.some((r) => r.challenge === reg1.b.challenge),
  `challenges 테이블에 ${stored.length}행, 만료까지 ${Math.round((stored[0].expires_at - Date.now()) / 1000)}초`);

// 두 번째 옵션으로 실제 등록하고, 보내는 본문을 그대로 기록한다
const reg2 = await B1.page.evaluate(async (optionsJSON) => {
  const response = await window.SimpleWebAuthnBrowser.startRegistration({ optionsJSON });
  const r = await fetch('/api/register/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ response }) });
  return { response, status: r.status, data: await r.json() };
}, reg1.b);
const keysOf = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keysOf(v, `${p}${k}.`) : [`${p}${k}`]));
const bodyKeys = keysOf({ response: reg2.response });
const privLike = bodyKeys.filter((k) => /private|secret|\.d$|seed/i.test(k));
check('등록 검증 요청 성공', reg2.status === 200, `POST /api/register/verify → ${reg2.status} ${short(reg2.data)}`);
check('등록 요청 본문에 개인키가 없음 (C23)', privLike.length === 0,
  `본문 필드: ${bodyKeys.map((k) => `\`${k}\``).join(', ')} — 공개키(\`response.publicKey\`)와 서명된 증명(\`attestationObject\`)만 있고 개인키 필드 없음`);
md(`  - 실제 본문(앞부분): \`${short({ response: reg2.response }, 400)}\``);
const afterUse = d1(`SELECT COUNT(*) AS n FROM challenges WHERE challenge='${reg1.b.challenge}'`)[0].n;
check('검증에 쓴 챌린지는 바로 지워짐', afterUse === 0, `쓴 챌린지 남은 행 ${afterUse}개`);
const credRow = d1(`SELECT c.id, c.public_key, c.counter, c.transports, c.aaguid, c.device_type, c.backed_up, c.label, c.created_at FROM credentials c JOIN users u ON u.id=c.user_id WHERE u.display_name='테스터'`)[0];
check('서버에 저장한 것은 공개키와 공개 정보뿐 (C21, C22)', !!credRow && !('private_key' in credRow),
  `저장된 칸: ${Object.keys(credRow).map((k) => `\`${k}\``).join(', ')} · public_key=\`${credRow.public_key.slice(0, 24)}…\`(COSE 공개키)`);
check('패스키마다 사람이 알아볼 이름이 있음 (C24)', credRow.label === '테스트 보안 키', `label="${credRow.label}"`);

// 등록 취소 (C25)
const ctxC = await browser.newContext();
const C1 = await newPage(ctxC, '취소');
await C1.cdp.send('WebAuthn.setUserVerified', { authenticatorId: C1.authenticatorId, isUserVerified: false });
await C1.page.goto(`${BASE}/private`);
await C1.page.getByRole('button', { name: /이 기기에 패스키 만들기/ }).click();
await C1.page.fill('#dn', '취소테스트');
await C1.page.fill('#kn', '취소될 패스키');
await C1.page.getByRole('button', { name: /패스키 만들기/ }).last().click();
await C1.page.getByRole('heading', { name: /취소했어요|등록하지 못했어요/ }).waitFor();
await shot(C1.page, '04-등록취소');
const cancelN = d1(`SELECT COUNT(*) AS n FROM users WHERE display_name='취소테스트'`)[0].n;
check('등록을 취소하면 안내가 뜨고 서버에 아무것도 저장되지 않음 (C25)', cancelN === 0, `screens/04-등록취소.png · '취소테스트' 사용자 ${cancelN}명`);
md();

// 항목 넣기
execSync(`npx wrangler d1 execute ${T.db} ${T.flags} --file seed/items.sql`, { stdio: 'ignore', input: 'y\n' });
execSync(`npx wrangler d1 execute ${T.db} ${T.flags} --file seed/applications.sql`, { stdio: 'ignore', input: 'y\n' });
await A1.page.reload(); await A1.page.getByText('비공개 항목').first().waitFor();
await shot(A1.page, '01-A-로그인후');
await B1.page.goto(`${BASE}/private`); await B1.page.getByText('비공개 항목').first().waitFor();
await shot(B1.page, '02-B-로그인후');
let sidA = await sidOf(ctxA);
const sidB = await sidOf(ctxB);

// ── ① 로그인 없이 열기 ────────────────────────────────────
md('## ① 로그인 없이 비공개 자료 열기 (T08-C15~C18)');
await req('로그인 없이 목록 요청 → 거절', 'GET', '/api/private/items', { expect: 401 });
await req('로그인 없이 항목 하나 요청 → 거절', 'GET', '/api/private/items/a-1', { expect: 401 });
await req('로그인 없이 패스키 목록 요청 → 거절', 'GET', '/api/passkeys', { expect: 401 });
await req('A로 로그인한 뒤 같은 목록 요청 → 성공', 'GET', '/api/private/items', { sid: sidA, expect: 200 });
const src = await (await fetch(`${BASE}/private`)).text();
const leaked = ['로그 분석 대시보드', '가상보안', '회고', '읽을 책', '여행 계획'].filter((w) => src.includes(w));
check('비공개 페이지 소스(HTML)에 비공개 내용이 없음 (C18)', leaked.length === 0, leaked.length ? `발견: ${leaked}` : `소스 ${src.length}바이트, 항목 제목 0건`);
const anon = await browser.newContext();
const anonPage = await anon.newPage();
await anonPage.goto(`${BASE}/private`);
await anonPage.getByText('패스키로 열기').waitFor();
await shot(anonPage, '03-로그인없이-잠금화면');
check('로그인 없이 /private 를 열면 잠금 화면만 보임 (C15)', true, 'screens/03-로그인없이-잠금화면.png');
md();

// ── ② 다른 계정 ───────────────────────────────────────────
md('## ② 다른 계정의 자료와 패스키 (T08-C36~C41)');
const listA = (await req('A의 목록 (전)', 'GET', '/api/private/items', { sid: sidA, expect: 200 })).data;
const listB = (await req('B의 목록 (전)', 'GET', '/api/private/items', { sid: sidB, expect: 200 })).data;
const overlap = listA.items.filter((a) => listB.items.some((b) => b.title === a.title));
check('두 계정의 비공개 내용이 서로 다름 (C36)', overlap.length === 0,
  `A(${listA.count}건): ${listA.items.map((i) => i.title).join(' / ')} · B(${listB.count}건): ${listB.items.map((i) => i.title).join(' / ')}`);
await req('A 세션으로 B의 항목 b-1 요청 → 거절 (C37)', 'GET', '/api/private/items/b-1', { sid: sidA, expect: 403 });
await req('B 세션으로 A의 항목 a-1 요청 → 거절 (C38)', 'GET', '/api/private/items/a-1', { sid: sidB, expect: 403 });
await req('A 세션으로 자기 항목 a-1 요청 → 성공 (비교용)', 'GET', '/api/private/items/a-1', { sid: sidA, expect: 200 });
const sneaky = await req('B 세션으로 주소에 user=주인 을 붙여 요청 → B 것만 옴 (C40)', 'GET', '/api/private/items?user=%EC%A3%BC%EC%9D%B8&owner=a', { sid: sidB, expect: 200 });
check('주소에 다른 계정을 적어도 무시됨 (C40)', sneaky.data.owner === '테스터' && sneaky.data.items.every((i) => i.id.startsWith('b-')), `owner=${sneaky.data.owner}, ids=${sneaky.data.items.map((i) => i.id)}`);
const keysB = (await req('B의 패스키 목록', 'GET', '/api/passkeys', { sid: sidB, expect: 200 })).data.passkeys;
await req('A 세션으로 B의 패스키 삭제 시도 → 거절', 'DELETE', `/api/passkeys/${encodeURIComponent(keysB[0].id)}`, { sid: sidA, expect: 403 });
const afterA = (await req('A의 목록 (후)', 'GET', '/api/private/items', { sid: sidA, expect: 200 })).data.count;
const afterB = (await req('B의 목록 (후)', 'GET', '/api/private/items', { sid: sidB, expect: 200 })).data.count;
check('거절 전후 항목 수가 같음 (C39)', listA.count === afterA && listB.count === afterB, `A ${listA.count}→${afterA}건, B ${listB.count}→${afterB}건`);
md('- 거절하는 코드 위치 (C41): `src/routes/private.ts` 의 `if (row.user_id !== me.id) return fail(c, 403, \'forbidden\')`, 목록은 `WHERE user_id = ?` 에 세션의 사용자 ID만 넣음. 패스키 삭제는 `src/routes/passkeys.ts` 의 같은 검사');
md();

// ── ③ 로그인 챌린지 ───────────────────────────────────────
md('## ③ 로그인 챌린지와 서명 검증 (T08-C27~C31)');
const l1 = await loginInPage(A1);
const l2 = await loginInPage(A1);
check('로그인할 때마다 챌린지가 새로 나옴 (C27, C28)', l1.challenge !== l2.challenge, `1회: \`${l1.challenge.slice(0, 12)}…\` / 2회: \`${l2.challenge.slice(0, 12)}…\``);
check('저장된 공개키로 서명 검증 → 성공 (C29, C30 성공)', l1.first.status === 200, `POST /api/login/verify → ${l1.first.status} ${short(l1.first.data)}`);
await req('같은 응답(같은 챌린지)을 그대로 다시 보냄 → 거절 (C31)', 'POST', '/api/login/verify', { body: { response: l1.response }, expect: 400 });
const forged = await A1.page.evaluate(async () => {
  const W = window.SimpleWebAuthnBrowser;
  const o = await fetch('/api/login/options', { method: 'POST' }).then((r) => r.json());
  const response = await W.startAuthentication({ optionsJSON: o });
  const s = response.response.signature;
  response.response.signature = s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA');
  const r = await fetch('/api/login/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ response }) });
  return { status: r.status, data: await r.json() };
});
check('서명을 바꿔 보냄 → 공개키 검증 실패 (C30 실패)', forged.status === 400 && forged.data.error === 'verification_failed', `POST /api/login/verify → ${forged.status} ${short(forged.data)}`);
md();

// ── 세션·로그아웃 ─────────────────────────────────────────
md('## 세션과 로그아웃 (T08-C32~C34)');
const ck = await cookieOf(ctxA);
check('세션 쿠키 속성 (C32)', ck.httpOnly && ck.secure && ck.sameSite === 'Strict',
  `이름 \`${ck.name}\` · HttpOnly=${ck.httpOnly} · Secure=${ck.secure} · SameSite=${ck.sameSite} · 만료 ${Math.round((ck.expires * 1000 - Date.now()) / 60000)}분 뒤 · 값=\`${mask(ck.value)}\``);
sidA = ck.value;
await req('로그아웃 전 → 성공', 'GET', '/api/private/items', { sid: sidA, expect: 200 });
await req('로그아웃', 'POST', '/api/logout', { sid: sidA, expect: 200 });
await req('로그아웃한 그 쿠키 값으로 다시 요청 → 거절 (C33)', 'GET', '/api/private/items', { sid: sidA, expect: 401 });
md();

// ── ④ 패스키 두 개 ────────────────────────────────────────
md('## ④ 패스키 두 개 → 하나 삭제 → 지운 패스키로 로그인 (T08-C42~C46)');
await A1.page.goto(`${BASE}/private`);
await A1.page.getByRole('button', { name: /패스키로 열기/ }).click();
await A1.page.getByText('님의 비공개 영역').waitFor();
const A2 = await newPage(ctxA, 'A-휴대폰');
await A2.page.goto(`${BASE}/private`);
await A2.page.getByRole('button', { name: /패스키 추가/ }).click();
await A2.page.fill('#nk', '휴대폰 Google 비밀번호 관리자');
await A2.page.getByRole('button', { name: '만들기' }).click();
await A2.page.getByText('패스키를 추가했어요').waitFor();
await A2.page.waitForTimeout(300);
await shot(A2.page, '05-A-패스키2개');
const viaKey2 = await loginInPage(A2); // 이제 ctxA 세션은 두 번째 패스키로 연 세션
sidA = await sidOf(ctxA);
const two = (await req('A의 패스키 목록 (C42, C43)', 'GET', '/api/passkeys', { sid: sidA, expect: 200 })).data.passkeys;
check('한 계정에 패스키 2개가 이름·저장 위치·등록 날짜와 함께 보임 (C42, C43)', two.length === 2 && viaKey2.first.status === 200,
  two.map((k) => `${k.label} / ${k.where} / ${k.createdAt.slice(0, 10)}`).join(' · '));
const key1 = two.find((k) => k.label === '노트북 Windows Hello');
const key2 = two.find((k) => k.label !== '노트북 Windows Hello');

// 첫 번째 패스키를 다른 브라우저(동기화된 기기 역할)에 복사해 그 패스키로 세션을 하나 더 연다
const { credentials } = await A1.cdp.send('WebAuthn.getCredentials', { authenticatorId: A1.authenticatorId });
const ctxX = await browser.newContext();
const X = await newPage(ctxX, 'A-노트북-다른브라우저');
await X.cdp.send('WebAuthn.addCredential', { authenticatorId: X.authenticatorId, credential: credentials[0] });
await X.page.goto(`${BASE}/private`);
await loginInPage(X);
const sidX = await sidOf(ctxX);
await req('첫 번째 패스키로 연 다른 브라우저 세션 → 성공', 'GET', '/api/private/items', { sid: sidX, expect: 200 });
const del1 = await req('첫 번째 패스키(노트북) 삭제 → 성공 (C44)', 'DELETE', `/api/passkeys/${encodeURIComponent(key1.id)}`, { sid: sidA, expect: 200 });
await req('지운 패스키로 열려 있던 다른 브라우저 세션 → 함께 끝남', 'GET', '/api/private/items', { sid: sidX, expect: 401 });
check('패스키 삭제 때 그 패스키로 연 세션도 끝냄 (보안 보강)', del1.data.endedSessions >= 1, `endedSessions=${del1.data.endedSessions}`);
await req('남은 하나마저 지우려 함 → 거절 (C46)', 'DELETE', `/api/passkeys/${encodeURIComponent(key2.id)}`, { sid: sidA, expect: 409 });
await A2.page.goto(`${BASE}/private`);
await A2.page.locator('[data-act=delete]').first().click();
await A2.page.locator('dialog[open] button[value=ok]').click();
await A2.page.getByText('마지막 패스키는 지울 수 없어요').waitFor();
await shot(A2.page, '07-마지막패스키-삭제막힘');
check('패스키 0개가 되지 않도록 화면에서도 막음 (C46)', true, 'screens/07-마지막패스키-삭제막힘.png');
await A2.page.locator('dialog[open] button[value=ok]').click();
await req('로그아웃', 'POST', '/api/logout', { sid: sidA, expect: 200 });
const withDeleted = await loginInPage(A1);
check('지운 패스키(노트북)로 로그인 → 거절 (C45)', withDeleted.first.status === 400 && withDeleted.first.data.error === 'unknown_credential', `POST /api/login/verify → ${withDeleted.first.status} ${short(withDeleted.first.data)}`);
const withRemaining = await loginInPage(A2);
check('남은 패스키(휴대폰)로 로그인 → 성공 (C44)', withRemaining.first.status === 200, `POST /api/login/verify → ${withRemaining.first.status} ${short(withRemaining.first.data)}`);
await A2.page.goto(`${BASE}/private`);
await A2.page.getByText('패스키가 하나뿐이에요').waitFor();
await shot(A2.page, '06-A-패스키1개-경고');
check('패스키가 하나 남으면 화면에 경고가 보임 (C46)', true, 'screens/06-A-패스키1개-경고.png');
md();

// ── 업그레이드: 로그인된 기기·보안 기록·이름 바꾸기 ─────
md('## 업그레이드: 로그인된 기기 관리·보안 기록·패스키 이름 바꾸기');
const sidA2 = await sidOf(ctxA);
// B의 패스키를 다른 브라우저 두 곳에 복사해 B 세션을 더 연다 (B의 휴대폰·태블릿 역할)
// 서명 횟수가 서버 기록보다 작은 복사본은 "복제된 키"로 거절되므로, 가장 최근에 쓴 인증기에서 복사한다
let lastB = B1;
async function extraSession(name) {
  const { credentials: bCreds } = await lastB.cdp.send('WebAuthn.getCredentials', { authenticatorId: lastB.authenticatorId });
  const ctx = await browser.newContext();
  const p = await newPage(ctx, name);
  await p.cdp.send('WebAuthn.addCredential', { authenticatorId: p.authenticatorId, credential: bCreds[0] });
  await p.page.goto(`${BASE}/private`);
  const r = await loginInPage(p);
  if (r.first.status !== 200) throw new Error(name + ' 로그인 실패: ' + JSON.stringify(r.first.data));
  lastB = p;
  return sidOf(ctx);
}
const sidB2 = await extraSession('B-태블릿');
const sessB = (await req('B의 로그인된 기기 목록', 'GET', '/api/sessions', { sid: sidB, expect: 200 })).data.sessions;
// 공개 세션 id 는 쿠키 해시의 앞 16자리: 방금 연 그 태블릿 세션을 정확히 고른다
const b2 = sessB.find((x) => x.id === hashOf(sidB2).slice(0, 16));
check('로그인된 기기가 기기 이름·쓴 패스키와 함께 보이고, 지금 기기가 표시됨', sessB.length >= 2 && sessB.filter((x) => x.current).length === 1,
  sessB.map((x) => `${x.device} / ${x.passkey}${x.current ? ' (지금 이 기기)' : ''}`).join(' · '));
await req('A 세션으로 B의 기기 세션을 끝내려 함 → 없는 것과 똑같이 거절', 'DELETE', `/api/sessions/${b2.id}`, { sid: sidA2, expect: 404 });
await req('그 B 기기 세션은 그대로 열려 있음', 'GET', '/api/private/items', { sid: sidB2, expect: 200 });
await req('B가 자기 다른 기기 하나를 로그아웃', 'DELETE', `/api/sessions/${b2.id}`, { sid: sidB, expect: 200 });
await req('로그아웃된 그 기기의 쿠키로 요청 → 거절', 'GET', '/api/private/items', { sid: sidB2, expect: 401 });
const curB = (await req('B의 기기 목록 다시', 'GET', '/api/sessions', { sid: sidB, expect: 200 })).data.sessions.find((x) => x.current);
await req('지금 기기는 이 기능으로 못 끊음 (로그아웃 버튼 사용)', 'DELETE', `/api/sessions/${curB.id}`, { sid: sidB, expect: 409 });
const sidB3 = await extraSession('B-휴대폰');
const rv = await req('B가 "다른 기기 모두 로그아웃"', 'POST', '/api/sessions/revoke-others', { sid: sidB, expect: 200 });
await req('다른 기기 쿠키 → 거절', 'GET', '/api/private/items', { sid: sidB3, expect: 401 });
await req('지금 기기는 그대로', 'GET', '/api/private/items', { sid: sidB, expect: 200 });
check('다른 기기 모두 로그아웃이 지금 기기만 남김', rv.data.ended >= 1, `ended=${rv.data.ended}`);

// 이름 바꾸기 + 화면에 악성 코드가 실행되지 않는지 (XSS)
const keyB = (await req('B의 패스키 목록', 'GET', '/api/passkeys', { sid: sidB, expect: 200 })).data.passkeys[0];
await req('A 세션으로 B의 패스키 이름 바꾸기 → 거절', 'PATCH', `/api/passkeys/${encodeURIComponent(keyB.id)}`, { sid: sidA2, body: { label: '빼앗음' }, expect: 403 });
const payload = '<img src=x onerror=__xss=1>';
await req('B가 자기 패스키 이름을 HTML 코드로 바꿈', 'PATCH', `/api/passkeys/${encodeURIComponent(keyB.id)}`, { sid: sidB, body: { label: payload }, expect: 200 });
await B1.page.goto(`${BASE}/private`);
await B1.page.getByText(payload).first().waitFor();
const xss = await B1.page.evaluate(() => ({ ran: typeof window.__xss !== 'undefined', imgs: document.querySelectorAll('.key img').length }));
await shot(B1.page, '08-이름에-HTML-넣어도-글자로만');
check('이름에 HTML을 넣어도 글자로만 보이고 실행되지 않음 (XSS 방지)', !xss.ran && xss.imgs === 0, `스크립트 실행=${xss.ran}, 만들어진 img 태그=${xss.imgs}개 · screens/08-이름에-HTML-넣어도-글자로만.png`);
await req('이름을 원래대로', 'PATCH', `/api/passkeys/${encodeURIComponent(keyB.id)}`, { sid: sidB, body: { label: '테스트 보안 키' }, expect: 200 });

// 보안 기록
const evA = (await req('A의 최근 보안 기록', 'GET', '/api/activity', { sid: sidA2, expect: 200 })).data.events;
const reasons = evA.filter((e) => !e.ok).map((e) => e.reason);
check('A의 보안 기록에 서명 위조·챌린지 재사용 거절이 남음', reasons.includes('verification_failed') && reasons.includes('challenge_not_found'),
  `실패 ${reasons.length}건: ${[...new Set(reasons)].join(', ')} · 성공 종류: ${[...new Set(evA.filter((e) => e.ok).map((e) => e.kind))].join(', ')}`);
check('보안 기록에 패스키 추가·삭제가 남음', evA.some((e) => e.kind === 'add_passkey' && e.ok) && evA.some((e) => e.kind === 'delete_passkey' && e.ok), '');
const evB = (await req('B의 최근 보안 기록', 'GET', '/api/activity', { sid: sidB, expect: 200 })).data.events;
check('보안 기록도 계정끼리 섞이지 않음', !evB.some((e) => /노트북|휴대폰 Google/.test(e.label || '')), `B 기록 ${evB.length}건 중 A의 패스키 이름 0건`);
await req('로그인 없이 보안 기록 요청 → 거절', 'GET', '/api/activity', { expect: 401 });
await req('로그인 없이 기기 목록 요청 → 거절', 'GET', '/api/sessions', { expect: 401 });
// 실패 시도 알림: A2 패스키로 서명을 바꾼 로그인 시도(거절) → 다시 정상 로그인 → 맨 위에 경고
const forged2 = await A2.page.evaluate(async () => {
  const W = window.SimpleWebAuthnBrowser;
  const o = await fetch('/api/login/options', { method: 'POST' }).then((r) => r.json());
  const response = await W.startAuthentication({ optionsJSON: o });
  const s = response.response.signature;
  response.response.signature = s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA');
  return (await fetch('/api/login/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ response }) })).status;
});
await loginInPage(A2);
const act = (await req('다시 로그인한 뒤 보안 기록', 'GET', '/api/activity', { sid: await sidOf(ctxA), expect: 200 })).data;
check('지난번 로그인 이후 실패한 시도 수를 알려줌', forged2 === 400 && act.failedSinceLastLogin >= 1, `서명 위조 시도 ${forged2} → failedSinceLastLogin=${act.failedSinceLastLogin}`);

// 기기에 남은 패스키 정리 (Signal API): 브라우저가 실제로 기기에 알리는지 기록한다
const SPY = () => {
  window.__signals = [];
  const P = window.PublicKeyCredential;
  if (!P) return;
  for (const k of ['signalUnknownCredential', 'signalAllAcceptedCredentials', 'signalCurrentUserDetails']) {
    const orig = P[k];
    window.__signals.native = window.__signals.native || {};
    window.__signals.native[k] = typeof orig === 'function';
    P[k] = function (o) { window.__signals.push({ k, o }); return orig ? orig.call(P, o).catch(() => {}) : Promise.resolve(); };
  }
};
await ctxA.addInitScript(SPY);
await A2.page.goto(`${BASE}/private`);
await A2.page.getByRole('heading', { name: '최근 보안 기록' }).waitFor();
await A2.page.locator('.alert-failed').waitFor();
const sigA = await A2.page.evaluate(() => ({ calls: window.__signals, native: window.__signals.native }));
const acc = sigA.calls.find((x) => x.k === 'signalAllAcceptedCredentials');
const det = sigA.calls.find((x) => x.k === 'signalCurrentUserDetails');
check('패스키 목록을 열면 기기에 "이 계정의 패스키는 이것뿐"이라고 알림 (Signal API)',
  !!acc && acc.o.allAcceptedCredentialIds.length === 1 && acc.o.allAcceptedCredentialIds[0] === key2.id && !acc.o.allAcceptedCredentialIds.includes(key1.id) && det?.o.name === '주인',
  `signalAllAcceptedCredentials → 남은 패스키 ${acc?.o.allAcceptedCredentialIds.length}개(지운 노트북 패스키 빠짐), signalCurrentUserDetails name=${det?.o.name} · 이 브라우저 기본 지원: ${JSON.stringify(sigA.native)}`);

// 지운 패스키(노트북)만 가진 브라우저에서 화면으로 로그인 → 거절 + 기기에도 지우라고 알림
const { credentials: delCreds } = await A1.cdp.send('WebAuthn.getCredentials', { authenticatorId: A1.authenticatorId });
const ctxD = await browser.newContext();
await ctxD.addInitScript(SPY);
const D = await newPage(ctxD, 'A-지운패스키만');
await D.cdp.send('WebAuthn.addCredential', { authenticatorId: D.authenticatorId, credential: delCreds[0] });
await D.page.goto(`${BASE}/private`);
// 가상 인증기는 자동완성 요청에도 바로 응답하므로, 버튼이 아직 있을 때만 누른다
const deniedHead = D.page.getByRole('heading', { name: '등록되지 않은 패스키예요' });
if (!(await deniedHead.waitFor({ timeout: 8000 }).then(() => true).catch(() => false))) {
  await D.page.getByRole('button', { name: /패스키로 열기/ }).click();
  await deniedHead.waitFor();
}
const unk = (await D.page.evaluate(() => window.__signals)).find((x) => x.k === 'signalUnknownCredential');
await shot(D.page, '10-지운패스키-기기에도-알림');
check('지운 패스키로 로그인하면 거절하고, 기기에도 이 패스키는 없다고 알림 (Signal API)', unk?.o.credentialId === key1.id,
  `signalUnknownCredential({ credentialId: ${(unk?.o.credentialId || '').slice(0, 10)}… }) = 지운 노트북 패스키 · screens/10-지운패스키-기기에도-알림.png`);
await ctxD.close();

// ── 업그레이드: 비공개 메모 쓰기·고치기·지우기 ──
md();
md('### 비공개 메모 쓰기·고치기·지우기');
const sidA3 = await sidOf(ctxA);
const aBefore = (await req('A의 항목 수 (전)', 'GET', '/api/private/items', { sid: sidA3, expect: 200 })).data.count;
await req('로그인 없이 메모 쓰기 → 거절', 'POST', '/api/private/items', { body: { title: 'x', text: 'y' }, expect: 401 });
await req('제목 없이 메모 쓰기 → 거절', 'POST', '/api/private/items', { sid: sidB, body: { text: 'y' }, expect: 400 });
const made = await req('B가 메모 쓰기 (본문에 A의 user_id를 섞어 보냄)', 'POST', '/api/private/items',
  { sid: sidB, body: { kind: 'MEMO', title: 'B가 직접 쓴 가상 메모', text: '테스트용 가상 내용', user_id: 'A의-아이디', user: '주인' }, expect: 201 });
const bItemId = made.data.item.id;
const bList = (await req('B의 목록에 새 메모가 있음', 'GET', '/api/private/items', { sid: sidB, expect: 200 })).data.items;
const aAfter = (await req('A의 목록은 그대로 (본문의 user 값은 무시됨)', 'GET', '/api/private/items', { sid: sidA3, expect: 200 })).data;
check('메모의 주인은 세션으로만 정함: 본문에 남의 user_id를 넣어도 내 메모가 됨', bList.some((x) => x.id === bItemId) && aAfter.count === aBefore && !aAfter.items.some((x) => x.id === bItemId),
  `B 목록에 있음, A 항목 수 ${aBefore} → ${aAfter.count}`);
await req('A가 B의 메모 고치기 → 거절', 'PATCH', `/api/private/items/${bItemId}`, { sid: sidA3, body: { title: '빼앗음', text: 'x' }, expect: 403 });
await req('A가 B의 메모 지우기 → 거절', 'DELETE', `/api/private/items/${bItemId}`, { sid: sidA3, expect: 403 });
const still = (await req('B의 메모는 그대로', 'GET', `/api/private/items/${bItemId}`, { sid: sidB, expect: 200 })).data.item;
check('다른 계정은 내 메모를 고치거나 지울 수 없음', still.title === 'B가 직접 쓴 가상 메모', `제목 그대로: ${still.title}`);
await req('B가 자기 메모를 목록 형식으로 고치기', 'PATCH', `/api/private/items/${bItemId}`, { sid: sidB, body: { kind: 'TODO', title: '<b>굵게</b> 할 일', list: ['하나', '둘'] }, expect: 200 });
await B1.page.goto(`${BASE}/private`);
await B1.page.locator('.item h3', { hasText: '<b>굵게</b> 할 일' }).waitFor();
const bTags = await B1.page.evaluate(() => document.querySelectorAll('.item h3 b').length);
check('메모 제목의 HTML도 글자로만 보임 (XSS 방지)', bTags === 0, `만들어진 b 태그 ${bTags}개`);
await B1.page.locator('[data-act=new-item]').click();
await B1.page.fill('#it-title', '화면에서 쓴 가상 메모');
await B1.page.fill('#it-body', '- 화면 항목 1\n- 화면 항목 2');
await B1.page.locator('dialog[open] button[value=ok]').click();
await B1.page.locator('.item h3', { hasText: '화면에서 쓴 가상 메모' }).waitFor();
await shot(B1.page, '11-메모-쓰기');
check('화면에서 메모를 쓰면 목록 맨 위에 보임', true, 'screens/11-메모-쓰기.png');
await req('B가 자기 메모 지우기', 'DELETE', `/api/private/items/${bItemId}`, { sid: sidB, expect: 200 });
await req('지운 메모 → 없음', 'GET', `/api/private/items/${bItemId}`, { sid: sidB, expect: 404 });

// ── 업그레이드: 패스키 자동완성 로그인 ──
md();
md('### 패스키 자동완성 로그인');
{
  const { credentials: acs } = await A2.cdp.send('WebAuthn.getCredentials', { authenticatorId: A2.authenticatorId });
  const ctxF = await browser.newContext();
  const F = await newPage(ctxF, 'A-자동완성');
  await F.cdp.send('WebAuthn.addCredential', { authenticatorId: F.authenticatorId, credential: acs[0] });
  await F.page.goto(`${BASE}/private`);
  // 아무 버튼도 누르지 않는다. 잠금 화면이 띄운 자동완성 요청(mediation: conditional)에 인증기가 답하면 바로 열린다
  const opened = await F.page.getByText('님의 비공개 영역').waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  check('패스키 자동완성 로그인: 버튼을 누르지 않아도 입력 칸의 패스키 추천으로 열림', opened,
    `버튼 클릭 0번 · 열림=${opened} (가상 인증기는 추천 목록에서 고르는 동작을 자동으로 함)`);
  if (opened) await shot(F.page, '12-자동완성으로-열림');
  await ctxF.close();
}
await shot(A2.page, '09-기기목록-보안기록');
check('비공개 화면에 로그인된 기기·최근 보안 기록이 보임', true, 'screens/09-기기목록-보안기록.png');
md();

// ── 업그레이드 4: 한 번 더 확인 · 자동 잠금 · 지원 현황 보드 ──
md('## 업그레이드: 한 번 더 확인 · 자리 비움 자동 잠금 · 지원 현황 보드');
md();
md('### 한 번 더 확인 (중요한 작업 전 재인증)');
/** B의 가장 최근 인증기를 복사한 새 탭을 B 브라우저(ctxB) 안에 만든다 (세션 쿠키 공유) */
async function bTab(name) {
  const { credentials: c } = await lastB.cdp.send('WebAuthn.getCredentials', { authenticatorId: lastB.authenticatorId });
  const p = await newPage(ctxB, name);
  await p.cdp.send('WebAuthn.addCredential', { authenticatorId: p.authenticatorId, credential: c[0] });
  lastB = p;
  return p;
}
// B 세션이 "확인한 지 10분 지난" 상태가 되게 시각만 되돌린다
d1(`UPDATE sessions SET verified_at = ${Date.now() - 10 * 60 * 1000} WHERE id_hash = '${hashOf(sidB)}'`);
const meOld = (await req('B의 세션 정보: 한 번 더 확인이 필요한 상태', 'GET', '/api/me', { sid: sidB, expect: 200 })).data;
check('확인한 지 5분이 지나면 서버가 "중요한 작업 가능"을 주지 않음', meOld.stepUpUntil === null, `stepUpUntil=${meOld.stepUpUntil}`);
await req('확인 없이 패스키 추가 시작 → 거절', 'POST', '/api/register/options', { sid: sidB, body: { label: '몰래 추가' }, expect: 401 });
await req('확인 없이 다른 기기 모두 로그아웃 → 거절', 'POST', '/api/sessions/revoke-others', { sid: sidB, expect: 401 });
await req('확인 없이 세션 연장 → 거절', 'POST', '/api/reauth/extend', { sid: sidB, expect: 401 });
const delNoAuth = await req('확인 없이 패스키 삭제 → 거절', 'DELETE', `/api/passkeys/${encodeURIComponent(keysB[0].id)}`, { sid: sidB, expect: 401 });
check('중요한 작업은 확인한 지 5분 안에만 됨 (401 reauth_required)', delNoAuth.data.error === 'reauth_required', `error=${delNoAuth.data.error}`);
await req('로그인 없이 한 번 더 확인 시작 → 거절', 'POST', '/api/reauth/options', { expect: 401 });

// 다른 계정(A)의 패스키로 B 세션의 확인을 통과하려 함: 받은 옵션에서 allowCredentials 를 지우고 A의 키로 서명
{
  const { credentials: ac } = await A2.cdp.send('WebAuthn.getCredentials', { authenticatorId: A2.authenticatorId });
  const M = await newPage(ctxB, 'B브라우저에-A의-키');
  await M.cdp.send('WebAuthn.addCredential', { authenticatorId: M.authenticatorId, credential: ac[0] });
  await M.page.goto(`${BASE}/`);
  const wrong = await M.page.evaluate(async () => {
    const W = window.SimpleWebAuthnBrowser || null;
    const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })
      .then(async (r) => ({ status: r.status, data: await r.json() }));
    const o = (await post('/api/reauth/options')).data;
    const cred = await navigator.credentials.get({ publicKey: { challenge: Uint8Array.from(atob(o.challenge.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - o.challenge.length % 4) % 4)), (c) => c.charCodeAt(0)), rpId: o.rpId, userVerification: 'required' } });
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const response = { id: cred.id, rawId: b64(cred.rawId), type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: b64(cred.response.clientDataJSON), authenticatorData: b64(cred.response.authenticatorData), signature: b64(cred.response.signature), userHandle: cred.response.userHandle ? b64(cred.response.userHandle) : undefined } };
    return post('/api/reauth/verify', { response });
  });
  check('다른 계정의 패스키로는 한 번 더 확인을 통과할 수 없음 (403)', wrong.status === 403 && wrong.data.error === 'wrong_account',
    `POST /api/reauth/verify → ${wrong.status} ${short(wrong.data)}`);
  await M.page.close();
}

// 화면: "시간 연장"을 누르면 지문·얼굴 확인이 뜨고, 통과하면 연장된다
const BR = await bTab('B-재확인');
await BR.page.goto(`${BASE}/private`);
await BR.page.getByText('님의 비공개 영역').waitFor();
await BR.page.getByText('중요한 작업은 한 번 더 확인').waitFor();
const reqs = [];
BR.page.on('request', (r) => { if (r.url().includes('/api/')) reqs.push(r.method() + ' ' + new URL(r.url()).pathname); });
await BR.page.locator('[data-act=extend]').click();
await BR.page.getByText('세션을 연장했어요').waitFor();
await BR.page.getByText('중요한 작업 바로 가능').waitFor();
await shot(BR.page, '13-한번더확인-연장');
const flow = reqs.filter((x) => /reauth/.test(x));
check('화면: 연장 → 거절(401) → 지문·얼굴 확인 → 다시 보내 성공', flow.join(' → ') === 'POST /api/reauth/extend → POST /api/reauth/options → POST /api/reauth/verify → POST /api/reauth/extend',
  flow.join(' → ') + ' · screens/13-한번더확인-연장.png');
const vAt = d1(`SELECT verified_at FROM sessions WHERE id_hash = '${hashOf(sidB)}'`)[0].verified_at;
check('확인에 성공하면 그 세션의 확인 시각만 새로 적힘 (새 세션을 열지 않음)', Date.now() - vAt < 60 * 1000 && (await sidOf(ctxB)) === sidB,
  `verified_at ${Math.round((Date.now() - vAt) / 1000)}초 전 · 쿠키 그대로`);
// 같은 확인 응답을 다시 보내면 거절 (챌린지 재사용)
const replay = await BR.page.evaluate(async () => {
  const W = window.SimpleWebAuthnBrowser;
  const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })
    .then(async (r) => ({ status: r.status, data: await r.json() }));
  const o = (await post('/api/reauth/options')).data;
  const response = await W.startAuthentication({ optionsJSON: o });
  const first = await post('/api/reauth/verify', { response });
  const second = await post('/api/reauth/verify', { response });
  return { first, second };
});
check('한 번 더 확인 응답을 다시 보내면 거절 (챌린지는 한 번만)', replay.first.status === 200 && replay.second.status === 400,
  `1회 ${replay.first.status} · 같은 응답 2회 ${replay.second.status} ${short(replay.second.data)}`);
const evs = (await req('B의 보안 기록', 'GET', '/api/activity', { sid: sidB, expect: 200 })).data.events;
check('보안 기록에 한 번 더 확인 성공·실패와 연장이 남음', evs.some((e) => e.kind === 'reauth' && e.ok) && evs.some((e) => e.kind === 'reauth' && !e.ok && e.reason === 'wrong_account') && evs.some((e) => e.kind === 'extend_session'),
  evs.filter((e) => /reauth|extend/.test(e.kind)).map((e) => `${e.kind}${e.ok ? '' : ' 실패(' + e.reason + ')'}`).join(' · '));

md();
md('### 지원 현황 보드');
const sidA4 = await sidOf(ctxA);
const appsA = (await req('A의 지원 카드', 'GET', '/api/private/applications', { sid: sidA4, expect: 200 })).data.applications;
const appsB = (await req('B의 지원 카드', 'GET', '/api/private/applications', { sid: sidB, expect: 200 })).data.applications;
check('두 계정의 지원 카드가 서로 다름', appsA.length > 0 && appsB.length > 0 && !appsA.some((a) => appsB.some((b) => b.id === a.id)),
  `A ${appsA.map((a) => a.company).join(', ')} / B ${appsB.map((a) => a.company).join(', ')}`);
await req('로그인 없이 지원 카드 목록 → 거절', 'GET', '/api/private/applications', { expect: 401 });
await req('없는 단계로 추가 → 거절', 'POST', '/api/private/applications', { sid: sidB, body: { company: 'x', role: 'y', stage: 'hacked' }, expect: 400 });
const madeApp = await req('B가 카드 추가 (본문에 A의 user_id 섞음, 회사 이름에 HTML)', 'POST', '/api/private/applications',
  { sid: sidB, body: { company: '<img src=x onerror=alert(1)>가상랩', role: '보안 엔지니어', stage: 'interest', dueOn: '2027-01-15', focus: '가상 내용', user_id: 'A의-아이디' }, expect: 201 });
const apId = madeApp.data.application.id;
await req('A가 B의 카드 고치기 → 거절', 'PATCH', `/api/private/applications/${apId}`, { sid: sidA4, body: { stage: 'closed' }, expect: 403 });
await req('A가 B의 카드 지우기 → 거절', 'DELETE', `/api/private/applications/${apId}`, { sid: sidA4, expect: 403 });
const aAppsAfter = (await req('A의 카드 수 그대로', 'GET', '/api/private/applications', { sid: sidA4, expect: 200 })).data.applications;
check('지원 카드도 주인은 세션으로만 정하고, 남의 카드는 고치거나 지울 수 없음', aAppsAfter.length === appsA.length, `A ${appsA.length} → ${aAppsAfter.length}장`);
await BR.page.goto(`${BASE}/private`);
await BR.page.locator('.app-card', { hasText: '가상랩' }).waitFor();
const imgs = await BR.page.evaluate(() => document.querySelectorAll('.board img').length);
check('카드의 HTML도 글자로만 보임 (XSS 방지)', imgs === 0, `만들어진 img 태그 ${imgs}개`);
await BR.page.locator('.app-card', { hasText: '가상랩' }).locator('[data-act=move-app]').click();
await BR.page.locator('.app-card[data-stage=applied]', { hasText: '가상랩' }).waitFor();
await shot(BR.page, '14-지원현황-보드');
check('화면에서 화살표로 단계를 옮기면 서버에도 저장됨', true, '관심 → 지원함 · screens/14-지원현황-보드.png');
// 기기 폭마다 배치가 바뀌는지: 휴대폰·태블릿·노트북 폭으로 찍어서 가로 넘침이 없는지 본다
for (const [w, h, name] of [[375, 812, '휴대폰'], [768, 1024, '태블릿'], [1280, 900, '노트북']]) {
  await BR.page.setViewportSize({ width: w, height: h });
  await BR.page.waitForTimeout(200);
  const over = await BR.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await shot(BR.page, `16-폭-${w}-${name}`);
  check(`${name} 폭(${w}px)에서 화면이 가로로 넘치지 않음`, over <= 0, `넘친 폭 ${over}px · screens/16-폭-${w}-${name}.png`);
}
await req('B가 자기 카드 지우기', 'DELETE', `/api/private/applications/${apId}`, { sid: sidB, expect: 200 });

md();
md('### 자리 비움 자동 잠금');
// 서버: 마지막 요청 뒤 15분이 지난 세션은 거절하고 지운다
const ctxI = await browser.newContext();
{
  const { credentials: c } = await lastB.cdp.send('WebAuthn.getCredentials', { authenticatorId: lastB.authenticatorId });
  const p = await newPage(ctxI, 'B-오래-비운-기기');
  await p.cdp.send('WebAuthn.addCredential', { authenticatorId: p.authenticatorId, credential: c[0] });
  await p.page.goto(`${BASE}/private`);
  await loginInPage(p);
  lastB = p;
}
const sidIdle = await sidOf(ctxI);
await req('방금 연 기기 세션 → 성공', 'GET', '/api/private/items', { sid: sidIdle, expect: 200 });
d1(`UPDATE sessions SET last_seen_at = ${Date.now() - 16 * 60 * 1000} WHERE id_hash = '${hashOf(sidIdle)}'`);
await req('16분 동안 요청이 없던 세션 → 거절', 'GET', '/api/private/items', { sid: sidIdle, expect: 401 });
const idleRow = d1(`SELECT COUNT(*) AS n FROM sessions WHERE id_hash = '${hashOf(sidIdle)}'`)[0].n;
check('자리 비움(15분)이 지난 세션은 서버가 거절하고 지움', idleRow === 0, `남은 세션 행 ${idleRow}개`);

// 화면: 시계를 앞으로 돌려 10분 동안 아무것도 안 한 상황을 만든다
{
  const { credentials: c } = await lastB.cdp.send('WebAuthn.getCredentials', { authenticatorId: lastB.authenticatorId });
  const ctxL = await browser.newContext();
  const L = await newPage(ctxL, 'B-자리비움-화면');
  await L.cdp.send('WebAuthn.addCredential', { authenticatorId: L.authenticatorId, credential: c[0] });
  await L.page.goto(`${BASE}/private`);
  await loginInPage(L);
  lastB = L;
  const sidL = await sidOf(ctxL);
  await L.page.clock.install();
  await L.page.goto(`${BASE}/private`);
  await L.page.getByText('님의 비공개 영역').waitFor();
  await L.page.clock.fastForward('09:05');
  await L.page.locator('#idle-warn:not([hidden])').waitFor();
  await shot(L.page, '15-자리비움-경고');
  await L.page.clock.fastForward('01:00');
  await L.page.getByText('자동으로 잠갔어요').waitFor();
  await L.page.waitForTimeout(500);
  await req('자동으로 잠긴 화면의 세션 쿠키 → 거절 (서버 세션도 끝남)', 'GET', '/api/private/items', { sid: sidL, expect: 401 });
  check('화면: 10분 동안 아무것도 안 하면 1분 전에 경고하고, 잠그면서 서버 세션도 끝냄', true, 'screens/15-자리비움-경고.png');
  await ctxL.close();
}
md();

// ── 보안 헤더 ─────────────────────────────────────────────
md('## 모든 페이지 보안 헤더 (CSP·HSTS·권한)');
for (const p of ['/', '/resume', '/private']) {
  const r = await fetch(BASE + p);
  const csp = r.headers.get('content-security-policy') || '';
  const scriptSrc = (csp.match(/script-src ([^;]*)/) || [])[1] || '';
  const ok = scriptSrc.trim() === "'self'" && /frame-ancestors 'none'/.test(csp) && !!r.headers.get('permissions-policy') && !!r.headers.get('strict-transport-security');
  check(`${p}: 같은 사이트 스크립트만 실행, 끼워 넣기 금지, HSTS, 권한 제한`, ok,
    `script-src ${scriptSrc} · HSTS ${r.headers.get('strict-transport-security')} · Permissions-Policy ${(r.headers.get('permissions-policy') || '').slice(0, 40)}…`);
}
{
  const ctxH = await browser.newContext();
  const pg = await ctxH.newPage();
  const violations = [];
  pg.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text().slice(0, 120)); });
  await pg.goto(`${BASE}/`);
  await pg.locator('[data-page="2"]').first().click();
  const page2 = await pg.locator('#page-2').isVisible();
  await pg.goto(`${BASE}/resume`);
  await pg.goto(`${BASE}/private`);
  await pg.getByRole('button', { name: /패스키로 열기/ }).waitFor();
  check('공개 페이지·이력서·비공개 화면이 CSP 아래에서 그대로 동작하고 위반 0건', page2 && violations.length === 0,
    `자기소개서 넘기기 동작=${page2} · CSP 위반 ${violations.length}건${violations.length ? ': ' + violations.join(' / ') : ''}`);
  await ctxH.close();
}
md();

// ── ⑤ 보안 보강 ───────────────────────────────────────────
md('## ⑤ 보안 보강: 요청 크기·횟수 제한');
await req('16KB가 넘는 본문 → 거절', 'POST', '/api/login/verify', { raw: JSON.stringify({ response: 'x'.repeat(20000) }), expect: 413 });
await req('다른 사이트(Origin)에서 보낸 요청 → 거절', 'POST', '/api/login/options', { origin: 'https://evil.example', expect: 403 });
let hit = null;
// 1분 단위로 세므로, 하나씩 보내다 분이 바뀌면 둘로 나뉘어 세어진다. 20개씩 한꺼번에 보내 몇 초 안에 끝낸다
for (let batch = 0, sent = 0; batch < 8 && !hit; batch++) {
  const rs = await Promise.all(Array.from({ length: 20 }, () => fetch(BASE + '/api/login/options', { method: 'POST', headers: { Origin: BASE } })));
  for (const r of rs) {
    sent++;
    if (r.status === 429 && !hit) hit = { i: sent, retry: r.headers.get('Retry-After'), body: await r.text() };
  }
}
check('로그인 없이 인증 요청을 계속 보내면 429로 막힘', !!hit, hit ? `이번 1분 안에 ${hit.i}번째 연속 요청에서 429 · Retry-After=${hit.retry}초 · ${hit.body}` : '160번까지 막히지 않음');
md();

// ── ⑥ 실제 주소 (읽기 전용) ───────────────────────────────
if (TARGET === 'test') {
  md(`## ⑥ 실제 주소 확인 (읽기 전용, ${PROD})`);
  md('실제 계정(본인·테스터)과 자료는 건드리지 않고, 로그인 없이 할 수 있는 요청만 보냈어요.');
  const home = await (await fetch(PROD + '/')).text();
  check('첫 화면은 공개 소개 페이지 (C10, C11)', home.includes('여기까지 공개') && home.includes('<title>'), `HTML ${home.length}바이트, 과제 1 내용 + 공개·비공개 경계`);
  const psrc = await (await fetch(PROD + '/private')).text();
  const pleak = ['로그 분석 대시보드', '가상보안', '회고', '읽을 책', '여행 계획'].filter((w) => psrc.includes(w));
  check('실제 /private 소스에 비공개 내용 없음 (C18)', pleak.length === 0, `소스 ${psrc.length}바이트`);
  await req('로그인 없이 비공개 목록', 'GET', '/api/private/items', { base: PROD, expect: 401 });
  await req('로그인 없이 비공개 항목 a-1', 'GET', '/api/private/items/a-1', { base: PROD, expect: 401 });
  await req('로그인 없이 패스키 목록', 'GET', '/api/passkeys', { base: PROD, expect: 401 });
  await req('새 계정 가입 시도 → 가입 닫힘', 'POST', '/api/register/options', { base: PROD, body: { displayName: '새사람', label: 'x' }, expect: 403 });
  await req('다른 사이트에서 보낸 요청', 'POST', '/api/login/options', { base: PROD, origin: 'https://evil.example', expect: 403 });
  const o1 = (await req('실제 주소 로그인 옵션 1회', 'POST', '/api/login/options', { base: PROD, expect: 200 })).data;
  const o2 = (await req('실제 주소 로그인 옵션 2회', 'POST', '/api/login/options', { base: PROD, expect: 200 })).data;
  check('실제 주소도 로그인 챌린지가 매번 다르고 rpId가 실제 도메인', o1.challenge !== o2.challenge && o1.rpId === new URL(PROD).host, `rpId=${o1.rpId}`);
  md();
}

// ── 요약 ──────────────────────────────────────────────────
const ok = results.filter((r) => r.pass).length;
const i = log.indexOf('- RESULT_LINE');
log[i] = `- **결과: ${ok}/${results.length} 통과**`;
writeFileSync(`${OUT}/검증기록.md`, log.join('\n') + '\n');
console.log(`${TARGET}: ${ok}/${results.length} 통과 → ${OUT}/검증기록.md`);
results.filter((r) => !r.pass).forEach((r) => console.log('실패:', r.label));
await browser.close();
process.exit(ok === results.length ? 0 : 1);
