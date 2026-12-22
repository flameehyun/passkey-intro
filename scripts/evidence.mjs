/*
 * 검증 기록 자동 생성 (카드 5 ④ "안 열리는 것을 확인한 기록")
 *
 *   npm run dev            (다른 창에서 로컬 서버 실행, 빈 DB 기준)
 *   npm run evidence       → evidence/검증기록.md, evidence/screens/*.png
 *
 * 실제 지문 대신 브라우저의 "가상 인증기"(Chrome DevTools WebAuthn)를 씁니다.
 * 가상 인증기도 진짜 키 쌍을 만들고 서명하므로, 서버 쪽 검증은 실제 기기와 똑같이 돕니다.
 * 세션 쿠키 값은 기록에 앞 4글자만 남기고 가립니다 (T08-C34).
 */
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:8787';
const OUT = 'evidence';
mkdirSync(`${OUT}/screens`, { recursive: true });

const log = [];
const results = [];
const md = (s = '') => log.push(s);
const mask = (v) => (v ? `${v.slice(0, 4)}…(가림)` : '(없음)');
const short = (o) => {
  const s = JSON.stringify(o);
  return s.length > 300 ? s.slice(0, 300) + '…(생략)' : s;
};

/** 기록을 남기는 요청: 쿠키는 가려서 적는다 */
async function req(label, method, path, { sid, body, expect } = {}) {
  const headers = { Origin: BASE };
  if (sid) headers.Cookie = `__Host-sid=${sid}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text.slice(0, 200); }
  const pass = expect === undefined || res.status === expect;
  md(`- ${pass ? '✅' : '❌'} **${label}**`);
  md(`  - 요청: \`${method} ${path}\` · 쿠키: \`__Host-sid=${mask(sid)}\`${body ? ` · 본문: \`${short(body)}\`` : ''}`);
  md(`  - 응답: **${res.status}** \`${short(data)}\`${expect !== undefined ? ` (기대 ${expect})` : ''}`);
  results.push({ label, pass });
  return { status: res.status, data };
}
const check = (label, ok, detail = '') => {
  md(`- ${ok ? '✅' : '❌'} **${label}**${detail ? ` — ${detail}` : ''}`);
  results.push({ label, pass: ok });
};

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
  page.on('dialog', (d) => d.dismiss());
  return { page, cdp, authenticatorId, name };
}
const sidOf = async (context) => (await context.cookies(BASE)).find((c) => c.name === '__Host-sid')?.value;
const shot = (page, file) => page.screenshot({ path: `${OUT}/screens/${file}.png`, fullPage: true });

async function signup(p, displayName, keyName) {
  await p.page.goto(`${BASE}/private`);
  await p.page.getByRole('button', { name: /이 기기에 패스키 만들기/ }).click();
  await p.page.fill('#dn', displayName);
  await p.page.fill('#kn', keyName);
  await p.page.getByRole('button', { name: /패스키 만들기/ }).last().click();
  await p.page.getByText('님의 비공개 영역').waitFor();
}

