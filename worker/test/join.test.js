// ทดสอบ: ลิงก์เข้าร่วมถาวร, เข้าร่วมทันทีด้วยโดเมนอีเมลบริษัท, คำขอรอ Admin อนุมัติ
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';
import { cleanDomains } from '../src/api/join.js';

let env;
const waits = [];
const execCtx = { waitUntil: (p) => waits.push(p) };
const realFetch = globalThis.fetch;
let mails = [];
const flush = async () => { await Promise.all(waits.splice(0)); };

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
  const signup = (email, name) => req('POST', '/api/auth/signup', { email, password: 'password123', displayName: name });
  return { req, call, signup };
}
const mailsTo = (to) => mails.filter((m) => [].concat(m.to).includes(to));
const linkIn = (m) => (m.text || '').match(/https?:\/\/\S+/g) || [];

const owner = client('10.9.0.1');
let code;

before(async () => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test', RESEND_API_KEY: 're_test', EMAIL_FROM: 'T <t@x.co>' };
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('resend.com')) {
      const b = JSON.parse(init.body);
      for (const m of Array.isArray(b) ? b : [b]) mails.push(m);
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    return realFetch(url, init);
  };
  await owner.signup('boss@jjandm.com', 'เจ้าของ');
  await owner.call('registerCompany', { companyName: 'เจเจ แอนด์ เอ็ม', displayName: 'เจ้าของ' });
});
after(() => { globalThis.fetch = realFetch; });

test('cleanDomains: normalises and blocks public mail providers', () => {
  assert.deepEqual(cleanDomains('@JJandM.com, jjandm.com  sub.jjandm.co.th'), ['jjandm.com', 'sub.jjandm.co.th']);
  assert.throws(() => cleanDomains('gmail.com'), /ใครก็สมัคร/);
  assert.throws(() => cleanDomains('not a domain'), /ไม่ถูกต้อง/);
});

test('new company gets a permanent join link automatically', async () => {
  let s = await owner.call('getJoinSettings');
  assert.equal(s.enabled, true);
  assert.match(s.code, /^J[A-Z0-9]{11}$/);
  s = await owner.call('updateJoinSettings', { enabled: false, domains: 'jjandm.com' });
  assert.equal(s.enabled, true);
  assert.match(s.code, /^J[A-Z0-9]{11}$/);
  assert.equal(s.link, `https://app.test/join?company=${s.code}`);
  assert.deepEqual(s.domains, ['jjandm.com']);
  code = s.code;
  const guest = client('10.9.0.9');
  assert.equal((await guest.call('getJoinInfo', { code })).companyName, 'เจเจ แอนด์ เอ็ม');
});

test('company-domain email: verify by email link, then member immediately (no admin step)', async () => {
  const emp = client('10.9.0.2');
  await emp.signup('somchai@jjandm.com', 'สมชาย');
  mails = [];
  const r = await emp.call('requestJoin', { code, displayName: 'สมชาย ใจดี' });
  assert.equal(r.status, 'verifying');
  await flush();
  const m = mailsTo('somchai@jjandm.com')[0];
  assert.ok(m, 'verification email sent');
  const token = new URL(linkIn(m)[0]).searchParams.get('verify');
  // resend too fast
  await assert.rejects(emp.call('resendJoinVerify'), (e) => e.code === 'resource-exhausted');
  // another account cannot use the link
  const other = client('10.9.0.3');
  await other.signup('other@jjandm.com', 'คนอื่น');
  await assert.rejects(other.call('verifyJoin', { token }), (e) => e.code === 'permission-denied');
  const v = await emp.call('verifyJoin', { token });
  assert.equal(v.status, 'approved');
  const me = (await emp.req('GET', '/api/auth/me')).body;
  assert.equal(me.member.role, 'user');
  assert.equal(me.member.displayName, 'สมชาย ใจดี');
  await assert.rejects(emp.call('verifyJoin', { token }), (e) => e.code === 'not-found'); // ใช้ซ้ำไม่ได้
});

