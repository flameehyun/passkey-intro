/* 공유 미리보기 이미지(public/og.png, 1200x630)와 흐름도 미리보기를 만든다: node scripts/build-og.mjs */
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const photo = 'data:image/jpeg;base64,' + readFileSync('public/images/profile.jpg').toString('base64');
const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">
<style>
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;font-family:Pretendard,sans-serif;overflow:hidden;display:grid;grid-template-columns:1fr 520px;gap:44px;padding:58px 56px 58px 64px;
 background:#f7f9fd;background-image:linear-gradient(#e6ebf5 1px,transparent 1px),linear-gradient(90deg,#e6ebf5 1px,transparent 1px);background-size:28px 28px}
.pub{display:flex;flex-direction:column}
.top{display:flex;gap:26px;align-items:center}
.top img{width:132px;height:170px;object-fit:cover;object-position:50% 20%;border-radius:18px;box-shadow:0 10px 26px rgba(15,23,42,.14)}
.k{font:700 20px ui-monospace,Consolas,monospace;color:#2a4fd6;letter-spacing:.06em}
h1{font-size:84px;font-weight:800;color:#0f172a;letter-spacing:-.03em;line-height:1;margin-top:10px}
.role{font-size:36px;font-weight:800;color:#2a4fd6;letter-spacing:-.02em;margin-top:30px}
.pub p{font-size:24px;color:#475569;margin-top:16px;line-height:1.5}
.line{margin-top:auto;font:700 18px ui-monospace,Consolas,monospace;color:#64748b;letter-spacing:.04em}
.line b{color:#2a4fd6}
.priv{background:#0f1a2e;border:1px solid #23314f;border-radius:22px;overflow:hidden;box-shadow:0 24px 60px rgba(15,23,42,.28);display:flex;flex-direction:column}
.bar{display:flex;align-items:center;gap:8px;padding:16px 20px;border-bottom:1px solid #23314f;font:600 18px ui-monospace,Consolas,monospace;color:#9fb3d9}
.bar i{width:12px;height:12px;border-radius:50%;background:#f26b6b}.bar i+i{background:#f4c04e}.bar i+i+i{background:#45c07a;margin-right:6px}
.bar b{margin-left:auto;color:#7dd3fc;letter-spacing:.08em}
.body{padding:26px 30px 28px;display:flex;flex-direction:column;flex:1}
.new{align-self:flex-start;font:800 16px ui-monospace,Consolas,monospace;color:#0f1a2e;background:#fbbf24;border-radius:999px;padding:5px 12px;letter-spacing:.08em}
h2{font-size:40px;font-weight:800;color:#fff;margin-top:14px;letter-spacing:-.02em}
.sub{font-size:21px;color:#9fb3d9;margin-top:8px}
ul{list-style:none;padding:0;margin-top:22px;display:grid;gap:10px}
li{display:flex;align-items:center;gap:12px;font-size:22px;font-weight:600;color:#dbe7ff;background:#16233d;border:1px solid #23314f;border-radius:12px;padding:11px 16px}
li span{font:700 14px ui-monospace,Consolas,monospace;color:#7dd3fc;background:#0f2a44;border-radius:6px;padding:3px 8px}
.foot{margin-top:auto;font-size:19px;color:#7dd3fc;font-weight:700}
</style></head><body>
<div class="pub"><div class="top"><img src="${photo}" alt=""><div><div class="k">// ABOUT ME</div><h1>김수현</h1></div></div>
<div class="role">보안 솔루션 엔지니어 지원</div>
<p>자기소개 · 포트폴리오 · 이력서 PDF</p>
<div class="line"><b>PUBLIC</b> 누구나 · <b>PRIVATE</b> 패스키로 본인만</div></div>
<div class="priv"><div class="bar"><i></i><i></i><i></i>~/kim-suhyun/private<b>🔒 LOCKED</b></div>
<div class="body"><span class="new">NEW</span><h2>비공개 영역 추가</h2><div class="sub">비밀번호 없이, 패스키로만 열려요</div>
<ul><li><span>MEMO</span>비공개 메모 쓰기·고치기</li><li><span>BOARD</span>지원 현황 보드</li><li><span>KEYS</span>패스키·로그인된 기기 관리</li></ul>
<div class="foot">Face ID · 지문 · Windows Hello</div></div></div>
</body></html>`;
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.screenshot({ path: 'public/og.png' });
const p2 = await browser.newPage({ viewport: { width: 960, height: 760 } });
await p2.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/docs/flow.svg');
await p2.screenshot({ path: process.argv[2] || 'flow-preview.png' });
await browser.close();
console.log('og.png 완료');
