import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { destroySession, readSession } from '../middleware/session';
import { deviceLabel, logEvent } from '../lib/activity';

/** 로그아웃: 서버의 세션 행을 지우고 쿠키도 지운다. 이후 같은 쿠키는 401 (T08-C33) */
const logout = new Hono<AppEnv>();

logout.post('/', async (c) => {
  const me = await readSession(c);
  if (me) await logEvent(c.env.DB, { userId: me.id, kind: 'logout', ok: true, credentialId: me.credentialId, device: deviceLabel(c.req.header('User-Agent')) });
  await destroySession(c);
  return c.json({ ok: true });
});

export default logout;
