/*
 * Cloudflare 배포 도우미
 *
 *   npm run deploy          처음 배포 + 다시 배포 (DB 만들기 → 테이블 → 배포 → 주소 채우기)
 *   npm run seed:remote     배포된 DB에 가상 비공개 항목 넣기 (계정 A·B 가입 뒤)
 *   npm run deploy:close    가입 닫기 (REGISTRATION_OPEN=false 로 다시 배포)
 *
 * 먼저 `npx wrangler login` 으로 본인 Cloudflare 계정에 로그인해 두어야 해요.
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const TOML = 'wrangler.toml';
const cmd = process.argv[2] || 'deploy';
const run = (c, opts = {}) => execSync(`npx wrangler ${c}`, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'pipe'], ...opts });

function readToml() { return readFileSync(TOML, 'utf8'); }
/** [env.production] 아래쪽에서만 값을 바꾼다 */
function setProd(key, value) {
  const t = readToml();
  const i = t.indexOf('[env.production]');
  const head = t.slice(0, i);
  const prod = t.slice(i).replace(new RegExp(`^${key} = ".*"`, 'm'), `${key} = "${value}"`);
  writeFileSync(TOML, head + prod);
}
const prodValue = (key) => readToml().slice(readToml().indexOf('[env.production]')).match(new RegExp(`^${key} = "(.*)"`, 'm'))?.[1];

function ensureLogin() {
  const who = run('whoami', { stdio: ['inherit', 'pipe', 'pipe'] });
  if (/not authenticated/i.test(who)) {
    console.error('Cloudflare에 로그인되어 있지 않아요. 먼저 `npx wrangler login` 을 실행해 주세요.');
    process.exit(1);
  }
}

function deployAndGetUrl() {
  const out = run('deploy --env production');
  process.stdout.write(out);
  const url = out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0];
  if (!url) throw new Error('배포 주소를 찾지 못했어요. 위 출력을 확인해 주세요.');
  return url;
}

if (cmd === 'deploy') {
  ensureLogin();

  // 1. D1 데이터베이스 (없으면 만들기)
  if (prodValue('database_id') === 'TO_BE_FILLED') {
    const list = JSON.parse(run('d1 list --json'));
    let db = list.find((d) => d.name === 'passkey-intro');
    if (!db) {
      const out = run('d1 create passkey-intro');
      const id = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0];
      if (!id) throw new Error('D1 ID를 찾지 못했어요:\n' + out);
      db = { uuid: id };
    }
    setProd('database_id', db.uuid);
    console.log('✔ D1 데이터베이스:', db.uuid);
  }

  // 2. 테이블 만들기 (이미 적용된 것은 건너뜀)
  process.stdout.write(run('d1 migrations apply passkey-intro --env production --remote', { input: 'y\n' }));

  // 3. 배포 → 주소를 알아낸 뒤 RP_ID·ORIGIN이 다르면 채우고 한 번 더 배포
  let url = deployAndGetUrl();
  const host = new URL(url).host;
  if (prodValue('ORIGIN') !== url || prodValue('RP_ID') !== host) {
    setProd('ORIGIN', url);
    setProd('RP_ID', host);
    console.log(`✔ 주소 설정: ORIGIN=${url}, RP_ID=${host} → 다시 배포`);
    url = deployAndGetUrl();
  }
  console.log(`\n배포 완료: ${url}\n가입 상태: REGISTRATION_OPEN=${prodValue('REGISTRATION_OPEN')}`);
} else if (cmd === 'seed') {
  ensureLogin();
  process.stdout.write(run('d1 execute passkey-intro --env production --remote --file seed/items.sql', { input: 'y\n' }));
  console.log('✔ 가상 비공개 항목을 넣었어요 (표시 이름이 "본인"(또는 "주인"), "테스터"인 계정에)');
} else if (cmd === 'close') {
  ensureLogin();
  setProd('REGISTRATION_OPEN', 'false');
  const url = deployAndGetUrl();
  console.log(`\n✔ 가입을 닫았어요: ${url} 에서 새 계정 만들기는 403 registration_closed`);
} else {
  console.error('알 수 없는 명령:', cmd);
  process.exit(1);
}
