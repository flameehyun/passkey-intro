/* 인쇄 버튼 (인라인 onclick 대신: CSP에서 인라인 스크립트를 막기 위해) */
document.querySelectorAll('[data-print]').forEach(function (b) {
  b.addEventListener('click', function () { window.print(); });
});