test('other email: pending request, admin notified, approve makes member and emails user', async () => {
  const ext = client('10.9.0.4');
  await ext.signup('nok@gmail.com', 'นก');
  mails = [];
  const r = await ext.call('requestJoin', { code, displayName: 'นก ฟ้าใส' });
  assert.equal(r.status, 'pending');
  await flush();
  assert.equal(mailsTo('boss@jjandm.com').length, 1, 'admin notified');
  assert.equal((await ext.call('myJoinRequest')).status, 'pending');
  // still not a member
  assert.equal((await ext.req('GET', '/api/auth/me')).body.member, null);
  const list = await owner.call('listJoinRequests');
  const req = list.find((x) => x.email === 'nok@gmail.com');
  assert.equal(req.status, 'pending');
  // a normal user cannot approve
  const emp = client('10.9.0.2');
  await emp.req('POST', '/api/auth/login', { email: 'somchai@jjandm.com', password: 'password123' });
  await assert.rejects(emp.call('decideJoinRequest', { id: req.id, approve: true }), (e) => e.code === 'permission-denied');
  mails = [];
  await owner.call('decideJoinRequest', { id: req.id, approve: true });
  await flush();
  assert.equal((await ext.req('GET', '/api/auth/me')).body.member.role, 'user');
  assert.equal(mailsTo('nok@gmail.com').length, 1, 'approval email');
  assert.equal((await ext.call('myJoinRequest')).status, 'member');
});

test('reject, cancel, regenerate invalidates old link, disabled link', async () => {
  const a = client('10.9.0.5');
  await a.signup('a@yahoo.com', 'เอ');
  await a.call('requestJoin', { code, displayName: 'เอ เอ' });
  const id = (await owner.call('listJoinRequests')).find((x) => x.email === 'a@yahoo.com').id;
  await owner.call('decideJoinRequest', { id, approve: false });
  assert.equal((await a.call('myJoinRequest')).status, 'rejected');
  await assert.rejects(owner.call('decideJoinRequest', { id, approve: true }), (e) => e.code === 'failed-precondition');

  const b = client('10.9.0.6');
  await b.signup('b@yahoo.com', 'บี');
  await b.call('requestJoin', { code, displayName: 'บี บี' });
  await b.call('cancelJoinRequest');
  assert.equal((await b.call('myJoinRequest')).status, 'cancelled');

  const s = await owner.call('updateJoinSettings', { regenerate: true });
  assert.notEqual(s.code, code);
  await assert.rejects(b.call('requestJoin', { code, displayName: 'บี บี' }), (e) => e.code === 'not-found');
  assert.equal((await b.call('getJoinInfo', { code: s.code })).companyName, 'เจเจ แอนด์ เอ็ม'); // ปิดลิงก์ไม่ได้ ใช้การสร้างใหม่แทน
  const audit = JSON.stringify(await owner.call('listAudit', {}));
  assert.ok(audit.includes('company.joinLink') && audit.includes('join.request') && audit.includes('member.join'));
});

test('invites never expire; admin can delete them', async () => {
  const inv = await owner.call('createInvite', { email: 'new@jjandm.com' });
  const list = (await owner.call('listInvites')).invites;
  const row = list.find((i) => i.code === inv.code);
  assert.ok(row.expiresAt > Date.now() + 50 * 365 * 86_400_000, 'no practical expiry');
  const guest = client('10.9.0.7');
  assert.equal((await guest.call('getInviteInfo', { code: inv.code })).email, 'new@jjandm.com');
  await owner.call('revokeInvite', { code: inv.code });
  assert.ok(!(await owner.call('listInvites')).invites.some((i) => i.code === inv.code));
  await assert.rejects(guest.call('getInviteInfo', { code: inv.code }), (e) => e.code === 'not-found');
});

test('invite list keeps used invites with who joined; delete hides them', async () => {
  const inv = await owner.call('createInvite', { email: 'used@jjandm.com' });
  const u = client('10.9.0.8');
  await u.signup('used@jjandm.com', 'ใช้แล้ว');
  await u.call('acceptInvite', { code: inv.code, displayName: 'คนใช้ คำเชิญ' });
  let row = (await owner.call('listInvites')).invites.find((i) => i.code === inv.code);
  assert.equal(row.uses, 1);
  assert.equal(row.usedBy, 'คนใช้ คำเชิญ');
  assert.ok(row.usedAt);
  await owner.call('revokeInvite', { code: inv.code });
  row = (await owner.call('listInvites')).invites.find((i) => i.code === inv.code);
  assert.equal(row, undefined);
  assert.equal((await u.req('GET', '/api/auth/me')).body.member.role, 'user', 'member unaffected');
});