/** 브라우저 안에서 로그인 의식을 직접 돌리고, 검증 요청 본문을 돌려준다 */
async function loginInPage(p) {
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

md('# 검증 기록');
md();
md(`- 대상: \`${BASE}\``);
md(`- 만든 시각: ${new Date().toISOString()}`);
md('- 인증기: 브라우저 가상 인증기(Chrome DevTools WebAuthn). 계정·기기마다 따로 만든 키 쌍을 씀');
md('- 세션 쿠키(`__Host-sid`) 값은 앞 4글자만 남기고 가렸어요.');
md();

// ── 0. 계정 두 개 만들기 ──────────────────────────────────
const ctxA = await browser.newContext();
const ctxB = await browser.newContext();
const A1 = await newPage(ctxA, 'A-노트북');
const B1 = await newPage(ctxB, 'B-보안키');

md('## 0. 준비: 계정 A(주인), B(테스터) 만들기');
await signup(A1, '주인', '노트북 Windows Hello');
await signup(B1, '테스터', '테스트 보안 키');
check('두 계정 모두 패스키로 가입', true, '계정 A는 "노트북 Windows Hello", 계정 B는 "테스트 보안 키"');
if (BASE.includes('localhost')) {
  execSync('npx wrangler d1 execute passkey-intro --local --file seed/items.sql', { stdio: 'ignore' });
  check('가상 비공개 항목 넣기 (seed/items.sql)', true, 'A 4건, B 3건');
}
await A1.page.reload(); await A1.page.getByText('비공개 항목').first().waitFor();
await shot(A1.page, '01-A-로그인후');
await B1.page.reload(); await B1.page.getByText('비공개 항목').first().waitFor();
await shot(B1.page, '02-B-로그인후');
let sidA = await sidOf(ctxA);
let sidB = await sidOf(ctxB);
md();

// ── ① 로그인 없이 열기 ────────────────────────────────────
md('## ① 로그인 없이 비공개 자료 열기 (T08-C15~C18)');
await req('로그인 없이 목록 요청 → 거절', 'GET', '/api/private/items', { expect: 401 });
await req('로그인 없이 항목 하나 요청 → 거절', 'GET', '/api/private/items/a-1', { expect: 401 });
await req('A로 로그인한 뒤 같은 목록 요청 → 성공', 'GET', '/api/private/items', { sid: sidA, expect: 200 });
const src = await (await fetch(`${BASE}/private`)).text();
const leaked = ['로그 분석 대시보드', '가상보안', '회고', '읽을 책'].filter((w) => src.includes(w));
check('비공개 페이지 소스(HTML)에 비공개 내용이 없음', leaked.length === 0, leaked.length ? `발견: ${leaked}` : `소스 ${src.length}바이트, 항목 제목 0건`);
const anon = await browser.newContext();
const anonPage = await anon.newPage();
await anonPage.goto(`${BASE}/private`);
await anonPage.getByText('패스키로 열기').waitFor();
await shot(anonPage, '03-로그인없이-잠금화면');
check('로그인 없이 /private 를 열면 잠금 화면만 보임', true, 'screens/03-로그인없이-잠금화면.png');
md();

// ── ② 다른 사람 자료·패스키 ───────────────────────────────
md('## ② 다른 계정의 자료와 패스키 (T08-C36~C41)');
const beforeA = (await req('A의 목록 (전)', 'GET', '/api/private/items', { sid: sidA, expect: 200 })).data.count;
const beforeB = (await req('B의 목록 (전)', 'GET', '/api/private/items', { sid: sidB, expect: 200 })).data.count;
await req('A 세션으로 B의 항목 b-1 요청 → 거절', 'GET', '/api/private/items/b-1', { sid: sidA, expect: 403 });
await req('B 세션으로 A의 항목 a-1 요청 → 거절', 'GET', '/api/private/items/a-1', { sid: sidB, expect: 403 });
await req('A 세션으로 자기 항목 a-1 요청 → 성공 (비교용)', 'GET', '/api/private/items/a-1', { sid: sidA, expect: 200 });
const sneaky = await req('B 세션으로 주소에 user=주인 을 붙여 요청 → B 것만 옴', 'GET', '/api/private/items?user=%EC%A3%BC%EC%9D%B8', { sid: sidB, expect: 200 });
check('주소에 다른 계정 이름을 넣어도 무시됨', sneaky.data.owner === '테스터' && sneaky.data.items.every((i) => i.id.startsWith('b-')), `owner=${sneaky.data.owner}, ids=${sneaky.data.items.map((i) => i.id)}`);
const keysB = (await req('B의 패스키 목록', 'GET', '/api/passkeys', { sid: sidB, expect: 200 })).data.passkeys;
await req('A 세션으로 B의 패스키 삭제 시도 → 거절', 'DELETE', `/api/passkeys/${encodeURIComponent(keysB[0].id)}`, { sid: sidA, expect: 403 });
const afterA = (await req('A의 목록 (후)', 'GET', '/api/private/items', { sid: sidA, expect: 200 })).data.count;
const afterB = (await req('B의 목록 (후)', 'GET', '/api/private/items', { sid: sidB, expect: 200 })).data.count;
check('거절 전후 항목 수가 같음', beforeA === afterA && beforeB === afterB, `A ${beforeA}→${afterA}건, B ${beforeB}→${afterB}건`);
md('- 거절하는 코드 위치: `src/routes/private.ts` 의 `if (row.user_id !== me.id) return fail(c, 403, \'forbidden\')`, `src/routes/passkeys.ts` 의 같은 검사');
md();

// ── ③ 챌린지 재사용, 서명 위조 ────────────────────────────
md('## ③ 로그인 챌린지 다시 쓰기 (T08-C27~C31)');
const l1 = await loginInPage(A1);
const l2 = await loginInPage(A1);
check('로그인할 때마다 챌린지가 새로 나옴', l1.challenge !== l2.challenge, `1회: ${l1.challenge.slice(0, 10)}… / 2회: ${l2.challenge.slice(0, 10)}…`);
check('첫 번째 검증 요청 → 성공', l1.first.status === 200, `POST /api/login/verify → ${l1.first.status} ${short(l1.first.data)}`);
await req('같은 응답(같은 챌린지)을 그대로 다시 보냄 → 거절', 'POST', '/api/login/verify', { body: { response: l1.response }, expect: 400 });
// 서명 위조: 새 챌린지로 서명을 받은 뒤 서명 마지막 글자를 바꿔 보낸다
const forged = await A1.page.evaluate(async () => {
  const W = window.SimpleWebAuthnBrowser;
  const o = await fetch('/api/login/options', { method: 'POST' }).then((r) => r.json());
  const response = await W.startAuthentication({ optionsJSON: o });
  const s = response.response.signature;
  response.response.signature = s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA');
  const r = await fetch('/api/login/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ response }) });
  return { status: r.status, data: await r.json() };
});
check('서명을 바꿔 보냄 → 저장된 공개키로 검증 실패', forged.status === 400 && forged.data.error === 'verification_failed', `POST /api/login/verify → ${forged.status} ${short(forged.data)}`);
md();

// ── 로그아웃 ──────────────────────────────────────────────
md('## 로그아웃한 세션 다시 쓰기 (T08-C32~C34)');
sidA = await sidOf(ctxA);
await req('로그아웃 전 → 성공', 'GET', '/api/private/items', { sid: sidA, expect: 200 });
await req('로그아웃', 'POST', '/api/logout', { sid: sidA, expect: 200 });
await req('로그아웃한 그 쿠키로 다시 요청 → 거절', 'GET', '/api/private/items', { sid: sidA, expect: 401 });
md();

// ── 등록 취소 ─────────────────────────────────────────────
md('## 패스키 등록 취소 (T08-C25)');
const ctxC = await browser.newContext();
const C1 = await newPage(ctxC, '취소');
await C1.cdp.send('WebAuthn.setUserVerified', { authenticatorId: C1.authenticatorId, isUserVerified: false });
await C1.page.goto(`${BASE}/private`);
await C1.page.getByRole('button', { name: /이 기기에 패스키 만들기/ }).click();
await C1.page.fill('#dn', '취소테스트');
await C1.page.fill('#kn', '취소될 패스키');
await C1.page.getByRole('button', { name: /패스키 만들기/ }).last().click();
await C1.page.getByText(/취소했어요|등록하지 못했어요/).waitFor();
await shot(C1.page, '04-등록취소');
const rows = execSync('npx wrangler d1 execute passkey-intro --local --json --command "SELECT COUNT(*) AS n FROM users WHERE display_name=\'취소테스트\'"').toString();
const n = JSON.parse(rows)[0].results[0].n;
check('취소하면 안내가 뜨고 서버에 아무것도 저장되지 않음', n === 0, `screens/04-등록취소.png · DB의 '취소테스트' 사용자 ${n}명`);
md();

// ── ④ 패스키 두 개, 하나 삭제 ─────────────────────────────
md('## ④ 패스키 두 개 → 하나 삭제 → 지운 패스키로 로그인 (T08-C42~C46)');
// A의 첫 기기로 다시 로그인
await A1.page.goto(`${BASE}/private`);
await A1.page.getByRole('button', { name: /패스키로 열기/ }).click();
await A1.page.getByText('님의 비공개 영역').waitFor();
// 같은 세션의 다른 탭 = 다른 인증기(휴대폰 역할)에서 두 번째 패스키 추가
const A2 = await newPage(ctxA, 'A-휴대폰');
await A2.page.goto(`${BASE}/private`);
await A2.page.getByRole('button', { name: /패스키 추가/ }).click();
await A2.page.fill('#nk', '휴대폰 Google 비밀번호 관리자');
await A2.page.getByRole('button', { name: '만들기' }).click();
await A2.page.getByText('패스키를 추가했어요').waitFor();
await A2.page.waitForTimeout(300);
await shot(A2.page, '05-A-패스키2개');
sidA = await sidOf(ctxA);
const two = (await req('A의 패스키 목록: 2개, 이름·등록 날짜 포함', 'GET', '/api/passkeys', { sid: sidA, expect: 200 })).data.passkeys;
check('패스키 2개가 이름·저장 위치·등록 날짜와 함께 보임', two.length === 2, two.map((k) => `${k.label} / ${k.where} / ${k.createdAt.slice(0, 10)}`).join(' · '));
const key1 = two.find((k) => k.label === '노트북 Windows Hello');
const key2 = two.find((k) => k.label !== '노트북 Windows Hello');
await req('첫 번째 패스키(노트북) 삭제 → 성공', 'DELETE', `/api/passkeys/${encodeURIComponent(key1.id)}`, { sid: sidA, expect: 200 });
await req('남은 하나(휴대폰)마저 지우려 함 → 거절', 'DELETE', `/api/passkeys/${encodeURIComponent(key2.id)}`, { sid: sidA, expect: 409 });
await req('로그아웃', 'POST', '/api/logout', { sid: sidA, expect: 200 });
const withDeleted = await loginInPage(A1);
check('지운 패스키(노트북)로 로그인 → 거절', withDeleted.first.status === 400 && withDeleted.first.data.error === 'unknown_credential', `POST /api/login/verify → ${withDeleted.first.status} ${short(withDeleted.first.data)}`);
const withRemaining = await loginInPage(A2);
check('남은 패스키(휴대폰)로 로그인 → 성공', withRemaining.first.status === 200, `POST /api/login/verify → ${withRemaining.first.status} ${short(withRemaining.first.data)}`);
await A2.page.goto(`${BASE}/private`);
await A2.page.getByText('패스키가 하나뿐이에요').waitFor();
await shot(A2.page, '06-A-패스키1개-경고');
check('패스키가 하나 남으면 화면에 경고가 보임', true, 'screens/06-A-패스키1개-경고.png');
md();

// ── 요약 ──────────────────────────────────────────────────
const ok = results.filter((r) => r.pass).length;
log.splice(6, 0, `- **결과: ${ok}/${results.length} 통과**`, '');
writeFileSync(`${OUT}/검증기록.md`, log.join('\n') + '\n');
console.log(`${ok}/${results.length} 통과`);
results.filter((r) => !r.pass).forEach((r) => console.log('실패:', r.label));
await browser.close();
process.exit(ok === results.length ? 0 : 1);
