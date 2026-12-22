/*
 * 비공개 영역의 서버 통신. private-ui.js는 이 window.PrivateApi만 씁니다.
 * 패스키 대화상자는 @simplewebauthn/browser가 브라우저의 navigator.credentials를 불러 띄웁니다.
 *
 * 등록:  POST /api/register/options → startRegistration() → POST /api/register/verify
 * 로그인: POST /api/login/options    → startAuthentication() → POST /api/login/verify
 * 로그아웃: POST /api/logout
 * 비공개 자료: GET /api/private/items
 */
(function () {
  var W = window.SimpleWebAuthnBrowser;
  var config = { registrationOpen: false };

  function err(code, cause) { var e = new Error(code); e.code = code; e.cause = cause; return e; }

  async function call(method, url, body) {
    var res = await fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw err(data.error || ('http_' + res.status));
    return data;
  }

  // 인증기(생체인증 창)에서 난 오류를 화면용 코드로 바꿉니다
  function authenticatorError(e) {
    var name = (e && e.cause && e.cause.name) || (e && e.name);
    if (e && e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return err('already_registered', e);
    if (name === 'InvalidStateError') return err('already_registered', e);
    if (name === 'NotAllowedError' || name === 'AbortError') return err('cancelled', e);
    return err('verification_failed', e);
  }

  async function registerCeremony(payload, onStep) {
    onStep && onStep('challenge');
    var optionsJSON = await call('POST', '/api/register/options', payload);
    onStep && onStep('authenticator');
    var response;
    try { response = await W.startRegistration({ optionsJSON: optionsJSON }); }
    catch (e) { throw authenticatorError(e); }
    onStep && onStep('verify');
    // 서버로 보내는 것: 자격 증명 ID, clientDataJSON, attestationObject(공개키 포함). 개인키는 없음
    return call('POST', '/api/register/verify', { response: response });
  }

  window.PrivateApi = {
    ready: fetch('/api/config').then(function (r) { return r.json(); })
      .then(function (c) { config = c; }).catch(function () {}),

    supported: function () { return !!(W && W.browserSupportsWebAuthn()); },
    registrationOpen: function () { return !!config.registrationOpen; },

    session: async function () {
      try { var d = await call('GET', '/api/me'); return { id: d.user.id, name: d.user.displayName }; }
      catch (e) { return null; }
    },

    signup: async function (displayName, keyName, onStep) {
      var d = await registerCeremony({ displayName: displayName, label: keyName }, onStep);
      return { id: d.user.id, name: d.user.displayName };
    },

    login: async function (onStep) {
      onStep && onStep('challenge');
      var optionsJSON = await call('POST', '/api/login/options');
      onStep && onStep('authenticator');
      var response;
      try { response = await W.startAuthentication({ optionsJSON: optionsJSON }); }
      catch (e) { throw authenticatorError(e); }
      onStep && onStep('verify');
      var d = await call('POST', '/api/login/verify', { response: response });
      return { id: d.user.id, name: d.user.displayName };
    },

    logout: function () { return call('POST', '/api/logout'); },

    items: async function () {
      var d = await call('GET', '/api/private/items');
      return d.items;
    },

    passkeys: async function () {
      var d = await call('GET', '/api/passkeys');
      return d.passkeys.map(function (k) {
        return {
          id: k.id, name: k.label, where: k.where,
          current: !!k.current,
          created: k.createdAt.slice(0, 10),
          lastUsed: k.lastUsedAt ? k.lastUsedAt.slice(0, 10) : null
        };
      });
    },

    addPasskey: async function (name, onStep) {
      var d = await registerCeremony({ label: name }, onStep);
      return d.passkey;
    },

    deletePasskey: function (id) { return call('DELETE', '/api/passkeys/' + encodeURIComponent(id)); },
    renamePasskey: function (id, label) { return call('PATCH', '/api/passkeys/' + encodeURIComponent(id), { label: label }); },

    // 업그레이드: 로그인된 기기와 보안 기록
    sessions: async function () { return (await call('GET', '/api/sessions')).sessions; },
    endSession: function (id) { return call('DELETE', '/api/sessions/' + encodeURIComponent(id)); },
    revokeOthers: function () { return call('POST', '/api/sessions/revoke-others'); },
    activity: async function () { return (await call('GET', '/api/activity')).events; }
  };
})();
