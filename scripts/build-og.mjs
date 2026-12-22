/* 공유 미리보기 이미지(public/og.png, 1200x630)와 흐름도 미리보기를 만든다: node scripts/build-og.mjs */
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const photo = 'data:image/jpeg;base64,' + readFileSync('public/images/profile.jpg').toString('base64');
const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">
<style>
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;font-family:Pretendard,sans-serif;background:#f1f5f9;display:grid;place-items:center}
.card{width:1080px;height:520px;background:#fff;border-radius:28px;box-shadow:0 20px 60px rgba(15,23,42,.12);padding:64px 72px;display:grid;grid-template-columns:200px 1fr;gap:56px;align-items:center;position:relative;overflow:hidden}
.card:before{content:"";position:absolute;inset:0 0 auto 0;height:10px;background:#2563eb}
img{width:200px;height:266px;object-fit:cover;border-radius:18px}
.k{font:700 22px ui-monospace,Consolas,monospace;color:#2563eb;letter-spacing:.04em}
h1{font-size:72px;font-weight:800;color:#0f172a;margin:10px 0 6px}
.role{font-size:34px;font-weight:700;color:#2563eb}
p{font-size:26px;color:#475569;margin-top:22px;line-height:1.45}
.tags{display:flex;gap:12px;margin-top:28px}.tags span{font-size:20px;font-weight:700;padding:8px 16px;border-radius:999px;background:#eff6ff;color:#1d4ed8}
.lock{position:absolute;right:56px;top:52px;font:700 18px ui-monospace,Consolas,monospace;color:#0f172a;border:2px solid #0f172a;border-radius:999px;padding:6px 14px}
</style></head><body><div class="card"><img src="${photo}" alt="">
<div><div class="k">// ABOUT ME</div><h1>김수현</h1><div class="role">보안 솔루션 엔지니어 지원</div>
<p>자기소개 · 이력서 PDF · 패스키로만 열리는 본인 전용 영역</p>
<div class="tags"><span>WebAuthn 패스키</span><span>비밀번호 없음</span><span>이력서 다운로드</span></div></div>
<div class="lock">🔒 PASSKEY</div></div></body></html>`;
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.screenshot({ path: 'public/og.png' });
const p2 = await browser.newPage({ viewport: { width: 960, height: 760 } });
await p2.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/docs/flow.svg');
await p2.screenshot({ path: process.argv[2] || 'flow-preview.png' });
await browser.close();
console.log('og.png 완료');
