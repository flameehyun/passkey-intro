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

  /*
   * 기기에 남은 패스키 정리 (WebAuthn Signal API).
   * 서버에서 패스키를 지워도 휴대폰·노트북의 비밀번호 관리자에는 남아 있어서, 다음에 또 고르게 된다.
   * 지원하는 브라우저(Chrome 132+ 등)에서는 "이 사이트에서 이 패스키는 이제 없다"고 알려 기기에서도 정리하게 한다.
   * 지원하지 않는 브라우저에서는 아무 일도 하지 않는다 (기능은 그대로 동작).
   */
  var PKC = window.PublicKeyCredential;
  var signal = {
    supported: !!(PKC && PKC.signalAllAcceptedCredentials),
    unknown: function (credentialId) {
      if (!PKC || !PKC.signalUnknownCredential || !config.rpId) return false;
      PKC.signalUnknownCredential({ rpId: config.rpId, credentialId: credentialId }).catch(function () {});
      return true;
    },
    accepted: function (device, ids) {
      if (!PKC || !config.rpId || !device || !device.userHandle) return false;
      if (PKC.signalAllAcceptedCredentials) {
        PKC.signalAllAcceptedCredentials({ rpId: config.rpId, userId: device.userHandle, allAcceptedCredentialIds: ids }).catch(function () {});
      }
      if (PKC.signalCurrentUserDetails) {
        PKC.signalCurrentUserDetails({ rpId: config.rpId, userId: device.userHandle, name: device.name, displayName: device.name }).catch(function () {});
      }
      return !!PKC.signalAllAcceptedCredentials;
    }
  };

  function err(code, cause) { var e = new Error(code); e.code = code; e.cause = cause; return e; }

  async function raw(method, url, body) {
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

  /*
   * 한 번 더 확인 (재인증). 서버가 401 reauth_required 를 주면(중요한 작업인데 확인한 지 5분이 지남)
   * 지문·얼굴로 다시 확인하고, 원래 요청을 한 번만 다시 보낸다. 취소하면 원래 작업도 하지 않는다.
   */
  var hooks = {};
  async function stepUp() {
    hooks.beforeReauth && hooks.beforeReauth();
    var optionsJSON = await raw('POST', '/api/reauth/options');
    var response;
    try { response = await W.startAuthentication({ optionsJSON: optionsJSON }); }
    catch (e) { throw authenticatorError(e); }
    var d = await raw('POST', '/api/reauth/verify', { response: response });
    hooks.afterReauth && hooks.afterReauth(d);
    return d;
  }
  async function call(method, url, body) {
    try { return await raw(method, url, body); }
    catch (e) {
      if (e.code !== 'reauth_required') throw e;
      await stepUp();
      return raw(method, url, body);
    }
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
      try {
        var d = await raw('GET', '/api/me');
        var skew = Date.now() - d.serverNow; // 서버와 이 기기 시계 차이
        return {
          id: d.user.id, name: d.user.displayName,
          expiresAt: d.sessionExpiresAt + skew,
          stepUpUntil: d.stepUpUntil ? d.stepUpUntil + skew : 0,
          idleTimeoutMs: d.idleTimeoutMs
        };
      }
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
      var d;
      try { d = await call('POST', '/api/login/verify', { response: response }); }
      catch (e) {
        // 서버에 없는 패스키(지운 패스키)로 로그인하려 했으면, 기기에도 지우라고 알린다
        if (e.code === 'unknown_credential') e.deviceCleaned = signal.unknown(response.id);
        throw e;
      }
      return { id: d.user.id, name: d.user.displayName };
    },

    /*
     * 패스키 자동완성 로그인 (conditional mediation).
     * 입력 칸(autocomplete="username webauthn")을 누르면 브라우저가 저장된 패스키를 추천하고, 고르면 바로 로그인된다.
     * 다른 로그인 버튼을 누르면 라이브러리가 이 대기 요청을 자동으로 취소한다.
     */
    autofillSupported: function () { return W && W.browserSupportsWebAuthnAutofill ? W.browserSupportsWebAuthnAutofill() : Promise.resolve(false); },
    // stillWanted(): 자동완성을 정말 시작해도 되는지. 그 사이 "패스키로 열기"를 눌렀다면 시작하지 않는다
    // (자동완성이 늦게 시작하면 먼저 시작한 로그인 창을 끊어 "취소"가 뜨기 때문)
    loginAutofill: async function (stillWanted) {
      var optionsJSON = await call('POST', '/api/login/options');
      if (stillWanted && !stillWanted()) { var skip = new Error('skipped'); skip.code = 'cancelled'; throw skip; }
      var response;
      try { response = await W.startAuthentication({ optionsJSON: optionsJSON, useBrowserAutofill: true }); }
      catch (e) { throw authenticatorError(e); }
      var d;
      try { d = await call('POST', '/api/login/verify', { response: response }); }
      catch (e) {
        if (e.code === 'unknown_credential') e.deviceCleaned = signal.unknown(response.id);
        throw e;
      }
      return { id: d.user.id, name: d.user.displayName };
    },

    logout: function () { return call('POST', '/api/logout'); },

    items: async function () {
      var d = await call('GET', '/api/private/items');
      return d.items;
    },
    createItem: function (it) { return call('POST', '/api/private/items', it); },
    updateItem: function (id, it) { return call('PATCH', '/api/private/items/' + encodeURIComponent(id), it); },
    deleteItem: function (id) { return call('DELETE', '/api/private/items/' + encodeURIComponent(id)); },

    passkeys: async function () {
      var d = await call('GET', '/api/passkeys');
      // 목록을 받을 때마다 기기에 "이 계정의 패스키는 이것들뿐"이라고 맞춰 둔다 (지운 것·바꾼 이름 반영)
      signal.accepted(d.device, d.passkeys.map(function (k) { return k.id; }));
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
    activity: function () { return call('GET', '/api/activity'); },
    signalSupported: function () { return signal.supported; },

    // 업그레이드 4: 한 번 더 확인, 세션 연장, 지원 현황 보드
    hooks: hooks,
    reauth: stepUp,
    extend: function () { return call('POST', '/api/reauth/extend'); },
    apps: function () { return raw('GET', '/api/private/applications'); },
    createApp: function (a) { return call('POST', '/api/private/applications', a); },
    updateApp: function (id, a) { return call('PATCH', '/api/private/applications/' + encodeURIComponent(id), a); },
    deleteApp: function (id) { return call('DELETE', '/api/private/applications/' + encodeURIComponent(id)); }
  };
})();
