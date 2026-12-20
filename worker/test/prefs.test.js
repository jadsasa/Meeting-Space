// ทดสอบ: ค่าหน้าตาตามบัญชี + ค่าเริ่มต้นของบริษัท
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';
import { cleanDesign } from '../src/api/prefs.js';

let env;
const execCtx = { waitUntil: () => {} };
function client(ip) {
  let cookie = '';
  const req = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, 'X-Requested-With': 'fetch' };
    if (cookie) headers.Cookie = cookie;
    const res = await worker.fetch(new Request(`https://test.local${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, execCtx);
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  const call = async (name, data = {}) => {
    const r = await req('POST', `/api/call/${name}`, { data });
    if (r.body.error) { const e = new Error(r.body.error.message); e.code = r.body.error.status; throw e; }
    return r.body.result;
  };
  return { req, call };
}
const owner = client('10.8.0.1');
const user = client('10.8.0.2');

before(async () => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test' };
  await owner.req('POST', '/api/auth/signup', { email: 'own@p.co', password: 'password123', displayName: 'เจ้าของ' });
  await owner.call('registerCompany', { companyName: 'บริษัทธีม', displayName: 'เจ้าของ' });
  const inv = await owner.call('createInvite', {});
  await user.req('POST', '/api/auth/signup', { email: 'u@p.co', password: 'password123', displayName: 'พนักงาน' });
  await user.call('acceptInvite', { code: inv.code, displayName: 'พนักงาน' });
});

test('cleanDesign keeps only known keys and values', () => {
  const d = cleanDesign({ theme: 'sunset', style: 'brutal', icon: 'xl', density: 'huge', evil: '<script>', custom: { primary: '#ABCDEF', accent: 'red', mode: 'dark' }, bg: 'upload' });
  assert.deepEqual(d, { theme: 'sunset', style: 'brutal', icon: 'xl', bg: 'upload', custom: { mode: 'dark', primary: '#abcdef' } });
  assert.equal(cleanDesign({ theme: 'Bad Theme!' }), null);
  assert.equal(cleanDesign(null), null);
  assert.throws(() => cleanDesign('x'));
});

test('user prefs saved to account and returned by auth/me', async () => {
  assert.equal((await user.req('GET', '/api/auth/me')).body.account.uiPrefs, null);
  await user.call('saveMyPrefs', { prefs: { theme: 'midnight', style: 'clay', density: 'compact' } });
  const me = (await user.req('GET', '/api/auth/me')).body;
  assert.deepEqual(me.account.uiPrefs, { theme: 'midnight', style: 'clay', density: 'compact' });
  await user.call('saveMyPrefs', { prefs: null });
  assert.equal((await user.req('GET', '/api/auth/me')).body.account.uiPrefs, null);
});

test('company theme default: admin only, visible to members, audited', async () => {
  await assert.rejects(user.call('setCompanyTheme', { theme: { theme: 'forest' } }), (e) => e.code === 'permission-denied');
  await owner.call('setCompanyTheme', { theme: { theme: 'forest', style: 'classic' } });
  const me = (await user.req('GET', '/api/auth/me')).body;
  assert.deepEqual(me.company.themeDefault, { theme: 'forest', style: 'classic' });
  const audit = await owner.call('listAudit', {});
  assert.ok(JSON.stringify(audit).includes('company.themeDefault'));
  await owner.call('setCompanyTheme', { theme: null });
  assert.equal((await user.req('GET', '/api/auth/me')).body.company.themeDefault, null);
});
