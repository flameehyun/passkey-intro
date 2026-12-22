/*
 * 제출용 PDF 만들기: docs/submission/과제8_제출문.pdf
 * 표지 → 기준 대조표 → 실제 주소 캡처 → 설명서(①~⑥, 짧은 확인 방법) → 검증 화면 → 부록: 검증 기록 전문
 *   node scripts/submission-shots.mjs   (실제 주소 캡처, 먼저)
 *   node scripts/build-submission.mjs
 */
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const DIR = 'docs/submission';
const PROD = 'https://passkey-intro.flameehyun.workers.dev';
const SRC = 'https://github.com/flameehyun/passkey-intro';
const BLOB = `${SRC}/blob/main/`;

// ---------- 아주 작은 마크다운 변환기 (이 저장소 문서에 쓰는 문법만) ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s, base) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, a, u) => `<img alt="${a}" src="${fix(u, base)}">`);
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => `<a href="${link(u, base)}">${t}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  s = s.replace(/(^|[\s(])(https:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}
// 이미지는 PDF 안에 넣고, 저장소 안 문서 링크는 GitHub 주소로 바꿔 PDF에서도 열리게 한다
const norm = (p) => { while (/[^/.][^/]*\/\.\.\//.test(p)) p = p.replace(/[^/.][^/]*\/\.\.\//, ''); return p; };
const fix = (u, base) => (/^https?:/.test(u) ? u : '../../' + norm(base + u));
function link(u, base) {
  if (/^https?:/.test(u)) return u;
  return BLOB + norm(base + u);
}
function md(text, base = '') {
  const L = text.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < L.length) {
    const l = L[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4}) (.*)/))) { out.push(`<h${m[1].length + 1}>${inline(m[2], base)}</h${m[1].length + 1}>`); i++; continue; }
    if (/^---+$/.test(l.trim())) { out.push('<hr>'); i++; continue; }
    if (l.startsWith('|')) {
      const rows = [];
      while (i < L.length && L[i].startsWith('|')) rows.push(L[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim(), base));
      const head = cells(rows[0]);
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows
        .slice(2).map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (l.startsWith('>')) {
      const q = [];
      while (i < L.length && L[i].startsWith('>')) q.push(L[i++].replace(/^> ?/, ''));
      out.push(`<blockquote>${md(q.join('\n'), base)}</blockquote>`);
      continue;
    }
    if (/^(\s*)([-*]|\d+\.) /.test(l)) {
      const ordered = /^\d+\./.test(l.trim());
      const items = [];
      while (i < L.length && /^(\s*)([-*]|\d+\.) /.test(L[i])) {
        const deep = /^\s{2,}/.test(L[i]);
        const t = inline(L[i].replace(/^\s*([-*]|\d+\.) /, ''), base);
        if (deep && items.length) items[items.length - 1].sub.push(t);
        else items.push({ t, sub: [] });
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((x) => `<li>${x.t}${x.sub.length ? `<ul>${x.sub.map((s) => `<li>${s}</li>`).join('')}</ul>` : ''}</li>`).join('')}</${tag}>`);
      continue;
    }
    const p = [];
    while (i < L.length && L[i].trim() && !/^(#|\||>|---|\s*([-*]|\d+\.) )/.test(L[i])) p.push(inline(L[i++], base));
    if (!p.length) { out.push(`<p>${inline(L[i++], base)}</p>`); continue; }
    out.push(`<p>${p.join('<br>')}</p>`);
  }
  return out.join('\n');
}

