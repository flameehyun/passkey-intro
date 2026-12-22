/*
 * 이력서 페이지 도구 (인라인 스크립트 대신: CSP에서 인라인 스크립트를 막기 위해)
 * - "자기소개서 포함"을 고르면 자기소개서 2쪽이 화면·인쇄·PDF 받기에 함께 들어간다
 * - 고른 상태는 주소(?essay=1)에 남아서, 그대로 공유하거나 새로고침해도 유지된다
 */
(function () {
  var box = document.getElementById('with-essay');
  var link = document.getElementById('pdf-link');
  var pages = document.getElementById('pdf-pages');
  var essays = document.querySelectorAll('.paper.essay');

  function apply(on) {
    essays.forEach(function (p) { p.hidden = !on; });
    link.href = on ? '/resume-with-essay.pdf' : '/resume.pdf';
    link.setAttribute('download', on ? '김수현_이력서_자기소개서_보안솔루션엔지니어.pdf' : '김수현_이력서_보안솔루션엔지니어.pdf');
    pages.textContent = on ? '(3쪽)' : '(1쪽)';
  }

  if (box) {
    box.checked = new URLSearchParams(location.search).get('essay') === '1';
    apply(box.checked);
    box.addEventListener('change', function () {
      apply(box.checked);
      history.replaceState(null, '', box.checked ? '?essay=1' : location.pathname);
    });
  }

  document.querySelectorAll('[data-print]').forEach(function (b) {
    b.addEventListener('click', function () { window.print(); });
  });
})();
