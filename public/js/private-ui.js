/*
 * 비공개 영역 화면.
 * 서버와의 통신은 window.PrivateApi(js/passkey.js)만 거칩니다.
 * 서버에서 받은 값은 모두 esc()를 거쳐 화면에 넣습니다.
 */
(function () {
  var app = document.getElementById('app');
  var announcer = document.getElementById('announcer');
  var api = window.PrivateApi;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function say(msg) { announcer.textContent = ''; setTimeout(function () { announcer.textContent = msg; }, 30); }
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  var ICON = {
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M17 6l2 2M14 9l2 2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    device: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
  };

  function gateCard(path, inner) {
    return '<section class="window gate-card">' +
      '<div class="titlebar"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
      '<span aria-hidden="true">' + esc(path) + '</span><span class="right-tag" aria-hidden="true">PRIVATE</span></div>' +
      '<div class="gate-body">' + inner + '</div></section>';
  }

  /* 앱 안 브라우저(카카오톡·인스타그램·네이버 앱 등)는 기기의 패스키를 불러오지 못해 바로 "취소"가 된다.
     그런 곳에서 열면 Safari·Chrome으로 여는 길을 먼저 보여 준다. */
  var UA = navigator.userAgent || '';
  var IN_APP = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|Line\/|DaumApps|everytimeApp|; wv\)/i.test(UA);
  var IS_KAKAO = /KAKAOTALK/i.test(UA);
  var IS_ANDROID = /Android/i.test(UA);
  function inAppBox() {
    if (!IN_APP) return '';
    var here = location.href;
    var open = IS_KAKAO ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(here)
      : IS_ANDROID ? 'intent://' + here.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end' : '';
    var how = IS_ANDROID ? '오른쪽 위 메뉴(⋮)에서 "다른 브라우저로 열기"' : '아래 공유 버튼(↑)에서 "Safari로 열기"';
    return '<div class="note inapp">' + ICON.alert + '<span><strong>앱 안의 브라우저에서는 패스키가 열리지 않아요.</strong> ' +
      (IS_ANDROID ? 'Chrome' : 'Safari') + '에서 열어 주세요. 버튼이 안 되면 ' + how + '를 눌러 주세요.</span></div>' +
      '<div class="actions">' + (open ? '<a class="btn btn-primary" href="' + esc(open) + '">' + (IS_ANDROID ? 'Chrome' : 'Safari') + '에서 열기</a>' : '') +
      '<button class="btn btn-ghost" type="button" data-act="copy-link">주소 복사</button></div>';
  }

  /* 1. 잠금 화면: 로그인 전에는 비공개 항목의 제목조차 없음 */
  function renderLocked(opts) {
    opts = opts || {};
    stopTimers();
    var signup = api.registrationOpen()
      ? '<p>처음이신가요? <button class="link-btn" type="button" data-act="signup">이 기기에 패스키 만들기</button></p>' : '';
    app.innerHTML = gateCard('~/kim-suhyun/private',
      '<span class="lock-icon" aria-hidden="true">' + ICON.lock + '</span>' +
      '<div><p class="kicker">// LOCKED</p><h1>비공개 영역</h1></div>' +
      '<p>본인만 볼 수 있는 공간이에요. <strong>등록한 패스키로 인증해야</strong> 내용이 열려요.</p>' +
      (opts.notice ? '<div class="note">' + ICON.info + '<span>' + esc(opts.notice) + '</span></div>' : '') +
      inAppBox() +
      '<div class="actions"><button class="btn ' + (IN_APP ? 'btn-ghost' : 'btn-primary') + '" type="button" data-act="login">' + ICON.key + '패스키로 열기</button></div>' +
      '<div class="field autofill" hidden><label for="pk-user">또는 저장된 패스키 고르기</label>' +
      '<input id="pk-user" name="username" autocomplete="username webauthn" placeholder="이 칸을 누르면 저장된 패스키가 떠요">' +
      '<span class="hint">비밀번호 칸이 아니에요. 아무것도 입력하지 않아도 돼요.</span></div>' +
      signup +
      '<div class="note">' + ICON.info + '<span>비밀번호는 쓰지 않아요. 기기의 지문·얼굴·PIN으로 확인하고, 서버에는 공개키만 저장돼요.</span></div>');
    focusFirst();
    startAutofill();
  }

  // 잠금 화면에 있는 동안만 자동완성 로그인을 기다린다
  var loginBusy = false; // "패스키로 열기"로 시작한 로그인이 진행 중인지
  function startAutofill() {
    api.autofillSupported().then(function (ok) {
      var box = app.querySelector('.autofill');
      if (!ok || !box || loginBusy) return;
      box.hidden = false;
      api.loginAutofill(function () { return !loginBusy && !!app.querySelector('.autofill'); }).then(function (user) {
        say(user.name + ' 님으로 열었어요');
        renderUnlocked(user);
      }).catch(function (e) {
        if (e.code === 'cancelled' || !app.querySelector('.autofill')) return; // 다른 버튼을 눌러 취소됐거나 화면이 바뀜
        renderResult(e.code, 'login', e.deviceCleaned ? '이 브라우저의 비밀번호 관리자에도 이 패스키는 이제 없다고 알렸어요.' : '');
      });
    });
  }

  /* 2. 가입: 입력 칸은 표시 이름과 패스키 이름뿐 */
  function renderSignup() {
    app.innerHTML = gateCard('~/kim-suhyun/private/new',
      '<div><p class="kicker">// NEW ACCOUNT</p><h1>패스키 만들기</h1></div>' +
      '<p>이 기기에 새 패스키를 만들어요. <strong>개인키는 기기 안에만 남고</strong>, 서버에는 공개키와 자격 증명 ID만 저장돼요.</p>' +
      '<form class="gate-form" data-form="signup">' +
      '<div class="field"><label for="dn">표시 이름</label><input id="dn" name="dn" maxlength="20" required autocomplete="off" placeholder="예: 주인"><span class="hint">화면에만 쓰는 이름이에요. 실명은 넣지 마세요.</span></div>' +
      '<div class="field" style="margin-top:10px"><label for="kn">패스키 이름</label><input id="kn" name="kn" maxlength="30" required autocomplete="off" placeholder="예: 노트북 Windows Hello"><span class="hint">나중에 목록에서 알아볼 수 있는 이름이에요.</span></div>' +
      '<div class="actions" style="margin-top:14px"><button class="btn btn-primary" type="submit">' + ICON.key + '패스키 만들기</button>' +
      '<button class="btn btn-ghost" type="button" data-act="locked">취소</button></div></form>');
    focusFirst();
  }

  /* 3. 진행 중: 지금 어느 단계인지 보여 줌 */
  var STEPS = {
    login: ['서버가 일회용 챌린지 발급', '기기에서 본인 확인 후 서명', '서버가 저장된 공개키로 서명 확인'],
    signup: ['서버가 일회용 챌린지 발급', '기기가 키 쌍 생성 (개인키는 기기에만)', '서버가 공개키 저장'],
    add: ['서버가 일회용 챌린지 발급', '새 인증기가 키 쌍 생성', '서버가 공개키 저장']
  };
  var ORDER = { challenge: 0, authenticator: 1, verify: 2 };
  function renderPending(kind, step) {
    var idx = ORDER[step] || 0;
    var list = STEPS[kind].map(function (s, i) {
      var cls = i < idx ? 'done' : (i === idx ? 'now' : '');
      return '<li class="' + cls + '"><b>' + (i < idx ? '✓' : i + 1) + '</b>' + esc(s) + '</li>';
    }).join('');
    var msg = step === 'authenticator' ? '기기에 뜬 창에서 본인 확인을 마쳐 주세요.' : '잠시만 기다려 주세요.';
    app.innerHTML = gateCard('~/kim-suhyun/private',
      '<div class="spinner" aria-hidden="true"></div>' +
      '<div><p class="kicker">// VERIFYING</p><h1>' + (kind === 'login' ? '패스키 확인 중' : '패스키 만드는 중') + '</h1></div>' +
      '<p>' + msg + '</p><ol class="steps-mini">' + list + '</ol>');
    if (step === 'authenticator') say(msg);
  }

  /* 4. 안 될 때 보이는 화면 */
  var RESULT = {
    'cancelled:login': ['warn', '인증을 취소했어요', '비공개 내용은 열리지 않았어요. 다시 시도할 수 있어요.'],
    'cancelled:signup': ['warn', '패스키 만들기를 취소했어요', '서버에는 아무것도 저장되지 않았어요.'],
    'verification_failed:login': ['bad', '패스키를 확인하지 못했어요', '이 패스키로는 들어갈 수 없어요. 비공개 내용은 열리지 않았어요.'],
    'verification_failed:signup': ['bad', '패스키를 등록하지 못했어요', '서버에는 아무것도 저장되지 않았어요. 다시 시도해 주세요.'],
    'unsupported': ['bad', '이 브라우저는 패스키를 지원하지 않아요', '최신 Chrome, Edge, Safari에서 다시 열어 주세요. https 주소나 localhost에서만 동작해요.'],
    'registration_closed': ['warn', '지금은 새 계정을 만들 수 없어요', '가입을 닫아 두었어요. 이미 등록한 패스키가 있다면 그것으로 열어 주세요.'],
    'display_name_taken': ['warn', '이미 쓰고 있는 표시 이름이에요', '다른 표시 이름으로 다시 시도해 주세요. 서버에는 아무것도 저장되지 않았어요.'],
    'invalid_display_name': ['warn', '표시 이름을 확인해 주세요', '1~20자로 입력해 주세요. 서버에는 아무것도 저장되지 않았어요.'],
    'challenge_not_found': ['bad', '시간이 지나 다시 시도해야 해요', '일회용 챌린지가 만료됐거나 이미 쓰였어요. 처음부터 다시 시도해 주세요.'],
    'rate_limited': ['warn', '요청이 너무 많아요', '짧은 시간에 인증 요청이 많이 들어왔어요. 1분 뒤 다시 시도해 주세요.'],
    'unknown_credential': ['bad', '등록되지 않은 패스키예요', '지웠거나 이 사이트에 등록하지 않은 패스키예요. 비공개 내용은 열리지 않았어요.']
  };
  function renderResult(code, kind, extra) {
    var r = RESULT[code + ':' + kind] || RESULT[code] || RESULT['verification_failed:login'];
    var icon = r[0] === 'bad' ? ICON.x : ICON.alert;
    app.innerHTML = gateCard('~/kim-suhyun/private',
      '<span class="lock-icon ' + r[0] + '" aria-hidden="true">' + icon + '</span>' +
      '<div><p class="kicker">// ' + esc(code.toUpperCase()) + '</p><h1>' + esc(r[1]) + '</h1></div>' +
      '<p>' + esc(r[2]) + '</p>' +
      (extra ? '<p class="muted" style="font-size:.85rem">' + esc(extra) + '</p>' : '') +
      (code === 'cancelled' || code === 'unsupported' ? inAppBox() : '') +
      '<div class="actions">' +
      (code === 'unsupported' ? '' : '<button class="btn btn-primary" type="button" data-act="' + (kind === 'signup' ? 'signup' : 'login') + '">다시 시도</button>') +
      '<button class="btn btn-ghost" type="button" data-act="locked">처음으로</button></div>');
    say(r[1]);
    focusFirst();
  }

  /* 5. 로그인 후: 비공개 항목 + 패스키 관리 */
  var lastAdded = null;
  async function renderUnlocked(user) {
    var items, keys, sess, events, info, board;
    try {
      var r = await Promise.all([api.items(), api.passkeys(), api.sessions(), api.activity(), api.session(), api.apps()]);
      items = r[0]; keys = r[1]; sess = r[2]; events = r[3].events; info = r[4]; board = r[5];
      if (!info) throw new Error('no_session');
      var failedSince = r[3].failedSinceLastLogin, lastLoginAt = r[3].lastLoginAt;
    }
    catch (e) { return renderLocked({ notice: '세션이 끝났어요. 다시 패스키로 열어 주세요.' }); }

    currentItems = items;
    var itemHtml = items.length ? items.map(function (it) {
      var body = it.list
        ? '<ul>' + it.list.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>'
        : '<p>' + esc(it.text) + '</p>';
      return '<article class="item"><div class="item-head"><span class="kind">' + esc(it.kind) + '</span><span class="date">' + esc(it.date) + '</span></div>' +
        '<h3>' + esc(it.title) + '<span class="tag-fake">가상</span></h3>' + body +
        '<div class="item-actions"><button class="btn btn-ghost btn-mini" type="button" data-act="edit-item" data-id="' + esc(it.id) + '">고치기</button>' +
        '<button class="btn btn-danger" type="button" data-act="delete-item" data-id="' + esc(it.id) + '" data-name="' + esc(it.title) + '">지우기</button></div></article>';
    }).join('') : '<div class="note">' + ICON.info + '<span>아직 비공개 항목이 없어요.</span></div>';

    var only = keys.length <= 1;
    var keyHtml = keys.map(function (k) {
      return '<li class="key' + (k.id === lastAdded ? ' just-added' : '') + '">' +
        '<div class="key-top"><span class="key-name">' + esc(k.name) + (k.current ? '<span class="current">지금 사용 중</span>' : '') + '</span>' +
        '<span class="key-actions"><button class="btn btn-ghost btn-mini" type="button" data-act="rename" data-id="' + esc(k.id) + '" data-name="' + esc(k.name) + '">이름</button>' +
        '<button class="btn btn-danger" type="button" data-act="delete" data-id="' + esc(k.id) + '" data-name="' + esc(k.name) + '">삭제</button></span></div>' +
        '<div class="key-meta"><span class="where">저장 위치: ' + esc(k.where) + '</span>' +
        '<span>등록한 날짜: ' + esc(k.created) + '</span>' +
        '<span>마지막 사용: ' + esc(k.lastUsed || '아직 없음') + '</span></div></li>';
    }).join('');
    lastAdded = null;

    app.innerHTML =
      '<div class="session-bar"><div class="who"><span class="avatar" aria-hidden="true">' + esc(user.name.slice(0, 1)) + '</span>' +
      '<div><strong>' + esc(user.name) + '</strong> 님의 비공개 영역' +
      '<small>패스키로 인증됨 · 세션 남은 시간 <b class="ttl" id="ttl">-</b> · <span id="stepup"></span></small></div></div>' +
      '<div class="bar-actions"><button class="btn btn-ghost btn-mini" type="button" data-act="extend" title="한 번 더 확인 뒤 지금부터 2시간으로 늘려요 (처음 연 때부터 최대 8시간)">시간 연장</button>' +
      '<button class="btn btn-ghost" type="button" data-act="logout">로그아웃</button></div></div>' +
      '<div class="note warn idle-warn" id="idle-warn" role="status" hidden>' + ICON.alert + '<span>아무 동작이 없어 <b id="idle-left">60</b>초 뒤 자동으로 잠겨요. 화면을 누르거나 키를 누르면 계속 열려 있어요.</span></div>' +
      (failedSince ? '<div class="note warn alert-failed" role="alert">' + ICON.alert + '<span><strong>' +
        (lastLoginAt ? '지난번 로그인(' + esc(when(lastLoginAt)) + ') 이후' : '최근') + ' 실패한 로그인 시도가 ' + failedSince + '번 있었어요.</strong> ' +
        '모두 거절돼서 비공개 내용은 열리지 않았어요. 아래 "최근 보안 기록"에서 어떤 기기였는지 확인해 보세요.</span></div>' : '') +
      '<p class="fake-banner">' + ICON.info.replace('<svg', '<svg width="16" height="16"') + '이 영역의 내용은 과제용으로 직접 만든 가상의 내용이에요.</p>' +
      '<div class="layout">' +
      '<section aria-labelledby="items-title"><p class="kicker">// PRIVATE ITEMS · ' + items.length + '건</p><div class="items-head"><h2 id="items-title">비공개 항목</h2><button class="btn btn-ghost btn-mini" type="button" data-act="new-item">+ 메모 쓰기</button></div><div class="items">' + itemHtml + '</div></section>' +
      '<div class="side"><aside class="window keys" aria-labelledby="keys-title"><div class="titlebar"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span aria-hidden="true">~/passkeys</span></div>' +
      '<div class="body"><div><p class="kicker">// PASSKEYS · ' + keys.length + '개</p><h2 id="keys-title">내 패스키</h2></div>' +
      '<ul class="key-list">' + keyHtml + '</ul>' +
      (only ? '<div class="note warn">' + ICON.alert + '<span>패스키가 하나뿐이에요. 이 패스키를 잃으면 다시 들어올 방법이 없으니, 다른 기기나 보안 키로 하나 더 등록해 두세요.</span></div>' : '') +
      '<button class="btn btn-ghost" type="button" data-act="add">+ 패스키 추가</button></div></aside>' +
      sessionsPanel(sess) + '</div></div>' +
      renderBoard(board) +
      activityPanel(events);
    startTimers(info);
  }

  /* 업그레이드: 로그인된 기기 + 최근 보안 기록 */
  function when(ms) {
    return new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  var EVENT_TEXT = {
    login: '로그인', register: '계정 만들기', add_passkey: '패스키 추가', delete_passkey: '패스키 삭제',
    rename_passkey: '패스키 이름 바꾸기', logout: '로그아웃', end_session: '기기 로그아웃',
    add_item: '메모 쓰기', edit_item: '메모 고치기', delete_item: '메모 지우기',
    reauth: '한 번 더 확인', extend_session: '세션 연장',
    add_app: '지원 카드 추가', edit_app: '지원 카드 고치기', delete_app: '지원 카드 지우기'
  };
  var REASON_TEXT = {
    verification_failed: '서명이 맞지 않아 거절', challenge_not_found: '챌린지 재사용·만료로 거절',
    wrong_account: '다른 계정의 패스키라 거절'
  };
  function windowPanel(path, kicker, title, inner, headExtra) {
    return '<section class="window panel"><div class="titlebar"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span aria-hidden="true">' + path + '</span></div>' +
      '<div class="body"><div class="panel-head"><div><p class="kicker">' + kicker + '</p><h2>' + title + '</h2></div>' + (headExtra || '') + '</div>' + inner + '</div></section>';
  }
  function sessionsPanel(sess) {
    var others = sess.filter(function (s) { return !s.current; }).length;
    var sessHtml = '<ul class="row-list">' + sess.map(function (s) {
      return '<li class="row-item"><span class="ic" aria-hidden="true">' + ICON.device + '</span><div>' +
        '<div class="t">' + esc(s.device) + (s.current ? '<span class="badge">지금 이 기기</span>' : '') + '</div>' +
        '<div class="s">패스키: ' + esc(s.passkey) + ' · 로그인 ' + esc(when(s.createdAt)) + ' · 마지막 사용 ' + esc(when(s.lastSeenAt)) + '</div></div>' +
        (s.current ? '<span></span>' : '<button class="btn btn-danger" type="button" data-act="end-session" data-id="' + esc(s.id) + '" data-name="' + esc(s.device) + '">로그아웃</button>') +
        '</li>';
    }).join('') + '</ul>' +
      (others ? '' : '<p class="muted" style="font-size:.8rem">다른 기기에서 로그인된 세션은 없어요.</p>');
    return windowPanel('~/sessions', '// SESSIONS · ' + sess.length + '개', '로그인된 기기', sessHtml,
      others ? '<button class="btn btn-ghost btn-mini" type="button" data-act="revoke-others">다른 기기 모두 로그아웃</button>' : '');
  }
  var SHOW_EVENTS = 10;
  function activityPanel(events) {
    var evHtml = events.length ? '<ul class="row-list events">' + events.map(function (e, i) {
      var title = (EVENT_TEXT[e.kind] || e.kind) + (e.ok ? '' : ' 실패');
      return '<li class="row-item' + (i >= SHOW_EVENTS ? ' extra' : '') + '"><span class="ic ' + (e.ok ? 'ok' : 'bad') + '" aria-hidden="true">' + (e.ok ? ICON.check : ICON.x) + '</span><div>' +
        '<div class="t">' + esc(title) + (e.label ? ' · ' + esc(e.label) : '') + '</div>' +
        '<div class="s">' + (e.ok ? '' : esc(REASON_TEXT[e.reason] || e.reason || '') + ' · ') + esc(e.device || '') + ' · ' + esc(when(e.at)) + '</div></div><span></span></li>';
    }).join('') + '</ul>' : '<p class="muted" style="font-size:.8rem">아직 기록이 없어요.</p>';
    var more = events.length > SHOW_EVENTS
      ? '<button class="btn btn-ghost btn-mini" type="button" data-act="more-events" aria-expanded="false">' + (events.length - SHOW_EVENTS) + '건 더 보기</button>' : '';
    return windowPanel('~/activity', '// ACTIVITY · 최근 ' + events.length + '건', '최근 보안 기록', evHtml +
      '<p class="muted" style="font-size:.74rem;margin-top:8px">IP 주소는 남기지 않고, 브라우저·OS 이름만 기록해요.</p>', more)
      .replace('class="window panel"', 'class="window panel activity-panel"');
  }

  /* 비공개 메모 쓰기·고치기·지우기 */
  var currentItems = [];
  var KIND_TEXT = { MEMO: '메모', LIST: '목록', TODO: '할 일', RETRO: '회고', RESUME: '이력서 메모' };
  function editItem(it) {
    var lines = it ? (it.list ? it.list.map(function (l) { return '- ' + l; }).join('\n') : it.text) : '';
    var opts = Object.keys(KIND_TEXT).map(function (k) {
      return '<option value="' + k + '"' + (it && it.kind === k ? ' selected' : '') + '>' + k + ' · ' + KIND_TEXT[k] + '</option>';
    }).join('');
    var d = dialog('<div><p class="kicker">// ' + (it ? 'EDIT ITEM' : 'NEW ITEM') + '</p><h2>' + (it ? '메모 고치기' : '메모 쓰기') + '</h2></div>' +
      '<form method="dialog" class="field item-form">' +
      '<label for="it-kind">종류</label><select id="it-kind">' + opts + '</select>' +
      '<label for="it-title">제목</label><input id="it-title" maxlength="60" required autocomplete="off">' +
      '<label for="it-body">내용</label><textarea id="it-body" rows="6" maxlength="2000" required></textarea>' +
      '<span class="hint">줄마다 "- "로 시작하면 목록으로 보여요. 과제용이라 실제 개인정보는 쓰지 마세요.</span>' +
      '<div class="actions" style="margin-top:12px"><button class="btn btn-primary" value="ok">저장</button><button class="btn btn-ghost" value="cancel" formnovalidate>취소</button></div></form>');
    d.querySelector('#it-title').value = it ? it.title : '';
    d.querySelector('#it-body').value = lines;
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var raw = d.querySelector('#it-body').value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      var isList = raw.length > 0 && raw.every(function (l) { return /^[-•]\s*/.test(l); });
      var payload = { kind: d.querySelector('#it-kind').value, title: d.querySelector('#it-title').value.trim() };
      if (isList) payload.list = raw.map(function (l) { return l.replace(/^[-•]\s*/, ''); });
      else payload.text = d.querySelector('#it-body').value.trim();
      var user = await api.session();
      try {
        if (it) await api.updateItem(it.id, payload); else await api.createItem(payload);
        toast(it ? '메모를 고쳤어요' : '메모를 저장했어요'); renderUnlocked(user);
      } catch (e) { toast(e.code === 'too_many_items' ? '메모는 50개까지 저장할 수 있어요.' : '저장하지 못했어요.'); }
    });
  }
  function askDeleteItem(id, name) {
    var d = dialog('<div><p class="kicker">// DELETE ITEM</p><h2>이 메모를 지울까요?</h2></div>' +
      '<p class="muted" style="font-size:.9rem"><strong>' + esc(name) + '</strong> 메모를 지우면 되돌릴 수 없어요.</p>' +
      '<form method="dialog" class="actions"><button class="btn btn-danger" style="padding:11px 20px;font-size:.95rem" value="ok">지우기</button><button class="btn btn-ghost" value="cancel">취소</button></form>');
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var user = await api.session();
      try { await api.deleteItem(id); toast('메모를 지웠어요'); renderUnlocked(user); }
      catch (e) { toast(why(e, '지우지 못했어요.')); }
    });
  }

  function askRename(id, name) {
    var d = dialog('<div><p class="kicker">// RENAME PASSKEY</p><h2>패스키 이름 바꾸기</h2></div>' +
      '<form method="dialog" class="field"><label for="rn">새 이름</label><input id="rn" maxlength="30" required autocomplete="off">' +
      '<div class="actions" style="margin-top:12px"><button class="btn btn-primary" value="ok">바꾸기</button><button class="btn btn-ghost" value="cancel" formnovalidate>취소</button></div></form>');
    d.querySelector('#rn').value = name;
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var label = d.querySelector('#rn').value.trim();
      var user = await api.session();
      try { await api.renamePasskey(id, label); toast('이름을 바꿨어요'); renderUnlocked(user); }
      catch (e) { toast('이름을 바꾸지 못했어요.'); }
    });
  }
  function askEndSession(id, name) {
    var d = dialog('<div><p class="kicker">// END SESSION</p><h2>이 기기를 로그아웃할까요?</h2></div>' +
      '<p class="muted" style="font-size:.9rem"><strong>' + esc(name) + '</strong> 에서 열려 있는 비공개 영역이 바로 닫혀요. 그 기기에서 다시 보려면 패스키로 다시 열어야 해요.</p>' +
      '<form method="dialog" class="actions"><button class="btn btn-danger" style="padding:11px 20px;font-size:.95rem" value="ok">로그아웃</button><button class="btn btn-ghost" value="cancel">취소</button></form>');
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var user = await api.session();
      try {
        if (id === '*') { var r = await api.revokeOthers(); toast('다른 기기 ' + r.ended + '곳을 로그아웃했어요'); }
        else { await api.endSession(id); toast('그 기기를 로그아웃했어요'); }
        renderUnlocked(user);
      } catch (e) { toast(why(e, '로그아웃하지 못했어요.')); }
    });
  }

  /* 대화상자: 패스키 이름 입력, 삭제 확인 */
  function dialog(html) {
    var d = document.createElement('dialog');
    d.innerHTML = '<div class="body">' + html + '</div>';
    document.body.appendChild(d);
    d.addEventListener('close', function () { d.remove(); });
    d.showModal();
    return d;
  }

  function askAdd() {
    var d = dialog('<div><p class="kicker">// ADD PASSKEY</p><h2>패스키 추가</h2></div>' +
      '<p class="muted" style="font-size:.88rem">지금 쓰는 것과 <strong>다른 인증기</strong>(다른 기기, 보안 키, 다른 비밀번호 관리자)로 만들어야 해요. 같은 곳에 이미 있으면 기기가 거절할 수 있어요.</p>' +
      '<form method="dialog" class="field"><label for="nk">패스키 이름</label><input id="nk" maxlength="30" required placeholder="예: 휴대폰 Google 비밀번호 관리자" autocomplete="off">' +
      '<div class="actions" style="margin-top:12px"><button class="btn btn-primary" value="ok">만들기</button><button class="btn btn-ghost" value="cancel" formnovalidate>취소</button></div></form>');
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var name = d.querySelector('#nk').value.trim() || '이름 없는 패스키';
      var user = await api.session();
      try {
        var key = await api.addPasskey(name, function (s) { renderPending('add', s); });
        lastAdded = key.id; toast('패스키를 추가했어요'); renderUnlocked(user);
      } catch (e) {
        renderUnlocked(user).then(function () {
          toast(e.code === 'cancelled' ? '패스키 추가를 취소했어요. 저장된 것은 없어요.'
            : e.code === 'already_registered' ? '이 인증기에는 이미 이 계정의 패스키가 있어요. 다른 인증기로 시도해 주세요.'
            : why(e, '패스키를 추가하지 못했어요.'));
        });
      }
    });
  }

  function askDelete(id, name) {
    var d = dialog('<div><p class="kicker">// DELETE PASSKEY</p><h2>패스키를 지울까요?</h2></div>' +
      '<p class="muted" style="font-size:.9rem"><strong>' + esc(name) + '</strong> 패스키를 지우면, 이 패스키로는 더 이상 들어올 수 없어요. ' +
      (api.signalSupported() ? '이 브라우저가 지원하면 기기의 비밀번호 관리자에도 정리하라고 알려요. 다른 기기에 남은 패스키는 그 기기 설정에서 지워 주세요.' : '기기에 남은 패스키는 기기 설정에서 따로 지워 주세요.') + '</p>' +
      '<form method="dialog" class="actions"><button class="btn btn-danger" style="padding:11px 20px;font-size:.95rem" value="ok">지우기</button><button class="btn btn-ghost" value="cancel">취소</button></form>');
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var user = await api.session();
      try {
        await api.deletePasskey(id);
        toast(api.signalSupported() ? '패스키를 지웠어요. 이 브라우저의 비밀번호 관리자에도 알렸어요' : '패스키를 지웠어요');
        renderUnlocked(user);
      }
      catch (e) {
        if (e.code === 'last_passkey') {
          dialog('<div><p class="kicker">// LAST PASSKEY</p><h2>마지막 패스키는 지울 수 없어요</h2></div>' +
            '<p class="muted" style="font-size:.9rem">지우면 이 계정에 다시 들어올 방법이 없어요. 다른 패스키를 먼저 추가한 뒤에 지워 주세요.</p>' +
            '<form method="dialog" class="actions"><button class="btn btn-primary" value="ok">알겠어요</button></form>');
        } else toast(why(e, '지우지 못했어요.'));
      }
    });
  }

  /* ── 업그레이드 4 ─────────────────────────────────────────── */

  /* 한 번 더 확인: 서버가 요구하면 passkey.js 가 지문·얼굴 확인을 띄운다. 그 앞뒤로 안내만 한다 */
  var stepUpUntil = 0;
  api.hooks.beforeReauth = function () { toast('중요한 작업이라 지문·얼굴로 한 번 더 확인할게요'); };
  api.hooks.afterReauth = function () { stepUpUntil = Date.now() + 5 * 60 * 1000; tick(); };
  function why(e, fallback) {
    if (e && e.code === 'cancelled') return '한 번 더 확인을 취소해서 아무것도 바꾸지 않았어요.';
    if (e && e.code === 'wrong_account') return '다른 계정의 패스키예요. 이 계정의 패스키로 확인해 주세요.';
    return fallback;
  }

  /* 남은 시간 + 자리 비움 자동 잠금 (서버도 15분 동안 요청이 없으면 세션을 끝낸다) */
  var IDLE_LOCK_MS = 10 * 60 * 1000, IDLE_WARN_MS = 60 * 1000;
  var timer = null, expiresAt = 0, lastActive = Date.now();
  function markActive() { lastActive = Date.now(); }
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (t) { document.addEventListener(t, markActive, { passive: true }); });
  function fmt(ms) {
    var t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
  }
  function startTimers(info) {
    expiresAt = info.expiresAt; stepUpUntil = info.stepUpUntil || 0; lastActive = Date.now();
    clearInterval(timer); timer = setInterval(tick, 1000); tick();
  }
  function stopTimers() { clearInterval(timer); timer = null; }
  function tick() {
    var ttl = document.getElementById('ttl'); if (!ttl) return;
    var t = Date.now();
    if (t >= expiresAt) return lock('세션 시간(2시간)이 끝나 잠갔어요. 다시 패스키로 열어 주세요.');
    var idle = t - lastActive;
    if (idle >= IDLE_LOCK_MS) return lock('10분 동안 아무 동작이 없어 자동으로 잠갔어요. 서버의 세션도 끝냈어요.');
    ttl.textContent = fmt(expiresAt - t);
    ttl.classList.toggle('low', expiresAt - t < 10 * 60 * 1000);
    var su = document.getElementById('stepup');
    su.textContent = t < stepUpUntil ? '중요한 작업 바로 가능 ' + fmt(stepUpUntil - t) : '중요한 작업은 한 번 더 확인';
    su.className = t < stepUpUntil ? 'stepup on' : 'stepup';
    var warn = document.getElementById('idle-warn');
    var left = IDLE_LOCK_MS - idle;
    warn.hidden = left > IDLE_WARN_MS;
    if (!warn.hidden) document.getElementById('idle-left').textContent = Math.ceil(left / 1000);
  }
  function lock(notice) {
    stopTimers();
    document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); });
    api.logout().catch(function () {}).then(function () { renderLocked({ notice: notice }); });
  }
  async function doExtend() {
    try {
      var r = await api.extend();
      expiresAt = Date.now() + (r.sessionExpiresAt - Date.now());
      toast('세션을 연장했어요. 남은 시간 ' + fmt(r.sessionExpiresAt - Date.now())); tick();
    } catch (e) { toast(why(e, '연장하지 못했어요.')); }
  }

  /* 지원 현황 보드: 회사별로 단계와 "이력서에서 앞세울 점"을 관리한다 (내용은 가상) */
  var STAGE_TEXT = { interest: '관심', applied: '지원함', interview: '면접', offer: '합격', closed: '마감' };
  var STAGE_ORDER = ['interest', 'applied', 'interview', 'offer', 'closed'];
  var currentApps = [];
  function dday(d) {
    if (!d) return '';
    var diff = Math.round((new Date(d + 'T00:00:00') - new Date(new Date().toDateString())) / 86400000);
    return diff === 0 ? 'D-DAY' : diff > 0 ? 'D-' + diff : '지남';
  }
  function renderBoard(b) {
    currentApps = b.applications;
    var flow = '<ol class="stage-flow">' + STAGE_ORDER.map(function (st) {
      var n = currentApps.filter(function (a) { return a.stage === st; }).length;
      return '<li class="st-' + st + (n ? ' has' : '') + '"><span>' + STAGE_TEXT[st] + '</span><b>' + n + '</b></li>';
    }).join('') + '</ol>';
    var sorted = currentApps.slice().sort(function (x, y) {
      return STAGE_ORDER.indexOf(x.stage) - STAGE_ORDER.indexOf(y.stage) || String(x.dueOn || '9').localeCompare(String(y.dueOn || '9'));
    });
    var cards = sorted.map(function (a) {
        var i = STAGE_ORDER.indexOf(a.stage);
        var dd = dday(a.dueOn);
        return '<li class="app-card" data-stage="' + a.stage + '"><span class="stage-badge st-' + a.stage + '">' + STAGE_TEXT[a.stage] + '</span><div class="t">' + esc(a.company) + '</div><div class="r">' + esc(a.role) + '</div>' +
          (a.dueOn ? '<div class="due' + (dd === '지남' ? ' past' : '') + '">다음 일정 ' + esc(a.dueOn) + ' · ' + dd + '</div>' : '') +
          (a.focus ? '<p class="focus"><span>이력서에서 앞세울 점</span>' + esc(a.focus) + '</p>' : '') +
          '<div class="app-actions">' +
          (i > 0 ? '<button class="btn btn-ghost btn-mini" type="button" data-act="move-app" data-id="' + esc(a.id) + '" data-stage="' + STAGE_ORDER[i - 1] + '" aria-label="' + esc(a.company) + ' 카드를 ' + STAGE_TEXT[STAGE_ORDER[i - 1]] + '(으)로">←</button>' : '') +
          (i < STAGE_ORDER.length - 1 ? '<button class="btn btn-ghost btn-mini" type="button" data-act="move-app" data-id="' + esc(a.id) + '" data-stage="' + STAGE_ORDER[i + 1] + '" aria-label="' + esc(a.company) + ' 카드를 ' + STAGE_TEXT[STAGE_ORDER[i + 1]] + '(으)로">→</button>' : '') +
          '<button class="btn btn-ghost btn-mini" type="button" data-act="edit-app" data-id="' + esc(a.id) + '">고치기</button>' +
          '<button class="btn btn-danger" type="button" data-act="delete-app" data-id="' + esc(a.id) + '" data-name="' + esc(a.company) + '">지우기</button></div></li>';
    }).join('');
    return windowPanel('~/applications', '// APPLICATIONS · ' + currentApps.length + '곳', '지원 현황 보드',
      '<p class="muted" style="font-size:.8rem;margin:0 0 10px">회사마다 이력서에서 무엇을 앞세울지 적어 두는 곳이에요. 회사·직무는 모두 가상이에요.</p>' +
      flow + (cards ? '<ul class="board">' + cards + '</ul>' : '<div class="note">' + ICON.info + '<span>아직 지원 카드가 없어요. "+ 지원 추가"로 시작해 보세요.</span></div>'),
      '<button class="btn btn-ghost btn-mini" type="button" data-act="new-app">+ 지원 추가</button>').replace('class="window panel"', 'class="window panel board-panel"');
  }
  function editApp(a) {
    var opts = STAGE_ORDER.map(function (st) { return '<option value="' + st + '"' + (a && a.stage === st ? ' selected' : '') + '>' + STAGE_TEXT[st] + '</option>'; }).join('');
    var d = dialog('<div><p class="kicker">// ' + (a ? 'EDIT' : 'NEW') + ' APPLICATION</p><h2>' + (a ? '지원 카드 고치기' : '지원 추가') + '</h2></div>' +
      '<form method="dialog" class="field item-form">' +
      '<label for="ap-company">회사</label><input id="ap-company" maxlength="40" required autocomplete="off">' +
      '<label for="ap-role">직무</label><input id="ap-role" maxlength="40" required autocomplete="off">' +
      '<label for="ap-stage">단계</label><select id="ap-stage">' + opts + '</select>' +
      '<label for="ap-due">다음 일정 (선택)</label><input id="ap-due" type="date">' +
      '<label for="ap-focus">이력서에서 앞세울 점 (선택)</label><input id="ap-focus" maxlength="120" autocomplete="off" placeholder="예: 로그 분석 실습, 패스키 인증 구현">' +
      '<span class="hint">과제용이라 실제 회사·지원 내역은 쓰지 마세요.</span>' +
      '<div class="actions" style="margin-top:12px"><button class="btn btn-primary" value="ok">저장</button><button class="btn btn-ghost" value="cancel" formnovalidate>취소</button></div></form>');
    d.querySelector('#ap-company').value = a ? a.company : '';
    d.querySelector('#ap-role').value = a ? a.role : '';
    d.querySelector('#ap-due').value = a && a.dueOn ? a.dueOn : '';
    d.querySelector('#ap-focus').value = a && a.focus ? a.focus : '';
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var p = { company: d.querySelector('#ap-company').value.trim(), role: d.querySelector('#ap-role').value.trim(),
        stage: d.querySelector('#ap-stage').value, dueOn: d.querySelector('#ap-due').value || null, focus: d.querySelector('#ap-focus').value.trim() };
      var user = await api.session();
      try {
        if (a) await api.updateApp(a.id, p); else await api.createApp(p);
        toast(a ? '지원 카드를 고쳤어요' : '지원 카드를 추가했어요'); renderUnlocked(user);
      } catch (e) { toast(e.code === 'too_many_applications' ? '지원 카드는 30개까지예요.' : '저장하지 못했어요.'); }
    });
  }
  async function moveApp(id, stage) {
    try {
      await api.updateApp(id, { stage: stage });
      var user = await api.session(); await renderUnlocked(user);
      say('단계를 ' + STAGE_TEXT[stage] + '(으)로 옮겼어요');
    } catch (e) { toast('옮기지 못했어요.'); }
  }
  function askDeleteApp(id, name) {
    var d = dialog('<div><p class="kicker">// DELETE APPLICATION</p><h2>지원 카드를 지울까요?</h2></div>' +
      '<p class="muted" style="font-size:.9rem"><strong>' + esc(name) + '</strong> 카드를 지우면 되돌릴 수 없어요.</p>' +
      '<form method="dialog" class="actions"><button class="btn btn-danger" style="padding:11px 20px;font-size:.95rem" value="ok">지우기</button><button class="btn btn-ghost" value="cancel">취소</button></form>');
    d.addEventListener('close', async function () {
      if (d.returnValue !== 'ok') return;
      var user = await api.session();
      try { await api.deleteApp(id); toast('지원 카드를 지웠어요'); renderUnlocked(user); }
      catch (e) { toast('지우지 못했어요.'); }
    });
  }

  /* 동작 */
  async function doLogin() {
    if (!api.supported()) return renderResult('unsupported');
    loginBusy = true;
    try {
      var user = await api.login(function (s) { renderPending('login', s); });
      say(user.name + ' 님으로 열었어요');
      renderUnlocked(user);
    } catch (e) {
      renderResult(e.code, 'login', e.deviceCleaned ? '이 브라우저의 비밀번호 관리자에도 이 패스키는 이제 없다고 알렸어요. 지원하는 기기라면 다음부터 목록에 나오지 않아요.' : '');
    } finally { loginBusy = false; }
  }

  async function doSignup(form) {
    if (!api.supported()) return renderResult('unsupported');
    var dn = form.querySelector('#dn').value.trim();
    var kn = form.querySelector('#kn').value.trim();
    try {
      var user = await api.signup(dn, kn, function (s) { renderPending('signup', s); });
      toast('패스키를 만들었어요'); renderUnlocked(user);
    } catch (e) { renderResult(e.code, 'signup'); }
  }

  app.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act;
    if (act === 'login') doLogin();
    else if (act === 'signup') api.registrationOpen() ? renderSignup() : renderResult('registration_closed');
    else if (act === 'locked') renderLocked();
    else if (act === 'copy-link') {
      var url = location.origin + '/private';
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { b.textContent = '복사했어요'; say('주소를 복사했어요'); })
        .catch(function () { window.prompt('이 주소를 복사해 Safari·Chrome에 붙여 넣어 주세요', url); });
    }
    else if (act === 'logout') api.logout().then(function () { renderLocked({ notice: '로그아웃했어요. 서버의 세션도 지웠어요.' }); });
    else if (act === 'add') askAdd();
    else if (act === 'delete') askDelete(b.dataset.id, b.dataset.name);
    else if (act === 'rename') askRename(b.dataset.id, b.dataset.name);
    else if (act === 'new-item') editItem(null);
    else if (act === 'edit-item') editItem(currentItems.filter(function (x) { return x.id === b.dataset.id; })[0]);
    else if (act === 'delete-item') askDeleteItem(b.dataset.id, b.dataset.name);
    else if (act === 'end-session') askEndSession(b.dataset.id, b.dataset.name);
    else if (act === 'revoke-others') askEndSession('*', '다른 모든 기기');
    else if (act === 'extend') doExtend();
    else if (act === 'more-events') {
      var open = b.getAttribute('aria-expanded') !== 'true';
      app.querySelector('.events').classList.toggle('all', open);
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? '접기' : (app.querySelectorAll('.events .extra').length + '건 더 보기');
    }
    else if (act === 'new-app') editApp(null);
    else if (act === 'edit-app') editApp(currentApps.filter(function (x) { return x.id === b.dataset.id; })[0]);
    else if (act === 'move-app') moveApp(b.dataset.id, b.dataset.stage);
    else if (act === 'delete-app') askDeleteApp(b.dataset.id, b.dataset.name);
  });
  app.addEventListener('submit', function (ev) {
    var f = ev.target.closest('[data-form="signup"]'); if (!f) return;
    ev.preventDefault(); doSignup(f);
  });

  function focusFirst() {
    var h = app.querySelector('h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }

  // 처음 열 때: 설정을 읽고, 세션이 있으면 바로 비공개 영역, 없으면 잠금 화면
  Promise.resolve(api.ready).then(function () { return api.session(); })
    .then(function (u) { u ? renderUnlocked(u) : renderLocked(); });
})();
