/*
 * Cloudflare 배포 도우미
 *
 *   npm run deploy          실제 주소 배포 (DB 만들기 → 테이블 → 배포 → 주소 채우기)
 *   npm run deploy:test     시험용 주소 배포 (같은 코드, 다른 주소·다른 DB)
 *   npm run seed:remote     실제 DB에 가상 비공개 항목 넣기 (계정 가입 뒤)
 *   npm run deploy:close    가입 닫기 (REGISTRATION_OPEN=false 로 다시 배포)
 *
 * 먼저 `npx wrangler login` 으로 본인 Cloudflare 계정에 로그인해 두어야 해요.
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const TOML = 'wrangler.toml';
const cmd = process.argv[2] || 'deploy';
const ENV = process.argv[3] || 'production';
const DB_NAME = ENV === 'production' ? 'passkey-intro' : `passkey-intro-${ENV}`;
process.env.WRANGLER_HIDE_BANNER = 'true';
const run = (c, opts = {}) => execSync(`npx wrangler ${c}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opts });

/** [env.<ENV>] 구역 안에서만 값을 읽고 바꾼다 */
function section(t) {
  const start = t.indexOf(`[env.${ENV}]`);
  if (start < 0) throw new Error(`wrangler.toml 에 [env.${ENV}] 가 없어요`);
  const rest = t.slice(start + 1);
  const next = rest.search(/\n\[env\.(?!.*\.)[a-z]+\]/); // 다음 [env.xxx] 시작
  const end = next < 0 ? t.length : start + 1 + next;
  return [start, end];
}
function setVal(key, value) {
  const t = readFileSync(TOML, 'utf8');
  const [s, e] = section(t);
  const body = t.slice(s, e).replace(new RegExp(`^${key} = ".*"`, 'm'), `${key} = "${value}"`);
  writeFileSync(TOML, t.slice(0, s) + body + t.slice(e));
}
function getVal(key) {
  const t = readFileSync(TOML, 'utf8');
  const [s, e] = section(t);
  return t.slice(s, e).match(new RegExp(`^${key} = "(.*)"`, 'm'))?.[1];
}

function ensureLogin() {
  const who = run('whoami');
  if (/not authenticated/i.test(who)) {
    console.error('Cloudflare에 로그인되어 있지 않아요. 먼저 `npx wrangler login` 을 실행해 주세요.');
    process.exit(1);
  }
}

function deployAndGetUrl() {
  const out = run(`deploy --env ${ENV}`);
  const url = out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0];
  if (!url) throw new Error('배포 주소를 찾지 못했어요:\n' + out);
  console.log('✔ 업로드:', url);
  return url;
}

if (cmd === 'deploy') {
  ensureLogin();

  // 1. D1 데이터베이스 (없으면 만들기)
  if (getVal('database_id') === 'TO_BE_FILLED') {
    const list = JSON.parse(run('d1 list --json'));
    let db = list.find((d) => d.name === DB_NAME);
    if (!db) {
      const out = run(`d1 create ${DB_NAME}`);
      const id = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0];
      if (!id) throw new Error('D1 ID를 찾지 못했어요:\n' + out);
      db = { uuid: id };
    }
    setVal('database_id', db.uuid);
    console.log(`✔ D1 데이터베이스 ${DB_NAME}:`, db.uuid);
  }

  // 2. 테이블 만들기·바꾸기 (이미 적용된 것은 건너뜀)
  const mig = run(`d1 migrations apply ${DB_NAME} --env ${ENV} --remote`, { input: 'y\n' });
  console.log('✔ 테이블:', /No migrations to apply/i.test(mig) ? '바뀐 것 없음' : '적용함');

  // 3. 배포 → 주소를 알아낸 뒤 RP_ID·ORIGIN이 다르면 채우고 한 번 더 배포
  let url = deployAndGetUrl();
  const host = new URL(url).host;
  if (getVal('ORIGIN') !== url || getVal('RP_ID') !== host) {
    setVal('ORIGIN', url);
    setVal('RP_ID', host);
    console.log(`✔ 주소 설정: ORIGIN=${url}, RP_ID=${host} → 다시 배포`);
    url = deployAndGetUrl();
  }
  console.log(`\n배포 완료 (${ENV}): ${url}\n가입 상태: REGISTRATION_OPEN=${getVal('REGISTRATION_OPEN')}`);
} else if (cmd === 'seed') {
  ensureLogin();
  run(`d1 execute ${DB_NAME} --env ${ENV} --remote --file seed/items.sql`, { input: 'y\n' });
  run(`d1 execute ${DB_NAME} --env ${ENV} --remote --file seed/applications.sql`, { input: 'y\n' });
  console.log('✔ 가상 비공개 항목을 넣었어요 (표시 이름이 "본인"(또는 "주인"), "테스터"인 계정에)');
} else if (cmd === 'close') {
  ensureLogin();
  setVal('REGISTRATION_OPEN', 'false');
  const url = deployAndGetUrl();
  console.log(`\n✔ 가입을 닫았어요: ${url} 에서 새 계정 만들기는 403 registration_closed`);
} else {
  console.error('알 수 없는 명령:', cmd);
  process.exit(1);
}
