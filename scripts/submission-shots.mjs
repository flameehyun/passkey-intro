/*
 * 제출문용 실제 주소 캡처 (읽기 전용: 로그인·가입·쓰기 없음)
 * 매번 새 브라우저 창(시크릿과 같음)으로 심사하는 사람이 보는 그대로를 찍는다.
 *   node scripts/submission-shots.mjs
 */
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const PROD = 'https://passkey-intro.flameehyun.workers.dev';
const SRC = 'https://github.com/flameehyun/passkey-intro';
const OUT = 'docs/submission/img';
const facts = {};
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });
const fresh = async (w = 1280, h = 860) => (await browser.newContext({ viewport: { width: w, height: h } })).newPage();

// C03·C10·C11: 결과물 첫 화면 (새 창, 아무 등록 없이)
let p = await fresh();
let res = await p.goto(PROD, { waitUntil: 'networkidle' });
facts.home = { status: res.status(), url: p.url(), passwordInputs: await p.locator('input[type=password]').count() };
await p.screenshot({ path: `${OUT}/p01-첫화면.png` });
// C13: 공개 영역 아래의 비공개 영역 입구 (구분)
const gate = p.locator('#gate-title');
await gate.scrollIntoViewIfNeeded();
await p.waitForTimeout(400);
const gb = await gate.locator('xpath=ancestor::section[1]').boundingBox();
await p.screenshot({ path: `${OUT}/p02-공개비공개-구분.png`, clip: { x: 0, y: Math.max(0, gb.y - 40), width: 1280, height: Math.min(860, gb.height + 80) } });
await p.context().close();

// C15: 로그인 없이 /private
p = await fresh();
res = await p.goto(`${PROD}/private`, { waitUntil: 'networkidle' });
await p.getByText('패스키로 열기').first().waitFor();
facts.private = { status: res.status(), passwordInputs: await p.locator('input[type=password]').count(), itemsShown: await p.locator('.item').count() };
await p.screenshot({ path: `${OUT}/p03-로그인없이-잠금화면.png` });

// C16·C17: 같은 창에서 비공개 자료를 서버에 직접 요청
res = await p.goto(`${PROD}/api/private/items`);
facts.api = { status: res.status(), body: await res.text() };
await p.setContent(`<html><body style="font:15px/1.6 Consolas,monospace;padding:28px;background:#fff">
  <div style="color:#555">새 창 · 로그인 없이 · 주소창에 직접 입력</div>
  <div style="margin-top:10px"><b>GET</b> ${PROD}/api/private/items</div>
  <div style="margin-top:14px;font-size:22px"><b style="color:#c62828">${facts.api.status}</b> Unauthorized</div>
  <pre style="background:#f4f6fb;border:1px solid #dde3f0;border-radius:8px;padding:12px;font-size:16px">${facts.api.body.replace(/</g, '&lt;')}</pre></body></html>`);
await p.screenshot({ path: `${OUT}/p04-직접요청-401.png`, clip: { x: 0, y: 0, width: 1000, height: 220 } });
res = await p.goto(`${PROD}/api/private/items/a-1`);
facts.apiItem = { status: res.status(), body: await res.text() };

// C18: 로그인 없이 받은 /private 페이지 소스
const src = await (await fetch(`${PROD}/private`)).text();
const words = ['가상', '로그 분석', '읽을 책', '여행 계획', '가상보안', '샘플소프트', '회고'];
facts.source = { bytes: src.length, found: words.filter((w) => src.includes(w)) };
await p.setContent(`<html><body style="font:13px/1.5 Consolas,monospace;padding:20px;background:#fff">
  <div style="font:15px sans-serif;margin-bottom:8px"><b>view-source:${PROD}/private</b> (로그인 없이 받은 HTML ${src.length}바이트) · 비공개 항목 제목 검색: <b>${facts.source.found.length}건</b></div>
  <pre style="background:#f8f9fc;border:1px solid #dde3f0;padding:12px;white-space:pre-wrap">${src.replace(/</g, '&lt;')}</pre></body></html>`);
await p.screenshot({ path: `${OUT}/p05-페이지소스.png`, fullPage: true });
await p.context().close();

// C02·C03: 소스 URL을 새 창에서 (로그인 없이)
p = await fresh();
res = await p.goto(SRC, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
facts.source_url = { status: res.status() };
await p.screenshot({ path: `${OUT}/p06-소스저장소.png` });
await p.context().close();

// 휴대폰 폭 첫 화면
p = await fresh(390, 844);
await p.goto(`${PROD}/private`, { waitUntil: 'networkidle' });
await p.screenshot({ path: `${OUT}/p07-휴대폰-잠금화면.png` });
await p.context().close();

writeFileSync(`${OUT}/facts.json`, JSON.stringify(facts, null, 2));
console.log(JSON.stringify(facts));
await browser.close();
