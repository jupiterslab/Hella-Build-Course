// Run with: node tests/password-recovery.test.cjs
// Dependency-free regression checks for the GitHub Pages password recovery flow.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = new vm.Script(fs.readFileSync('app.js', 'utf8'), {filename: 'app.js'});
const base = 'https://jupiterslab.github.io/Hella-Build-Course/';

async function browserSession(url, {pending = false, loggedIn = true, fireRecoveryEvent = false} = {}) {
  const parsed = new URL(url);
  const store = new Map(pending ? [['hella-build:recovery-pending','1']] : []);
  const storage = {
    getItem: key => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  };
  let redirect = null;
  let authChange;
  const session = loggedIn ? {user: {id: 'test-user'}} : null;
  const sb = {
    auth: {
      onAuthStateChange: callback => {authChange = callback;},
      getSession: async () => ({data: {session}}),
      getUser: async () => ({data: {user: session?.user || null}}),
      signOut: async () => ({}),
    },
    from: () => ({select: () => ({eq: () => ({eq: async () => ({data:[{module_id:'module-00'},{module_id:'module-01'}],error:null})})})})
  };
  const context = vm.createContext({
    supabase: {createClient: () => sb},
    URL,
    URLSearchParams,
    sessionStorage: storage,
    localStorage: storage,
    alert: () => {},
    setTimeout,
    sb: undefined,
    window: {location: {
      href: url,
      pathname: parsed.pathname,
      search: parsed.search,
      hash: parsed.hash,
      replace: x => {redirect = x;},
    }},
  });
  script.runInContext(context);
  if (fireRecoveryEvent) authChange('PASSWORD_RECOVERY');
  const granted = await vm.runInContext('requireAuth()',context);
  return {redirect, granted: !!granted, pending: storage.getItem('hella-build:recovery-pending') === '1'};
}

(async () => {
  const legacy = await browserSession(base + 'module2.html#access_token=mock&type=recovery');
  assert.equal(legacy.granted, false);
  assert.match(legacy.redirect, /reset-password\.html\?recovery=1/);
  assert.match(legacy.redirect, /type=recovery/);

  const normal = await browserSession(base + 'module2.html');
  assert.equal(normal.granted, true);
  assert.equal(normal.redirect, null);

  const pending = await browserSession(base + 'orientation.html', {pending: true});
  assert.equal(pending.granted, false);
  assert.match(pending.redirect, /reset-password\.html/);

  const event = await browserSession(base + 'orientation.html', {fireRecoveryEvent: true});
  assert.equal(event.granted, false);
  assert.equal(event.pending, true);
  assert.match(event.redirect, /reset-password\.html/);

  const unauthed = await browserSession(base + 'module2.html', {loggedIn: false});
  assert.equal(unauthed.granted, false);

  const onReset = await browserSession(base + 'reset-password.html?recovery=1');
  assert.equal(onReset.redirect, null);

  const page = fs.readFileSync('reset-password.html','utf8');
  const login = fs.readFileSync('login.html','utf8');
  assert.match(page, /sb\.auth\.updateUser\(\{password\}\)/);
  assert.match(page, /PASSWORD_RECOVERY/);
  assert.match(page, /confirm-password/);
  assert.match(login, /sb\.auth\.resetPasswordForEmail\(email,\s*\{\s*redirectTo:/);

  console.log('PASS: password recovery routing and reset screen regression checks');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