// ---------- 내용 ----------
const facts = JSON.parse(readFileSync(`${DIR}/img/facts.json`, 'utf8'));
const guide = readFileSync('docs/설명서.md', 'utf8').replace(/^# .*\n/, '');
const record = readFileSync('evidence/test/검증기록.md', 'utf8');
const total = (record.match(/\*\*결과: (\d+\/\d+) 통과\*\*/) || [])[1] || '?';
const made = (record.match(/만든 시각: (\S+)/) || [])[1] || '';

const shots = [
  ['p01-첫화면.png', '결과물 주소의 첫 화면 (새 창, 아무것도 등록하지 않음)', `C03·C10·C11 · 상태 ${facts.home.status}, 비밀번호 칸 ${facts.home.passwordInputs}개`],
  ['p02-공개비공개-구분.png', '첫 화면 아래: "여기까지 공개 · 여기부터 비공개" 경계와 잠긴 비공개 영역 입구', 'C13'],
  ['p03-로그인없이-잠금화면.png', '로그인 없이 /private: 잠금 화면만 보이고 비공개 항목은 없음', `C15·C35 · 보이는 항목 ${facts.private.itemsShown}개, 비밀번호 칸 ${facts.private.passwordInputs}개`],
  ['p04-직접요청-401.png', '로그인 없이 비공개 자료를 서버에 직접 요청', `C16·C17 · ${facts.api.status} ${facts.api.body}`],
  ['p05-페이지소스.png', '로그인 없이 받은 /private 페이지 소스 전체', `C18 · ${facts.source.bytes}바이트, 비공개 항목 제목 ${facts.source.found.length}건`],
  ['p06-소스저장소.png', '소스 URL을 로그인 없이 새 창에서 연 화면 (Public 저장소)', `C02·C03 · 상태 ${facts.source_url.status}`],
  ['p07-휴대폰-잠금화면.png', '휴대폰 폭(390px)에서 본 잠금 화면', '화면 폭에 맞춰 배치가 바뀜'],
  ['p08-아이폰-본인로그인.png', '실제 기기: 아이폰 Safari에서 Face ID(iCloud 키체인 패스키)로 실제 주소의 "본인" 계정에 들어간 화면', 'C26 · 실제 기기 등록·로그인 (본인이 직접 찍음)'],
];
const evShots = readdirSync('evidence/test/screens').filter((f) => f.endsWith('.png'));
const evCaption = {
  '01': 'A(주인)로 들어간 비공개 영역 (C36)', '02': 'B(테스터)로 들어간 비공개 영역: A와 다른 내용 (C36)',
  '03': '로그인 없이 /private (C15)', '04': '등록을 중간에 취소: 안내만 뜨고 저장 없음 (C25)',
  '05': 'A 계정 패스키 2개, 이름과 등록 날짜 (C42·C43)', '06': '하나를 지우고 1개 남음 + 경고 (C44·C46)',
  '07': '마지막 패스키는 지울 수 없음 (C46)', '08': '이름에 HTML을 넣어도 글자로만 보임',
  '09': '로그인된 기기 목록·보안 기록', '10': '지운 패스키를 기기에도 알림', '11': '비공개 메모 쓰기',
  '12': '패스키 자동완성으로 열림', '13': '중요한 작업 전 한 번 더 확인 후 연장', '14': '지원 현황 보드(가상)',
  '15': '자리 비움 경고', '16': '화면 폭에 따른 배치',
};

const criteria = [
  ['C01·C02', '결과물·소스 HTTPS URL', '표지'],
  ['C03', '새 창에서 로그인 없이 열림', '사진 1·6'],
  ['C10·C11', '첫 화면은 과제 1 공개 소개 페이지', '사진 1'],
  ['C12', '실제 개인정보 없음, 만든 내용이라는 사실', '표지 · 설명서 머리말'],
  ['C13', '공개·비공개 구분', '사진 2'],
  ['C14', '비공개 항목 3개 이상 (A 4개, B 3개)', '검증 화면 01·02'],
  ['C15~C18', '로그인 없이 안 보임 · 직접 요청 401 · 소스에 없음', '사진 3·4·5 · 부록 ①'],
  ['C19~C23', '등록 챌린지 보관·매번 다름·공개키 저장·개인키 미전송', '설명서 ③ · 부록 "등록"'],
  ['C24·C25', '패스키 이름 · 등록 취소 시 저장 없음', '검증 화면 04·05 · 부록 "등록"'],
  ['C26', '패스키 저장 위치 (Microsoft 암호 관리자·iCloud 키체인)', '설명서 ④ 아래'],
  ['C27~C31', '로그인 챌린지 매번 새로·서명 성공/실패·재사용 거절', '설명서 ④ · 부록 ③'],
  ['C32~C34', '서버 세션 방식 · 로그아웃 뒤 401 · 값 가림', '설명서 ①② · 부록 "세션과 로그아웃"'],
  ['C35', '비밀번호 입력 칸 없음', '사진 1·3'],
  ['C36~C41', '두 계정 · 양방향 403 · 건수 그대로 · user 값 무시 · 소스 위치', '설명서 ③ "거절하는 곳" · 부록 ②'],
  ['C42~C46', '패스키 2개 · 목록 · 삭제 뒤 남은 것으로 로그인 · 지운 것 거절 · 마지막 하나', '검증 화면 05~07 · 부록 ④'],
  ['C47~C51', '설명서 여섯 항목 ①~⑥', '설명서'],
  ['C52', '짧은 확인 방법 ①~④', '설명서 끝'],
  ['C53', 'AI에게 맡긴 일 · 내가 판단한 일 · 따르지 않은 일', '설명서 ⑤'],
];

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>과제 8 제출문</title><style>
@page { size: A4; margin: 14mm 14mm 16mm; }
body { font: 10.5pt/1.62 "Pretendard","Malgun Gothic",sans-serif; color: #17213a; }
h1 { font-size: 21pt; margin: 0 0 4mm; } h2 { font-size: 14pt; margin: 7mm 0 2.5mm; padding-bottom: 1.5mm; border-bottom: 2px solid #2a4fd6; color: #12245e; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 5mm 0 2mm; break-after: avoid; } h4 { font-size: 10.5pt; margin: 4mm 0 1.5mm; }
.part { break-before: page; } .part > h2:first-child { margin-top: 0; }
table { width: 100%; border-collapse: collapse; margin: 2mm 0 3mm; font-size: 9pt; } th, td { border: 1px solid #d5dcec; padding: 1.4mm 2mm; text-align: left; vertical-align: top; } th { background: #eef2fc; }
tr { break-inside: avoid; }
code { font: 8.6pt Consolas,monospace; background: #f1f4fa; padding: 0 1mm; border-radius: 3px; word-break: break-all; }
a { color: #2246c9; text-decoration: none; word-break: break-all; }
blockquote { margin: 3mm 0; padding: 2.5mm 4mm; background: #f4f7fe; border-left: 3px solid #2a4fd6; } blockquote p { margin: 0; }
ul, ol { padding-left: 5.5mm; margin: 1.5mm 0; } li { margin: .6mm 0; }
img { max-width: 100%; } hr { border: 0; border-top: 1px dashed #cdd5e6; margin: 5mm 0; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; }
.cover .k { font: 700 10pt Consolas,monospace; color: #2a4fd6; letter-spacing: .1em; }
.cover dl { display: grid; grid-template-columns: 30mm 1fr; gap: 2.5mm 4mm; margin: 8mm 0; font-size: 11pt; } .cover dt { color: #5b6684; font-weight: 700; }
.shot { break-inside: avoid; margin: 0 0 6mm; } .shot img { border: 1px solid #d5dcec; border-radius: 6px; display: block; max-height: 150mm; }
.shot .cap { font-size: 9.5pt; margin-top: 1.5mm; } .shot .cap b { color: #12245e; } .shot .meta { font: 8.5pt Consolas,monospace; color: #5b6684; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; } .grid2 .shot img { max-height: 95mm; width: 100%; object-fit: cover; object-position: top; }
.rec { font-size: 8.8pt; } .rec h2 { font-size: 12pt; } .rec li { margin: .3mm 0; }
.small { font-size: 9pt; color: #5b6684; }
</style></head><body>

<section class="cover">
  <div class="k">ASSIGNMENT 08 · WEBAUTHN PASSKEY</div>
  <h1>자기소개 페이지에 패스키로 잠근<br>본인 전용 비공개 영역</h1>
  <p>과제 1에서 만든 소개 페이지에 이어 붙여, 비밀번호 없이 패스키로만 열리는 비공개 영역을 만들었습니다.</p>
  <dl>
    <dt>결과물 URL</dt><dd><a href="${PROD}">${PROD}</a><br><span class="small">비공개 영역: ${PROD}/private</span></dd>
    <dt>소스 URL</dt><dd><a href="${SRC}">${SRC}</a></dd>
    <dt>자동 검증</dt><dd>시험 주소(HTTPS)에서 <b>${total} 통과</b> <span class="small">(${made})</span></dd>
    <dt>제출일</dt><dd>2026-12-22</dd>
  </dl>
  <blockquote><p><b>넣은 내용에 대해 (C12)</b><br>
  비공개 영역의 메모·목록·지원 현황 카드는 모두 과제용으로 직접 만들어 넣은 <b>가상의 내용</b>입니다. 실제 회사·지원 내역·연락처·신분증 번호는 없습니다.
  공개 영역의 이름·사진·연락처·이력은 과제 1에서 공개하기로 하고 올린 소개 내용을 그대로 둔 것입니다(C11).
  검증 기록의 계정 "주인"·"테스터"는 브라우저 가상 인증기로 만든 시험용이며, 세션 쿠키 값은 앞 4글자만 남기고 가렸습니다.
  사이트 어디에도 비밀번호 입력 칸은 없습니다.</p></blockquote>
  <p class="small">구성: 1. 기준 대조표 · 2. 실제 주소 확인 사진 · 3. 인증 구현 설명서(①~⑥, 짧은 확인 방법) · 4. 검증 화면 · 부록: 검증 기록 전문</p>
</section>

<section class="part"><h2>1. 기준 대조표</h2>
<p class="small">각 기준을 이 문서의 어디에서 확인할 수 있는지 적었습니다. "부록"은 맨 뒤 검증 기록 전문입니다.</p>
<table><thead><tr><th style="width:20mm">기준</th><th>내용</th><th style="width:55mm">확인할 곳</th></tr></thead><tbody>
${criteria.map(([c, t, w]) => `<tr><td><b>${c}</b></td><td>${t}</td><td>${w}</td></tr>`).join('')}
</tbody></table></section>

<section class="part"><h2>2. 실제 주소 확인 사진</h2>
<p class="small">실제 결과물 주소(${PROD})를 매번 새 브라우저 창(쿠키 없음, 시크릿 창과 같음)으로 열어 찍었습니다. 읽기만 했고 가입·로그인은 하지 않았습니다. 찍는 스크립트: <code>scripts/submission-shots.mjs</code></p>
${shots.map(([f, cap, meta], i) => `<div class="shot"><img src="img/${f}"${f.startsWith('p08') ? ' style="max-width:80mm"' : ''}><div class="cap"><b>사진 ${i + 1}.</b> ${cap}</div><div class="meta">${esc(meta)}</div></div>`).join('\n')}
</section>

<section class="part"><h2>3. 인증 구현 설명서</h2>
${md(guide, 'docs/')}
</section>

<section class="part"><h2>4. 검증 화면 (시험 주소, 자동 검증 중 찍음)</h2>
<p class="small">브라우저 가상 인증기로 계정 A(주인)·B(테스터)를 만들어 진행했습니다. 실제 기기 등록은 설명서 ④ 아래에 적었습니다.</p>
<div class="grid2">
${evShots.map((f) => `<div class="shot"><img src="../../evidence/test/screens/${f}"><div class="cap"><b>${f.slice(0, 2)}.</b> ${evCaption[f.slice(0, 2)] || ''}</div><div class="meta">${esc(f)}</div></div>`).join('\n')}
</div></section>

<section class="part rec"><h2>부록. 검증 기록 전문</h2>
<p class="small">원본: <a href="${BLOB}evidence/test/검증기록.md">${BLOB}evidence/test/검증기록.md</a></p>
${md(record.replace(/^# .*\n/, ''), 'evidence/test/')}
</section>
</body></html>`;

writeFileSync(`${DIR}/제출문.html`, html);
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });
const page = await browser.newPage();
await page.goto('file:///' + process.cwd().replace(/\\/g, '/') + `/${DIR}/제출문.html`, { waitUntil: 'networkidle' });
await page.pdf({
  path: `${DIR}/과제8_제출문.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:8px;color:#8a93ab;width:100%;text-align:center">과제 8 제출문 · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
await browser.close();
console.log('ok', `${DIR}/과제8_제출문.pdf`);
