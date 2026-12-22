/* 공개 소개 페이지: 펼치기 버튼, 강점/자기소개서 넘기기, 움직임 줄이기 */
document.querySelectorAll('button[aria-controls]').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var expanded = btn.getAttribute('aria-expanded') === 'true';
    var detail = document.getElementById(btn.getAttribute('aria-controls'));
    btn.setAttribute('aria-expanded', String(!expanded));
    detail.hidden = expanded;
    fitLeft();
  });
});

function showPage(n, focus) {
  document.getElementById('page-1').hidden = n !== '1';
  document.getElementById('page-1-wide').hidden = n !== '1';
  document.getElementById('page-2').hidden = n !== '2';
  document.body.classList.toggle('on-page-2', n === '2');
  if (typeof fitLeft === 'function') fitLeft();
  document.querySelectorAll('.dot').forEach(function (d) {
    if (d.dataset.page === n) d.setAttribute('aria-current', 'page');
    else d.removeAttribute('aria-current');
  });
    if (focus) {
    history.replaceState(null, '', n === '2' ? '#cover-letter' : location.pathname + location.search);
    var h = document.getElementById(n === '2' ? 'essay-title' : 'strengths-title');
    h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
    document.querySelector('.right').scrollIntoView({ block: 'start' });
  }
}
document.querySelectorAll('[data-page]').forEach(function (b) {
  b.addEventListener('click', function () { showPage(b.dataset.page, true); });
});
if (location.hash === '#cover-letter') showPage('2', false);

/* 넓은 화면: 왼쪽 프로필 카드와 오른쪽 칸의 아래 끝 맞추기.
   차이가 작을 때(질문 한두 개 펼침)만 왼쪽을 늘리고, 많이 펼쳐 차이가 크면 빈 칸이 생기지 않게 그대로 둔다. */
var leftCol = document.querySelector('.left');
var rightCol = document.querySelector('.right');
function fitLeft() {
  if (!leftCol || !rightCol) return;
  leftCol.style.minHeight = '';
  if (!window.matchMedia('(min-width: 861px)').matches) return;
  var diff = rightCol.offsetHeight - leftCol.offsetHeight;
  if (diff > 0 && diff <= 200) leftCol.style.minHeight = rightCol.offsetHeight + 'px';
}
window.addEventListener('resize', fitLeft);
window.addEventListener('load', fitLeft);
if (document.fonts) document.fonts.ready.then(fitLeft);
fitLeft();

var mt = document.querySelector('.motion-toggle');
var root = document.documentElement;
function setMotion(off, save) {
  root.classList.toggle('reduce-motion', off);
  mt.setAttribute('aria-pressed', String(off));
  if (save) { try { localStorage.setItem('reduceMotion', off ? '1' : '0'); } catch (e) {} }
}
var saved = null;
try { saved = localStorage.getItem('reduceMotion'); } catch (e) {}
setMotion(saved === null ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : saved === '1', false);
mt.addEventListener('click', function () { setMotion(mt.getAttribute('aria-pressed') !== 'true', true); });
