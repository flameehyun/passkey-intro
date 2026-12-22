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


// 검증 기록(마크다운)을 표로: 섹션마다 "확인한 것 | 보낸 요청 | 받은 응답"
function recordTables(text) {
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
  const plain = (t) => t.replace(/\*\*/g, '');
  const out = []; let sec = null;
  const flush = () => { if (sec && sec.rows.length) out.push(sec); };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    let m;
    if ((m = line.match(/^#{2,3} (.*)/))) { flush(); sec = { title: m[1], rows: [] }; continue; }
    if (!sec) continue;
    if ((m = line.match(/^- (✅|❌) \*\*(.+?)\*\*(?: — (.*))?$/))) { sec.rows.push({ ok: m[1] === '✅', title: m[2], detail: m[3] || '', req: '', res: '', status: '' }); continue; }
    const r = sec.rows[sec.rows.length - 1]; if (!r) continue;
    if ((m = line.match(/^ {2}- 요청: (.*)/))) { r.req = m[1].replace(/`/g, ''); continue; }
    if ((m = line.match(/^ {2}- 응답: \*\*(\d{3})\*\* `?(.*?)`?( \(기대 [^)]*\))?$/))) { r.status = m[1]; r.res = m[2]; continue; }
    if ((m = line.match(/^ {2}- (.*)/))) { r.detail += (r.detail ? ' · ' : '') + m[1]; }
  }
  flush();
  const badge = (st) => !st ? '' : `<span class="st ${+st < 300 ? 'ok' : 'no'}">${st}${+st < 300 ? ' 성공' : ' 거절'}</span>`;
  return out.map((x) => `<h3>${esc(plain(x.title))}</h3>
<table class="rt"><colgroup><col style="width:6mm"><col style="width:52%"><col></colgroup>
<thead><tr><th></th><th>확인한 것</th><th>요청 → 응답</th></tr></thead><tbody>
${x.rows.map((r) => {
    const det = r.detail ? `<div class="det">${esc(cut(plain(r.detail).replace(/`/g, ''), 120))}</div>` : '';
    const req = r.req ? `<code>${esc(cut(r.req.replace(/ · 본문: .*/, ' · 본문 있음'), 64))}</code>` : '';
    const res = r.status ? `${badge(r.status)} <code class="rs">${esc(cut(r.res, 52))}</code>` : '<span class="na">왼쪽 값 참고</span>';
    return `<tr><td class="mk ${r.ok ? 'ok' : 'no'}">${r.ok ? '✓' : '✗'}</td><td><b>${esc(r.title)}</b>${det}</td><td>${req}${res}</td></tr>`;
  }).join('')}
</tbody></table>`).join('\n');
}


// 검증 기록에서 기준 코드(Cxx)가 붙은 항목을 모은다
function recordItems(text) {
  const items = []; let cur = null;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    let m;
    if ((m = line.match(/^- (?:✅|❌) \*\*(.+?)\*\*(?: — (.*))?$/))) { cur = { title: m[1], detail: m[2] || '', req: '', status: '', res: '' }; items.push(cur); continue; }
    if ((m = line.match(/^- ([^*✅❌].*?\(C\d\d\)): (.*)$/))) { cur = { title: m[1], detail: m[2], req: '', status: '', res: '' }; items.push(cur); continue; }
    if (!cur) continue;
    if ((m = line.match(/^ {2}- 요청: (.*)/))) cur.req = m[1].replace(/`/g, '');
    else if ((m = line.match(/^ {2}- 응답: \*\*(\d{3})\*\* `?(.*?)`?( \(기대 [^)]*\))?$/))) { cur.status = m[1]; cur.res = m[2]; }
    else if (/^#/.test(line)) cur = null;
  }
  const extra = [[/^로그인 없이 (목록|항목 하나) 요청/, ['C16', 'C17']], [/^A로 로그인한 뒤 같은 목록 요청/, ['C16']]];
  for (const it of items) {
    it.codes = (it.title.match(/C\d\d/g) || []);
    for (const [re, cs] of extra) if (re.test(it.title)) it.codes.push(...cs);
  }
  return items;
}

// ---------- 내용 ----------
const facts = JSON.parse(readFileSync(`${DIR}/img/facts.json`, 'utf8'));
const guide = readFileSync('docs/설명서.md', 'utf8').replace(/^# .*\n/, '').replace(/^[\s\S]*?\n---\n/, ''); // 머리말(링크·흐름도)은 표지와 1장에 따로 둠
const record = readFileSync('evidence/test/검증기록.md', 'utf8');
const total = (record.match(/\*\*결과: (\d+\/\d+) 통과\*\*/) || [])[1] || '?';
const made = ((record.match(/만든 시각: (\S+)/) || [])[1] || '').slice(0, 10);
let src = '';
try { src = await (await fetch(`${PROD}/private`)).text(); } catch { src = '(받아오지 못함)'; }
const srcHead = src.split('\n').slice(0, 9).join('\n') + '\n  …';

const EV = '../../evidence/test/screens/';
// 화면 사진: 같은 크기 틀에 위쪽부터 잘라 넣는다
const frame = (img, cap, crit, opt = {}) => `<figure class="fr ${opt.dark === false ? 'light' : ''}">
  <div class="fbar"><i></i><i></i><i></i><span>${esc(opt.url || 'passkey-intro.flameehyun.workers.dev/private')}</span></div>
  <div class="fimg" style="height:${opt.h || 50}mm"><img src="${img}" style="object-position:${opt.pos || 'top'}"></div>
  <figcaption><b>${cap}</b>${crit ? `<span class="crit">${crit}</span>` : ''}</figcaption></figure>`;
const phone = (img, cap, crit) => `<figure class="ph"><div class="pimg"><img src="${img}"></div><figcaption><b>${cap}</b>${crit ? `<span class="crit">${crit}</span>` : ''}</figcaption></figure>`;

const criteria = [
  ['C01·C02', '결과물·소스 HTTPS URL', '표지'],
  ['C03', '새 창에서 로그인 없이 열림', '3장 사진 1·4'],
  ['C10·C11', '첫 화면은 과제 1 공개 소개 페이지, 내용 유지', '1장 · 3장 사진 1'],
  ['C12', '실제 개인정보 없음, 만든 내용이라는 사실', '표지 · 1장'],
  ['C13', '공개·비공개 구분', '3장 사진 2'],
  ['C14', '비공개 항목 3개 이상 (A 4개, B 3개)', '5장 사진 1·2'],
  ['C15~C18', '로그인 없이 안 보임 · 직접 요청 401 · 소스에 없음', '3장 사진 3 · 응답 · 소스'],
  ['C19~C23', '등록 챌린지 보관·매번 다름·공개키 저장·개인키 미전송', '4장 ③ · 부록 "등록"'],
  ['C24·C25', '패스키 이름 · 등록 취소 시 저장 없음', '5장 사진 3·4 · 부록 "등록"'],
  ['C26', '패스키 저장 위치 (Microsoft 암호 관리자·iCloud 키체인)', '4장 ④ · 3장 아이폰 사진'],
  ['C27~C31', '로그인 챌린지 매번 새로 · 서명 성공/실패 · 재사용 거절', '4장 ④ · 부록 ③'],
  ['C32~C34', '서버 세션 방식 · 로그아웃 뒤 401 · 값 가림', '4장 ①② · 부록 "세션과 로그아웃"'],
  ['C35', '비밀번호 입력 칸 없음', '3장 사진 1·3'],
  ['C36~C41', '두 계정 · 양방향 403 · 건수 그대로 · user 값 무시 · 소스 위치', '4장 ③ "거절하는 곳" · 부록 ②'],
  ['C42~C46', '패스키 2개 · 목록 · 삭제 뒤 로그인 · 지운 것 거절 · 마지막 하나', '5장 사진 4·5 · 부록 ④'],
  ['C47~C51', '설명서 여섯 항목 ①~⑥', '4장'],
  ['C52', '짧은 확인 방법 ①~④', '4장 끝'],
  ['C53', 'AI에게 맡긴 일 · 내가 판단한 일 · 따르지 않은 일', '4장 ⑤'],
];

const CRIT = [
  ['C01', '결과물 URL 필드에 HTTPS URL 한 개'], ['C02', '소스 URL 필드에 HTTPS URL 한 개'],
  ['C03', '모든 URL이 계정·로그인·인증 없이 새 시크릿 창에서 열림'], ['C10', '첫 화면은 공개 소개 페이지, 아무것도 등록하지 않아도 열림'],
  ['C11', '1번 과제 소개 페이지에 이어 붙였고 공개 내용이 그대로 남음'], ['C12', '실제 개인정보가 없고, 만들어 넣은 내용이라고 적힘'],
  ['C13', '공개 영역과 비공개 영역이 화면에서 구분됨'], ['C14', '비공개 영역 항목이 세 개 이상'],
  ['C15', '패스키 없이 비공개 내용이 화면에 안 보임'], ['C16', '패스키 없이 비공개 자료를 직접 요청하면 거절'],
  ['C17', '그 거절이 401 또는 403'], ['C18', '로그인 없이 받은 페이지 소스에 비공개 내용 없음'],
  ['C19', '서버가 등록 챌린지를 만들어 보내고 확인할 때까지 보관'], ['C20', '등록 요청마다 챌린지 값이 서로 다르다는 기록'],
  ['C21', '등록이 끝나면 서버에 공개키 저장'], ['C22', '저장된 값이 공개키이며 비밀번호가 아니라는 설명'],
  ['C23', '개인키가 서버로 가지 않음을 등록 요청 본문으로 확인'], ['C24', '패스키에 사람이 알아볼 이름'],
  ['C25', '등록 취소 시 안내가 나오고 서버에 저장 없음'], ['C26', '패스키를 저장한 곳이 적힘'],
  ['C27', '로그인할 때도 매번 새 챌린지'], ['C28', '로그인 요청마다 챌린지 값이 서로 다르다는 기록'],
  ['C29', '저장된 공개키로 서명을 확인한 뒤에만 통과'], ['C30', '서명 확인 성공·실패 요청이 나란히'],
  ['C31', '이미 쓴 챌린지로 다시 로그인 → 거절 응답'], ['C32', '로그인 후 사용자 식별 방식(세션·토큰)'],
  ['C33', '로그아웃 뒤 같은 값으로 요청 → 거절 응답'], ['C34', '기록에서 세션·토큰 값이 가려짐'],
  ['C35', '비밀번호 입력 칸이 없음'], ['C36', '패스키 계정 두 개, 서로 다른 비공개 내용'],
  ['C37', '한쪽에서 다른 쪽 자료 요청 → 거절'], ['C38', '반대 방향도 똑같이 거절'],
  ['C39', '거절 앞뒤로 반대편 자료 건수가 같음'], ['C40', '주소·본문에 다른 계정을 적어도 내 자료만'],
  ['C41', '거절을 만드는 소스 위치'], ['C42', '한 계정에 패스키 두 개'],
  ['C43', '패스키 목록에 이름과 등록 날짜'], ['C44', '하나를 지운 뒤 남은 하나로 들어감'],
  ['C45', '지운 패스키로는 더 이상 못 들어감'], ['C46', '패스키가 하나도 남지 않을 때 어떻게 되는지'],
  ['C47', '설명서 여섯 항목이 나뉘어 적힘'], ['C48', '① 직접 구현·라이브러리·서비스 중 무엇과 그 이름'],
  ['C49', '③ 등록·로그인·로그아웃·조회 네 흐름의 소스 위치'], ['C50', '④ 확인 네 가지, 성공·거절 요청 나란히'],
  ['C51', '⑥ 아직 못 막은 것 하나 이상 구체적으로'], ['C52', '짧은 확인 방법 ①~④'], ['C53', 'AI에게 맡긴 일·내 판단·따르지 않은 일'],
];
const MANUAL = {
  C01: [PROD, '표지'], C02: [SRC, '표지'],
  C03: [`새 창(쿠키 없음): 결과물 ${facts.home.status}, 소스 저장소 ${facts.source_url.status} · 가입·로그인 요구 없음`, '5장 사진 1·4'],
  C12: ['비공개 항목 모두 "가상" 표시 · 표지에 "만들어 넣은 가상의 내용" 명시', '표지'],
  C13: ['첫 화면 아래 "여기까지 공개 · 여기부터 비공개" 경계와 잠긴 입구', '5장 사진 2'],
  C14: ['A(주인) 4건 · B(테스터) 3건 (메모·목록·회고·지원 카드)', '7장 사진 1·2'],
  C15: ['로그인 없이 /private: 잠금 화면만, 보이는 항목 ' + facts.private.itemsShown + '개', '5장 사진 3'],
  C22: ['credentials 표의 public_key(COSE 공개키). 서명 확인만 가능, 유출돼도 로그인 불가', '6장 ③'],
  C26: ['실제: Windows Hello(Microsoft 암호 관리자) · 아이폰 Face ID(iCloud 키체인) / 시험: 가상 보안 키', '6장 ④ · 5장 아이폰'],
  C34: ['모든 기록의 __Host-sid 값은 앞 4글자만: 예) 5cIR…(가림), wNnA…(가림)', '부록 전체'],
  C35: [`비밀번호 입력 칸: 첫 화면 ${facts.home.passwordInputs}개 · /private ${facts.private.passwordInputs}개`, '5장 사진 1·3'],
  C41: ['src/routes/private.ts#L32 (남의 항목 403) · #L23 (WHERE user_id) · src/middleware/session.ts#L96 (401)', '6장 ③ 거절하는 곳'],
  C47: ['① 무엇으로 ② 왜 ③ 어디를 ④ 확인 기록 ⑤ AI와 나 ⑥ 아직 못 막은 것', '6장'],
  C48: ['라이브러리 방식: @simplewebauthn/server 13, @simplewebauthn/browser 13', '6장 ①'],
  C49: ['등록 register.ts · 로그인 login.ts · 로그아웃 logout.ts · 조회 private.ts (+ 화면 passkey.js)', '6장 ③'],
  C50: ['로그인 없이 401 · 남의 자료 403 · 챌린지 재사용 400 · 지운 패스키 400, 각각 성공 요청과 나란히', '6장 ④ · 부록'],
  C51: ['기기에 남는 패스키, IP를 바꾸는 요청, 패스키 분실 시 복구 없음, 열린 기기 10분, 동기화 패스키 복제 감지', '6장 ⑥'],
  C52: ['① 어디로 ② 세 단계 ③ 통과 모습 ④ 실패 모습', '6장 끝'],
  C53: ['① 맡긴 일 5개 ② 판단한 일 7개 ③ 따르지 않은 일 6개', '6장 ⑤'],
};
const WHERE = { C16: '부록 ①', C17: '부록 ①', C18: '5장 · 부록 ①', C19: '부록 등록', C20: '부록 등록', C21: '부록 등록', C23: '부록 등록', C24: '부록 등록', C25: '7장 사진 3', C27: '부록 ③', C28: '부록 ③', C29: '부록 ③', C30: '부록 ③', C31: '부록 ③', C32: '부록 세션', C33: '부록 세션', C36: '부록 ②', C37: '부록 ②', C38: '부록 ②', C39: '부록 ②', C40: '부록 ②', C42: '7장 사진 4 · 부록 ④', C43: '7장 사진 4', C44: '부록 ④', C45: '부록 ④', C46: '7장 사진 5 · 부록 ④', C10: '5장 사진 1', C11: '5장 사진 1' };
const ITEMS = recordItems(record);
function critValue(code) {
  if (MANUAL[code]) return { v: esc(MANUAL[code][0]), w: MANUAL[code][1] };
  const its = ITEMS.filter((it) => it.codes.includes(code));
  if (!its.length) return { v: '<span class="na">—</span>', w: WHERE[code] || '' };
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
  const v = its.slice(0, 1).map((it) => {
    const name = esc(it.title.replace(/\s*\(C[^)]*\)/g, ''));
    if (it.status) return `<div><span class="st ${+it.status < 300 ? 'ok' : 'no'}">${it.status}</span> <code>${esc(cut(it.req.replace(/ · 쿠키: .*/, ''), 46))}</code><div class="det">${name} · ${esc(cut(it.res, 46))}</div></div>`;
    return `<div>${esc(cut(it.detail.replace(/\`/g, ''), 120))}<div class="det">${name}</div></div>`;
  }).join('');
  return { v, w: WHERE[code] || '' };
}


const pick = (re) => ((record.match(re) || [])[1] || '?');
const regCh = [pick(/C20\)\*\* — 1회: `([^`]+)`/), pick(/C20\)\*\* — 1회: `[^`]+` \/ 2회: `([^`]+)`/)];
const logCh = [pick(/C28\)\*\* — 1회: `([^`]+)`/), pick(/C28\)\*\* — 1회: `[^`]+` \/ 2회: `([^`]+)`/)];
const pk = pick(/public_key=`([^`]{0,20})/);
const ok = (t) => `<span class="st ok">${t}</span>`, no = (t) => `<span class="st no">${t}</span>`;
const G = (p, l) => `<a href="${BLOB}${p}${l ? '#L' + l : ''}"><code>${p.replace(/^src\//, '')}${l ? ':' + l : ''}</code></a>`;
const SCOPE = [
  { k: 'PUBLIC KEY', t: '공개키', why: '서버에는 비밀번호도 개인키도 없이 공개키만 둔다. 서버가 털려도 그 값으로는 로그인할 수 없다.', rows: [
    ['등록 때 공개키만 받기', `브라우저가 만든 키 쌍 중 공개키와 서명된 증명만 서버로 감. 라이브러리로 증명 검증 후 저장 · ${G('src/routes/register.ts', 98)}`, `등록 요청 본문 필드에 개인키 없음 · 저장 칸: public_key, counter, transports… · public_key=<code>${esc(pk)}…</code>`, 'C21~C23'],
    ['공개키로 서명 확인', `로그인 때 DB의 public_key로 서명을 검증해야만 세션 발급 · ${G('src/routes/login.ts', 58)}`, `정상 서명 ${ok('200')} · 서명을 바꾸면 ${no('400')} verification_failed`, 'C29·C30'],
    ['복제 감지용 카운터', `검증 뒤 counter와 마지막 사용 시각 갱신 · ${G('src/routes/login.ts', 77)}`, '로그인마다 last_used_at이 기기 목록에 표시됨 (7장 사진 6)', '보강'],
  ] },
  { k: 'ONE-TIME CHALLENGE', t: '일회용 챌린지', why: '매번 새 난수를 서명하게 해서, 예전 응답을 가로채 다시 보내도 통하지 않게 한다.', rows: [
    ['매번 새 난수', `32바이트 crypto.getRandomValues · ${G('src/lib/util.ts', 9)}`, `등록 1회 <code>${esc(regCh[0])}</code> / 2회 <code>${esc(regCh[1])}</code><br>로그인 1회 <code>${esc(logCh[0])}</code> / 2회 <code>${esc(logCh[1])}</code>`, 'C20·C27·C28'],
    ['검증 전까지 서버 보관', `challenges 표에 5분 만료로 저장 · ${G('src/lib/challenge.ts', 28)}`, '검증 전 challenges 표에 2행, 만료까지 289초', 'C19'],
    ['한 번 쓰면 바로 삭제', `<code>DELETE … RETURNING</code>으로 꺼내면서 지움(동시에 두 번 써도 하나만 성공) · ${G('src/lib/challenge.ts', 48)}`, `같은 응답을 다시 보내면 ${no('400')} challenge_not_found · 쓴 챌린지 남은 행 0개`, 'C31'],
    ['만료된 것도 거절', `5분 지나면 거절, 오래된 행은 발급 때 정리 · ${G('src/lib/challenge.ts', 52)}`, '부록 ③', '보강'],
  ] },
  { k: 'LOST PASSKEY', t: '패스키 분실 대비', why: '비밀번호·이메일 복구를 두면 그쪽이 약한 고리가 되므로 두지 않았다. 대신 패스키를 여러 개 두고, 0개가 되는 일을 막는다.', rows: [
    ['한 계정에 패스키 여러 개', `로그인한 상태에서 다른 기기·보안 키 추가(5분 안에 본인 확인한 경우만) · ${G('src/routes/register.ts', 28)}`, 'A 계정에 노트북 Windows Hello + 휴대폰 2개 등록 (7장 사진 4)', 'C42·C43'],
    ['하나 남으면 경고', `목록이 1개면 "하나 더 등록해 두세요" 경고 · ${G('public/js/private-ui.js', 213)}`, '7장 사진 · screens/06-A-패스키1개-경고.png', 'C46'],
    ['마지막 하나는 삭제 거절', `남은 수가 1 이하면 409 · ${G('src/routes/passkeys.ts', 73)}`, `마지막 삭제 시도 ${no('409')} last_passkey · 화면 삭제 버튼도 막힘`, 'C46'],
    ['잃어버린 패스키 끊기', `다른 기기에서 그 패스키를 지우면 그 패스키로 열린 세션도 종료 · ${G('src/routes/passkeys.ts', 79)}`, `삭제 ${ok('200')} endedSessions=5 → 그 세션 요청 ${no('401')} · 지운 패스키 로그인 ${no('400')} unknown_credential · 남은 것으로 ${ok('200')}`, 'C44·C45'],
    ['동기화되는 패스키', '아이폰은 iCloud 키체인, Windows는 Microsoft 암호 관리자에 저장되어 기기를 바꿔도 같은 계정으로 이어짐', '실제 아이폰 Face ID로 "본인" 로그인 (5장 아이폰 사진)', 'C26'],
  ] },
];
const DONE = [
  ['공개 영역과 비공개 영역을 화면에서 갈라 두었습니다.', '첫 화면 아래 "여기까지 공개 · 여기부터 비공개" 경계, 비공개는 /private 별도 페이지', `로그인 없이 /private: 잠금 화면만, 항목 ${facts.private.itemsShown}개 · 소스에 비공개 제목 ${facts.source.found.length}건 · API ${no(String(facts.api.status))}`, '5장 사진 2·3'],
  ['패스키를 등록했고, 서버에 저장된 것이 공개키라는 것을 보였습니다.', '@simplewebauthn/server로 등록 검증 후 credentials 표에 public_key 저장', `저장 칸에 public_key(<code>${esc(pk)}…</code>), 비밀번호 칸 없음 · 등록 본문에 개인키 필드 없음`, '2장 공개키 · 부록 등록'],
  ['로그인마다 새 챌린지가 발급되고, 이미 사용한 챌린지는 다시 통과하지 않는 것을 확인했습니다.', '32바이트 난수 + 5분 만료 + DELETE…RETURNING 일회용', `<code>${esc(logCh[0])}</code> ≠ <code>${esc(logCh[1])}</code> · 재사용 ${no('400')} challenge_not_found`, '2장 일회용 챌린지 · 부록 ③'],
  ['패스키를 두 개 등록하고, 하나를 삭제한 뒤에도 로그인했습니다.', '한 계정에 노트북·휴대폰 2개 등록 → 노트북 삭제 → 휴대폰으로 로그인', `삭제 ${ok('200')} remaining=1 · 남은 패스키 로그인 ${ok('200')} · 지운 패스키 ${no('400')} · 마지막 삭제 ${no('409')}`, '7장 사진 4·5 · 부록 ④'],
  ['다른 계정의 패스키로는 비공개 자료에 접근할 수 없음을 요청과 응답으로 남겼습니다.', '모든 조회에 WHERE user_id = 세션 사용자, 남의 항목은 403', `A→B b-1 ${no('403')} · B→A a-1 ${no('403')} · user=주인 붙여도 B 것만 ${ok('200')} · 건수 A 4→4, B 3→3`, '부록 ②'],
  ['제출물 어디에도 실제 개인정보와 비밀값이 없습니다.', '비공개 내용은 모두 가상, 기록의 세션 값은 앞 4글자만, 저장소에 .dev.vars·키 파일 없음', '세션 값 예) 5cIR…(가림) · 저장소 비밀값 검사 0건 · 공개 영역은 과제 1에서 공개한 소개 그대로(C11)', '표지 · 부록 전체'],
];
const SIX = [
  ['①', '무엇으로 붙였나', '라이브러리 방식: @simplewebauthn/server·browser 13, Cloudflare Workers + Hono + D1, 서버 세션(__Host-sid)'],
  ['②', '왜 이렇게 했나', '서명 검증은 검증된 라이브러리에 맡기고 거절 규칙에 집중 · JWT 대신 서버 세션이라 로그아웃 즉시 무효'],
  ['③', '어디를 어떻게 했나', '등록 register.ts · 로그인 login.ts · 세션 middleware/session.ts · 조회 private.ts, 거절하는 줄까지'],
  ['④', '안 열리는 것을 확인한 기록', '로그인 없이 401 · 남의 자료 403 · 챌린지 재사용 400 · 지운 패스키 400, 성공 요청과 나란히'],
  ['⑤', 'AI와 나', 'AI에게 맡긴 일 · 내가 판단한 일 · AI 제안을 따르지 않은 일'],
  ['⑥', '아직 못 막은 것', '패스키를 모두 잃으면 복구 없음, 열린 기기는 10분까지 열림, 동기화 패스키 복제 감지 한계 등'],
];

const changes = [
  ['공개 소개 페이지', '자기소개·강점·자기소개서·포트폴리오', '내용은 그대로 두고 배치 정리: 왼쪽 프로필과 오른쪽 칸 끝선 맞춤, 아래 가운데 쪽 넘김, 휴대폰·태블릿 폭 대응'],
  ['비공개 영역', '없음 (모두 공개)', '"여기까지 공개 · 여기부터 비공개" 경계 아래 /private. 패스키로 본인 확인을 해야만 열림'],
  ['서버', '화면만 있는 페이지', 'Cloudflare Workers + D1. 챌린지 발급·서명 검증·세션·계정별 자료를 서버가 판단'],
  ['로그인', '없음', '비밀번호 없이 WebAuthn 패스키 (Face ID·지문·Windows Hello). 비밀번호 칸 0개'],
  ['이력서', '페이지 안 소개뿐', '/resume 웹 이력서 + A4 PDF 내려받기, 자기소개서 포함 여부 선택(1쪽/3쪽)'],
  ['포트폴리오', '기존 프로젝트 2개', '이 사이트(2026.12)와 퍼스널 라이프 2.0(2026 재구현, 공개 저장소) 추가'],
  ['공유 미리보기', '—', '링크를 보내면 "비공개 영역 추가"가 보이는 미리보기 이미지'],
];

const features = [
  ['한 번 더 확인', '패스키 추가·삭제, 다른 기기 로그아웃, 세션 연장은 확인한 지 5분 안에만. 다른 계정 패스키로는 통과 못 함(403)'],
  ['자리 비움 자동 잠금', '10분 동안 쓰지 않으면 화면을 잠그고, 서버는 15분 지난 세션을 지움. 남은 시간 표시'],
  ['로그인된 기기 관리', '어느 기기·패스키로 열었는지 보고, 원격으로 그 기기만 로그아웃'],
  ['보안 기록', '로그인·실패 시도·패스키 변경을 기록하고, 실패 시도가 있으면 알림'],
  ['지운 패스키 정리', '서버에서 지운 패스키를 지원하는 브라우저의 비밀번호 관리자에도 알림(Signal API)'],
  ['패스키 자동완성', '입력 칸을 누르면 저장된 패스키가 바로 뜸'],
  ['앱 안 브라우저 안내', '카카오톡·인스타그램 안에서 열면 패스키가 막히므로 Safari·Chrome으로 여는 버튼 제공'],
  ['자동 검증 146건', '시험 주소(HTTPS)에서 두 계정으로 성공·거절 요청을 모두 기록. GitHub에 올릴 때마다 다시 확인'],
  ['실제·시험 주소 분리', '같은 코드, 다른 DB. 실제 주소는 가입을 닫아 새 계정을 만들 수 없음'],
  ['기본 방어', '요청 횟수 제한(429)·본문 크기 제한(413)·다른 사이트 요청 거절(403)·CSP·HSTS·출력 이스케이프'],
];

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>과제 8 제출문</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css"><style>
@page { size: A4; margin: 15mm 15mm 16mm; }
@page cover { margin: 0; }
:root { --navy:#0f1a2e; --navy2:#16233d; --blue:#2a4fd6; --sky:#7dd3fc; --ink:#17213a; --muted:#5b6684; --line:#d9e0ef; --soft:#f3f6fd; }
* { box-sizing: border-box; }
body { margin: 0; font: 10.3pt/1.62 Pretendard,"Malgun Gothic",sans-serif; color: var(--ink); }
.pg { padding: 0; }
.part { margin-top: 8mm; } .part.np { break-before: page; margin-top: 0; }
h2 { font-size: 15pt; margin: 0 0 4mm; padding: 3mm 4.5mm; color: #fff; background: linear-gradient(90deg,var(--navy),#1d3270); border-radius: 3mm; break-after: avoid; }
h2 .n { font: 700 10pt Consolas,monospace; color: var(--sky); margin-right: 3mm; letter-spacing: .06em; }
h3 { font-size: 12pt; margin: 6mm 0 2mm; color: #12245e; padding-left: 3mm; border-left: 3px solid var(--blue); break-after: avoid; }
h4 { font-size: 10.5pt; margin: 4mm 0 1.5mm; }
p { margin: 1.5mm 0; }
.lead { color: var(--muted); font-size: 9.6pt; margin: -1mm 0 4mm; }
table { width: 100%; border-collapse: collapse; margin: 2mm 0 4mm; font-size: 9pt; }
th, td { border-bottom: 1px solid var(--line); padding: 1.8mm 2.2mm; text-align: left; vertical-align: top; }
th { background: var(--soft); color: #12245e; font-weight: 700; border-top: 2px solid var(--blue); }
tr { break-inside: avoid; }
code { font: 8.5pt Consolas,monospace; background: #eef2fa; padding: 0 1mm; border-radius: 3px; word-break: break-all; }
a { color: #2246c9; text-decoration: none; word-break: break-all; }
blockquote { margin: 3mm 0; padding: 3mm 4mm; background: var(--soft); border-left: 3px solid var(--blue); border-radius: 0 2mm 2mm 0; } blockquote p { margin: 0; }
ul, ol { padding-left: 5.5mm; margin: 1.5mm 0; } li { margin: .7mm 0; }
img { max-width: 100%; } hr { display: none; }
/* 표지 */
.cover { page: cover; height: 297mm; display: flex; flex-direction: column; break-after: page; }
.band { background: linear-gradient(135deg,var(--navy) 0%,#13285c 60%,var(--blue) 130%); color: #fff; padding: 26mm 18mm 16mm; position: relative; overflow: hidden; }
.band:after { content:""; position:absolute; inset:0; background-image: linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px); background-size: 7mm 7mm; }
.band > * { position: relative; z-index: 1; }
.who { display: flex; align-items: baseline; gap: 3mm; margin-bottom: 12mm; padding-bottom: 5mm; border-bottom: 1px solid rgba(255,255,255,.18); }
.who span { font: 700 9pt Consolas,monospace; color: var(--sky); letter-spacing: .1em; } .who b { font-size: 17pt; } .who em { font-style: normal; color: #c9d7f5; font-size: 10pt; margin-left: auto; }
.band .k { font: 700 10pt Consolas,monospace; color: var(--sky); letter-spacing: .12em; }
.band h1 { font-size: 25pt; line-height: 1.3; margin: 5mm 0 4mm; }
.band p { color: #c9d7f5; font-size: 11pt; margin: 0; }
.term { margin-top: 9mm; display: inline-flex; align-items: center; gap: 2.5mm; background: rgba(0,0,0,.25); border: 1px solid rgba(255,255,255,.15); border-radius: 3mm; padding: 2.5mm 4mm; font: 600 10pt Consolas,monospace; color: #cfe0ff; }
.term i, .fbar i { width: 2.6mm; height: 2.6mm; border-radius: 50%; background: #f26b6b; display: inline-block; } .term i+i, .fbar i+i { background: #f4c04e; } .term i+i+i, .fbar i+i+i { background: #45c07a; }
.term b { color: var(--sky); margin-left: 4mm; }
.cbody { padding: 12mm 18mm 0; flex: 1; display: flex; flex-direction: column; }
.info { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
.box { border: 1px solid var(--line); border-radius: 3mm; padding: 4mm 5mm; background: #fff; }
.box .t { font: 700 8.5pt Consolas,monospace; color: var(--blue); letter-spacing: .08em; }
.box .v { font-size: 11pt; font-weight: 700; margin-top: 1mm; word-break: break-all; }
.box .s { font-size: 8.8pt; color: var(--muted); }
.stats { display: grid; grid-template-columns: repeat(4,1fr); gap: 4mm; margin-top: 4mm; }
.stat { background: var(--soft); border-radius: 3mm; padding: 4mm; text-align: center; } .stat b { display: block; font-size: 17pt; color: var(--blue); } .stat span { font-size: 8.6pt; color: var(--muted); }
.notice { margin-top: 6mm; padding: 4mm 5mm; border-radius: 3mm; background: #fff8e6; border: 1px solid #f2d48a; font-size: 9.2pt; }
.notice b { color: #8a5a00; }
.toc { margin-top: auto; margin-bottom: 14mm; display: grid; grid-template-columns: repeat(3,1fr); gap: 2mm 6mm; font-size: 9pt; color: var(--muted); border-top: 1px solid var(--line); padding-top: 4mm; }
.toc b { color: var(--blue); font-family: Consolas,monospace; margin-right: 2mm; }
/* 1장 */
.feat { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; }
.feat div { border: 1px solid var(--line); border-radius: 2.5mm; padding: 3mm 4mm; break-inside: avoid; }
.feat b { display: block; color: #12245e; font-size: 10pt; } .feat span { font-size: 8.9pt; color: #3c4763; }
/* 사진 */
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; align-items: start; }
.fr { margin: 0 0 5mm; break-inside: avoid; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; background: #fff; }
.fbar { display: flex; align-items: center; gap: 1.6mm; padding: 1.8mm 3mm; background: var(--navy2); } .fbar span { margin-left: 2mm; font: 7.5pt Consolas,monospace; color: #9fb3d9; }
.fr.light .fbar { background: #eef1f8; } .fr.light .fbar span { color: var(--muted); }
.fimg { overflow: hidden; background: #0d1626; } .fr.light .fimg { background: #fff; }
.fimg img { width: 100%; height: 100%; object-fit: cover; display: block; }
figcaption { padding: 2.2mm 3.5mm; font-size: 9pt; display: flex; justify-content: space-between; gap: 3mm; }
.crit { font: 700 7.8pt Consolas,monospace; color: var(--blue); background: #e8eefc; border-radius: 99px; padding: .4mm 2.4mm; white-space: nowrap; align-self: center; }
.phones { display: flex; gap: 8mm; justify-content: center; }
.ph { margin: 0; width: 44mm; break-inside: avoid; }
.pimg { height: 84mm; border: 2.2mm solid #1c2740; border-radius: 6mm; overflow: hidden; background: #0d1626; }
.pimg img { width: 100%; height: 100%; object-fit: cover; object-position: top; display: block; }
.ph figcaption { padding: 2mm 0; flex-direction: column; align-items: flex-start; gap: 1mm; }
.codebox { margin: 0 0 5mm; border-radius: 3mm; overflow: hidden; break-inside: avoid; border: 1px solid #23314f; }
.codebox .h { background: var(--navy2); color: #9fb3d9; font: 600 8pt Consolas,monospace; padding: 2mm 3.5mm; display: flex; justify-content: space-between; }
.codebox .h b { color: #fca5a5; } .codebox .h b.ok { color: #86efac; }
.codebox pre { margin: 0; background: var(--navy); color: #dbe7ff; font: 7.6pt/1.5 Consolas,monospace; padding: 3mm 3.5mm; white-space: pre-wrap; word-break: break-all; }
/* 설명서·부록 */
.doc table { font-size: 8.7pt; }
.rec { font-size: 8.5pt; } .rec h2 { font-size: 13pt; } .rec h3 { font-size: 10.5pt; } .rec li { margin: .3mm 0; }
.rec img { display: none; }
.scope { margin-bottom: 4mm; } .sh, .why { break-after: avoid; } .sh { display: flex; align-items: baseline; gap: 3mm; border-bottom: 2px solid var(--blue); padding-bottom: 1mm; }
.sh span { font: 700 8pt Consolas,monospace; color: var(--blue); letter-spacing: .1em; } .sh b { font-size: 12pt; color: #12245e; }
.why { font-size: 8.8pt; color: var(--muted); margin: 1.5mm 0 1mm; }
.sc { font-size: 8.2pt; table-layout: fixed; margin-top: 1mm; } .sc td { padding: 1.6mm 2mm; word-break: break-all; } .sc code { font-size: 7.4pt; }
.sc .cc { font: 700 7.4pt Consolas,monospace; color: var(--blue); } .dn td b { font-weight: 600; }
.mk { text-align: center; font-weight: 800; } .mk.ok { color: #16a34a; }
.ct { font-size: 8pt; table-layout: fixed; } .ct td { padding: 1.4mm 1.8mm; } .ct td b { color: var(--blue); font-family: Consolas,monospace; }
.ct .val { word-break: break-all; } .ct .val code { font-size: 7.2pt; background: none; padding: 0; } .ct .val .det { color: var(--muted); font-size: 7.2pt; } .ct .val > div + div { margin-top: 1mm; }
.ct .wh { color: var(--muted); font-size: 7.4pt; }
.sum { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5mm 6mm; background: var(--soft); border-radius: 2.5mm; padding: 3mm 4mm; font-size: 8.6pt; margin-bottom: 3mm; }
.rt code.rs { display: inline; } .rt { font-size: 7.9pt; table-layout: fixed; } .rt th { font-size: 8pt; } .rt td { padding: 1.5mm 1.8mm; }
.rt td b { color: var(--ink); } .rt .det { color: var(--muted); font-size: 7.4pt; margin-top: .6mm; word-break: break-all; }
.rt code { font-size: 7pt; background: none; padding: 0; color: #2f3b5c; display: block; }
.rt .mk { text-align: center; font-weight: 800; } .rt .mk.ok { color: #16a34a; } .rt .mk.no { color: #dc2626; }
.st { display: inline-block; font: 700 7.2pt Consolas,monospace; border-radius: 99px; padding: .2mm 2mm; margin-bottom: .8mm; }
.st.ok { background: #dcfce7; color: #166534; } .st.no { background: #fee2e2; color: #991b1b; }
.na { color: #a0a8bd; }
.small { font-size: 8.8pt; color: var(--muted); }
</style></head><body>

<section class="cover">
  <div class="band">
    <div class="who"><span>제출자</span><b>김수현</b></div>
    <div class="k">ASSIGNMENT 08 · WEBAUTHN PASSKEY</div>
    <h1>자기소개 페이지에<br>패스키로 잠근 본인 전용 비공개 영역</h1>
    <p>과제 1의 소개 페이지는 그대로 두고, 비밀번호 없이 패스키로만 열리는 공간을 붙였습니다.</p>
    <div class="term"><i></i><i></i><i></i>~/kim-suhyun/private<b>🔒 PASSKEY ONLY</b></div>
  </div>
  <div class="cbody">
    <div class="info">
      <div class="box"><div class="t">RESULT URL</div><div class="v"><a href="${PROD}">${PROD.replace('https://', '')}</a></div><div class="s">비공개 영역: /private · 새 시크릿 창에서 바로 열림</div></div>
      <div class="box"><div class="t">SOURCE URL</div><div class="v"><a href="${SRC}">${SRC.replace('https://', '')}</a></div><div class="s">공개 저장소 · 설명서·검증 기록 포함</div></div>
    </div>
    <div class="stats">
      <div class="stat"><b>${total}</b><span>자동 검증 통과 (HTTPS)</span></div>
      <div class="stat"><b>0</b><span>비밀번호 입력 칸</span></div>
      <div class="stat"><b>2</b><span>패스키 등록 계정</span></div>
      <div class="stat"><b>401·403</b><span>로그인 없음 · 남의 자료</span></div>
    </div>
    <div class="notice"><b>넣은 내용에 대해 (C12)</b> 비공개 영역의 메모·목록·지원 현황 카드는 모두 과제용으로 직접 만들어 넣은 <b>가상의 내용</b>입니다. 공개 영역의 이름·사진·연락처·이력은 과제 1에서 공개한 소개 내용을 그대로 둔 것입니다(C11). 검증 기록의 "주인"·"테스터"는 가상 인증기로 만든 시험용 계정이고, 세션 값은 앞 4글자만 남기고 가렸습니다.</div>
    <div class="toc"><span><b>01</b>과제 1에서 달라진 점·특징</span><span><b>02</b>범위 구현: 공개키·챌린지·분실</span><span><b>03</b>완료 확인 6가지</span><span><b>04</b>기준별 기록 값</span><span><b>05</b>실제 주소 확인</span><span><b>06</b>인증 구현 설명서</span><span><b>07</b>검증 화면</span><span><b>++</b>부록: 검증 기록 전문</span></div>
    <div class="small" style="margin-bottom:10mm">제출자 <b style="color:var(--ink)">김수현</b> · 제출일 2026-12-22 · 검증 기록 ${made}</div>
  </div>
</section>

<section class="pg"><h2><span class="n">01</span>과제 1에서 달라진 점</h2>
<p class="lead">과제 1의 공개 소개 페이지는 내용을 그대로 두었고(C11), 그 위에 서버와 비공개 영역을 붙였습니다.</p>
<table><thead><tr><th style="width:24mm">구분</th><th style="width:40mm">과제 1</th><th>과제 8 (지금)</th></tr></thead><tbody>
${changes.map(([a, b, c]) => `<tr><td><b>${a}</b></td><td>${b}</td><td>${c}</td></tr>`).join('')}
</tbody></table>
<h3>특징과 차별점</h3>
<p class="lead" style="margin-top:0">과제 기준(로그인 없이 막기, 계정 간 차단, 챌린지 재사용 거절)에 더해, 실제로 쓸 때 생기는 빈틈을 막은 것들입니다.</p>
<div class="feat">${features.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div>
</section>

<section class="pg part"><h2><span class="n">02</span>과제 범위 구현: 공개키 · 일회용 챌린지 · 패스키 분실 대비</h2>
<p class="lead">과제의 범위인 세 가지를 각각 어떻게 구현했고(코드 위치), 실제로 실행해서 무엇이 나왔는지(검증 기록 값) 나란히 적었습니다. 값은 시험 주소 자동 검증(${total}, ${made})에서 나온 그대로입니다.</p>
${SCOPE.map((x) => `<div class="scope"><div class="sh"><span>${x.k}</span><b>${x.t}</b></div><p class="why">${x.why}</p>
<table class="sc"><colgroup><col style="width:30mm"><col><col style="width:62mm"><col style="width:15mm"></colgroup>
<thead><tr><th>할 일</th><th>어떻게 구현했나</th><th>실행해서 나온 값</th><th>기준</th></tr></thead><tbody>
${x.rows.map(([a, b2, c, d]) => `<tr><td><b>${a}</b></td><td>${b2}</td><td>${c}</td><td class="cc">${d}</td></tr>`).join('')}
</tbody></table></div>`).join('')}
</section>

<section class="pg part"><h2><span class="n">03</span>완료 확인 6가지</h2>
<p class="lead">과제를 마쳤다고 말할 수 있는 여섯 가지를, 한 일과 근거 값으로 확인했습니다.</p>
<table class="sc dn"><colgroup><col style="width:7mm"><col style="width:46mm"><col style="width:42mm"><col><col style="width:22mm"></colgroup>
<thead><tr><th></th><th>확인할 것</th><th>어떻게 했나</th><th>근거 (실행 결과)</th><th>볼 곳</th></tr></thead><tbody>
${DONE.map(([a, b2, c, d], i) => `<tr><td class="mk ok">✓</td><td><b>${a}</b></td><td>${b2}</td><td>${c}</td><td class="cc">${d}</td></tr>`).join('')}
</tbody></table>
<h3>인증 구현 설명서 여섯 항목</h3>
<p class="lead" style="margin-top:0">설명서 전문은 6장에 있습니다. 항목마다 무엇을 적었는지 요약입니다.</p>
<table class="sc"><colgroup><col style="width:8mm"><col style="width:38mm"><col></colgroup>
<thead><tr><th></th><th>항목</th><th>적은 내용</th></tr></thead><tbody>
${SIX.map(([n, t, d]) => `<tr><td><b>${n}</b></td><td><b>${t}</b></td><td>${d}</td></tr>`).join('')}
</tbody></table>
</section>

<section class="pg part"><h2><span class="n">04</span>기준별 기록 값</h2>
<p class="lead">기준마다 실제로 기록된 값(챌린지 값, 응답 코드, 건수 등)과 자세히 볼 곳입니다. 응답 코드는 <span class="st ok">200</span> 성공, <span class="st no">4xx</span> 거절입니다.</p>
<table class="ct"><colgroup><col style="width:12mm"><col style="width:52mm"><col><col style="width:27mm"></colgroup>
<thead><tr><th>기준</th><th>기준 내용</th><th>기록된 값</th><th>자세히</th></tr></thead><tbody>
${CRIT.map(([c, t]) => { const x = critValue(c); return `<tr><td><b>${c}</b></td><td>${t}</td><td class="val">${x.v}</td><td class="wh">${x.w}</td></tr>`; }).join('')}
</tbody></table></section>

<section class="pg part"><h2><span class="n">05</span>실제 주소 확인</h2>
<p class="lead">실제 결과물 주소를 매번 새 브라우저 창(쿠키 없음, 시크릿 창과 같음)으로 열어 확인했습니다. 가입·로그인 없이 읽기만 했습니다.</p>
<div class="grid2">
${frame('img/p01-첫화면.png', '1. 첫 화면: 공개 소개 페이지', 'C03·C10·C11', { dark: false, url: 'passkey-intro.flameehyun.workers.dev', h: 58 })}
${frame('img/p03-로그인없이-잠금화면.png', '3. 로그인 없이 /private: 잠금 화면만', 'C15·C35', { h: 58 })}
</div>
${frame('img/p02-공개비공개-구분.png', '2. 첫 화면 아래: "여기까지 공개 · 여기부터 비공개" 경계', 'C13', { dark: false, url: 'passkey-intro.flameehyun.workers.dev', h: 24 })}
<div class="grid2">
<div class="codebox"><div class="h"><span>GET /api/private/items · 쿠키 없음</span><b>${facts.api.status} Unauthorized</b></div><pre>${esc(facts.api.body)}

GET /api/private/items/a-1 · 쿠키 없음
→ ${facts.apiItem.status} ${esc(facts.apiItem.body)}</pre></div>
<div class="codebox"><div class="h"><span>view-source: /private (${facts.source.bytes}바이트)</span><b class="ok">비공개 항목 제목 ${facts.source.found.length}건</b></div><pre>${esc(srcHead)}</pre></div>
</div>
<p class="small" style="margin-top:-2mm">왼쪽: 비공개 자료를 서버에 직접 요청하면 401로 거절됩니다(C16·C17). 오른쪽: 로그인 없이 받은 페이지 소스 전체에 비공개 항목 제목이 하나도 없습니다(C18).</p>
<div class="grid2" style="margin-top:4mm">
${frame('img/p06-소스저장소.png', '4. 소스 URL: 로그인 없이 열리는 공개 저장소', 'C02·C03', { dark: false, url: 'github.com/flameehyun/passkey-intro', h: 50 })}
<div class="phones">
${phone('img/p07-휴대폰-잠금화면.png', '휴대폰 폭 잠금 화면', '')}
${phone('img/p08-아이폰-본인로그인.png', '실제 아이폰 Face ID로 연 "본인" 계정', 'C26')}
</div></div>
</section>

<section class="pg part np doc"><h2><span class="n">06</span>인증 구현 설명서</h2>
${md(guide, 'docs/')}
</section>

<section class="pg part"><h2><span class="n">07</span>검증 화면</h2>
<p class="lead">시험 주소(HTTPS)에서 브라우저 가상 인증기로 계정 A(주인)·B(테스터)를 만들어 자동 검증하며 찍은 화면입니다. 전체 화면은 <a href="${BLOB}evidence/test/screens">evidence/test/screens</a>에 있습니다.</p>
<div class="grid2">
${frame(EV + '01-A-로그인후.png', '1. A(주인)의 비공개 영역 · 항목 4개', 'C14·C36')}
${frame(EV + '02-B-로그인후.png', '2. B(테스터)의 비공개 영역 · A와 다른 내용', 'C14·C36')}
${frame(EV + '04-등록취소.png', '3. 등록 도중 취소: 안내만, 저장 없음', 'C25', { pos: 'center 30%' })}
${frame(EV + '05-A-패스키2개.png', '4. 패스키 2개: 이름과 등록 날짜', 'C42·C43', { pos: '100% 22%' })}
${frame(EV + '07-마지막패스키-삭제막힘.png', '5. 마지막 패스키는 지울 수 없음', 'C46', { pos: 'center 20%' })}
${frame(EV + '09-기기목록-보안기록.png', '6. 로그인된 기기 · 보안 기록', '', { pos: '100% 40%' })}
${frame(EV + '13-한번더확인-연장.png', '7. 중요한 작업 전 한 번 더 확인', '', { pos: 'top' })}
${frame(EV + '14-지원현황-보드.png', '8. 지원 현황 보드 (가상)', '', { pos: 'center 55%' })}
</div></section>

<section class="pg part np rec"><h2><span class="n">++</span>부록 · 검증 기록 전문</h2>
<p class="small">원본: <a href="${BLOB}evidence/test/검증기록.md">${BLOB}evidence/test/검증기록.md</a></p>
<div class="sum"><span>대상 <b>시험 주소 (HTTPS)</b> · 실제 주소와 같은 코드, 다른 DB</span><span>인증기 <b>브라우저 가상 인증기</b></span><span>결과 <b>${total} 통과</b> · ${made}</span><span>세션 값은 앞 4글자만 남기고 가림</span></div>
${recordTables(record)}
</section>
</body></html>`;

writeFileSync(`${DIR}/제출문.html`, html);
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });
const page = await browser.newPage();
await page.goto('file:///' + process.cwd().replace(/\\/g, '/') + `/${DIR}/제출문.html`, { waitUntil: 'networkidle' });
await page.pdf({
  path: `${DIR}/과제8_제출문.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:7px;color:#8a93ab;width:100%;text-align:center">김수현 · 과제 8 제출문 · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
await browser.close();
console.log('ok', `${DIR}/과제8_제출문.pdf`);
