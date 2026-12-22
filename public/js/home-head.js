/* 첫 화면이 그려지기 전에 "움직임 줄이기" 설정을 먼저 적용 (깜빡임 방지) */
try { if (localStorage.getItem('reduceMotion') === '1') document.documentElement.classList.add('reduce-motion'); } catch (e) {}
