/* 공개 소개 페이지: 펼치기 버튼, 강점/자기소개서 넘기기, 움직임 줄이기 */
document.querySelectorAll('button[aria-controls]').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var expanded = btn.getAttribute('aria-expanded') === 'true';
    var detail = document.getElementById(btn.getAttribute('aria-controls'));
    btn.setAttribute('aria-expanded', String(!expanded));
    detail.hidden = expanded;
  });
});

function showPage(n, focus) {
  document.getElementById('page-1').hidden = n !== '1';
  document.getElementById('page-1-wide').hidden = n !== '1';
  document.getElementById('page-2').hidden = n !== '2';
  document.body.classList.toggle('on-page-2', n === '2');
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
