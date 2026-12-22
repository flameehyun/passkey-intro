import { Hono } from 'hono';
import type { AppEnv } from './types';
import { fail } from './lib/util';
import { requireSession } from './middleware/session';
import { rateLimitAuth } from './middleware/ratelimit';
import register from './routes/register';
import login from './routes/login';
import logout from './routes/logout';
import passkeys from './routes/passkeys';
import priv from './routes/private';
import sessions from './routes/sessions';
import reauth from './routes/reauth';
import apps from './routes/applications';
import { STEP_UP_MS, IDLE_TIMEOUT_MS, recentlyVerified } from './middleware/session';

const app = new Hono<AppEnv>();

// API 응답 공통: 캐시 금지, 형식 추측 금지
app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

// 상태를 바꾸는 요청은 우리 사이트에서 보낸 것만 받는다 (CSRF 방지, SameSite=Strict 쿠키와 함께)
app.use('/api/*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('Origin') !== c.env.ORIGIN) {
    return fail(c, 403, 'bad_origin');
  }
  await next();
});

// 요청 본문은 16KB까지만 받는다 (패스키 응답은 보통 2KB 안쪽)
app.use('/api/*', async (c, next) => {
  const len = Number(c.req.header('Content-Length') || 0);
  if (len > 16 * 1024) return fail(c, 413, 'payload_too_large');
  await next();
});

// 로그인 없이 부를 수 있는 인증 요청은 IP당 1분 30번까지
app.use('/api/register/*', rateLimitAuth);
app.use('/api/login/*', rateLimitAuth);
app.use('/api/reauth/*', rateLimitAuth);

// 화면이 처음에 읽는 설정값 (가입을 받는지)
app.get('/api/config', (c) => c.json({ registrationOpen: c.env.REGISTRATION_OPEN === 'true', rpId: c.env.RP_ID }));

app.route('/api/register', register);
app.route('/api/login', login);
app.route('/api/logout', logout);
app.route('/api/passkeys', passkeys);
app.route('/api/private', priv);
app.route('/api/reauth', reauth);
app.route('/api/private/applications', apps);
app.route('/api', sessions); // /api/sessions, /api/activity

app.get('/api/me', requireSession, (c) => {
  const u = c.get('user');
  return c.json({
    user: { id: u.id, displayName: u.displayName },
    sessionExpiresAt: u.sessionExpiresAt,
    // 화면이 "남은 시간"과 "한 번 더 확인이 필요한지"를 그리는 데 쓰는 값
    stepUpUntil: recentlyVerified(u) ? (u.verifiedAt ?? u.createdAt) + STEP_UP_MS : null,
    idleTimeoutMs: IDLE_TIMEOUT_MS,
    serverNow: Date.now(),
  });
});

app.all('/api/*', (c) => fail(c, 404, 'not_found'));

// 그 밖의 주소는 public/ 폴더의 정적 파일 (공개 소개 페이지, 비공개 영역의 빈 화면)
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
