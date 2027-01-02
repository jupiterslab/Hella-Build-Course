// ═══════════════════════════════════════════
// HELLA BUILD — SUPABASE CONFIG + AUTH
// Replace SUPABASE_URL and SUPABASE_KEY with
// your real Hella Build project credentials
// ═══════════════════════════════════════════

const SUPABASE_URL = 'https://hiixqrgrkdxnfzltfxbi.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhpaXhxcmdya2R4bmZ6bHRmeGJpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg3NjQ4ODgsImV4cCI6MjA5NDM0MDg4OH0.we8PyEFwlIuxrvBItRD2BwWOWF6eCO2IeteabSy5QaI';

// Initialize Supabase client
const { createClient } = supabase;
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── PASSWORD RECOVERY ROUTING ───────────────
// Supabase creates a session for recovery links; don't show the course first.
const HB_RECOVERY_PENDING = 'hella-build:recovery-pending';
function hbRecoveryPending() {
  try { if (localStorage.getItem(HB_RECOVERY_PENDING) === '1') return true; } catch (_) {}
  try { return sessionStorage.getItem(HB_RECOVERY_PENDING) === '1'; } catch (_) { return false; }
}
function hbSetRecoveryPending() {
  try { localStorage.setItem(HB_RECOVERY_PENDING, '1'); } catch (_) {}
  try { sessionStorage.setItem(HB_RECOVERY_PENDING, '1'); } catch (_) {}
}
function hbClearRecoveryPending() {
  try { localStorage.removeItem(HB_RECOVERY_PENDING); } catch (_) {}
  try { sessionStorage.removeItem(HB_RECOVERY_PENDING); } catch (_) {}
}
if (typeof window.addEventListener === 'function') {
  window.addEventListener('storage', event => {
    if (event.key !== HB_RECOVERY_PENDING) return;
    if (event.newValue === '1') {
      if (!hbOnResetPage()) hbRouteToReset();
    } else {
      try { sessionStorage.removeItem(HB_RECOVERY_PENDING); } catch (_) {}
    }
  });
  window.addEventListener('pageshow', () => {
    if (hbRecoveryPending() && !hbOnResetPage()) hbRouteToReset();
  });
}
function hbIsRecoveryLink() {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  return query.get('type') === 'recovery' ||
         hash.get('type') === 'recovery' ||
         query.get('recovery') === '1';
}
function hbOnResetPage() {
  return /(?:^|\/)reset-password\.html$/i.test(window.location.pathname);
}
function hbRouteToReset() {
  if (hbOnResetPage()) return;
  const target = new URL('reset-password.html', window.location.href);
  const source = new URLSearchParams(window.location.search);
  for (const key of ['code', 'token_hash', 'type']) {
    if (source.has(key)) target.searchParams.set(key, source.get(key));
  }
  target.searchParams.set('recovery', '1');
  target.hash = window.location.hash;
  window.location.replace(target.href);
}
// Catch older email links that were issued with a course page as the redirect.
if (hbIsRecoveryLink() && !hbOnResetPage()) hbRouteToReset();
sb.auth.onAuthStateChange((event) => {
  if (event !== 'PASSWORD_RECOVERY') return;
  hbSetRecoveryPending();
  if (!hbOnResetPage()) hbRouteToReset();
});

// ── AUTH UTILITIES ──────────────────────────

// Get current session
async function getSession() {
  const { data } = await sb.auth.getSession();
  return data.session;
}

// Get current user
async function getUser() {
  const { data } = await sb.auth.getUser();
  return data.user;
}

// Redirect to login if not authenticated
// Call this at the top of any protected page
async function requireAuth() {
  if (hbIsRecoveryLink() || hbRecoveryPending()) {
    hbRouteToReset();
    return null;
  }
  const session = await getSession();
  if (!session) {
    window.location.href = 'login.html';
    return null;
  }
  if (hbRecoveryPending() || hbIsRecoveryLink()) {
    hbRouteToReset();
    return null;
  }
  if (!await hbEnterCoursePage(session)) return null;
  return session;
}

// Redirect to dashboard if already logged in
// Call this on login/signup pages
async function redirectIfLoggedIn(destination = 'orientation.html') {
  if (hbIsRecoveryLink() || hbRecoveryPending()) {
    hbRouteToReset();
    return;
  }
  const session = await getSession();
  if (session) {
    if (hbRecoveryPending() || hbIsRecoveryLink()) return hbRouteToReset();
    window.location.href = await hbResumeDestination(session.user.id, destination);
  }
}

// Sign out
async function signOut() {
  if (!await hbFlushCurrentDraft()) return;
  const {error} = await sb.auth.signOut();
  if (error) { alert('Could not sign out. Please try again.'); return; }
  hbClearRecoveryPending();
  window.location.href = 'login.html';
}

// ── PROGRESS UTILITIES ──────────────────────

// Mark a module as complete
async function markModuleComplete(moduleId) {
  const user = await getUser();
  if (!user || hbRecoveryPending()) return { error: 'Sign in again before continuing' };
  try {
    const completed = await hbReadProgress(user.id);
    const index = HB_COURSE_MODULES.indexOf(moduleId.replace(/^module-/, ''));
    if (index < 0 || !hbCanEnter(HB_COURSE_PAGES[index],completed)) return {error:'Complete the previous module first'};
  } catch (error) { return {error}; }
  return sb.from('progress').upsert({
    user_id: user.id,
    module_id: moduleId,
    completed: true,
    completed_at: new Date().toISOString()
  }, { onConflict: 'user_id,module_id' });
}

const HB_COURSE_MODULES = ['00', '01', '02', '03', '04', '05', '06', 'bonus'];
const HB_COURSE_PAGES = ['orientation.html','module1.html','module2.html','module3.html','module4.html','module5.html','module6.html','bonus.html'];
let hbCompletedModules = [];
let hbActiveUser = null;
const hbPage = () => window.location.pathname.split('/').pop();
function hbCanEnter(page, completed) {
  const i = HB_COURSE_PAGES.indexOf(page);
  if (i < 0) return true;
  if (i === 0) return true;
  if (completed.includes('module-' + HB_COURSE_MODULES[i])) return true;
  return HB_COURSE_MODULES.slice(0,i).every(id => completed.includes('module-' + id));
}
function hbFirstAvailable(completed) {
  return HB_COURSE_PAGES.find((page,i) => hbCanEnter(page,completed) && !completed.includes('module-'+HB_COURSE_MODULES[i])) || 'bonus.html';
}
async function hbReadProgress(userId) {
  const {data,error} = await sb.from('progress').select('module_id, completed').eq('user_id',userId).eq('completed',true);
  if (error) throw error;
  return (data || []).map(row=>row.module_id);
}
async function hbEnterCoursePage(session) {
  hbActiveUser = session.user.id;
  const page = hbPage();
  if (!HB_COURSE_PAGES.includes(page)) return true;
  try {
    const completed = await hbReadProgress(hbActiveUser);
    if (hbRecoveryPending()) { hbRouteToReset(); return false; }
    if (!hbCanEnter(page,completed)) {
      window.location.replace(new URL(hbFirstAvailable(completed),window.location.href).href);
      return false;
    }
    try { localStorage.setItem('hella-build:last-module:'+hbActiveUser,page); } catch (_) {}
    hbDraftPreferenceControl(hbActiveUser,page);
    return true;
  } catch (_) {
    alert('The course could not verify your progress because its service is unavailable. Your saved work has not been changed. Keep this page open and try again when the connection returns.');
    return false;
  }
}
async function hbResumeDestination(userId, fallback='orientation.html') {
  try {
    const completed = await hbReadProgress(userId);
    let page;
    try { page = localStorage.getItem('hella-build:last-module:'+userId); } catch (_) {}
    return HB_COURSE_PAGES.includes(page) && hbCanEnter(page,completed) ? page : hbFirstAvailable(completed);
  } catch (_) { return fallback; }
}
function hbSetNext(enabled) {
  const link = document.getElementById('next-btn');
  if (!link) return;
  link.classList.toggle('unlocked',enabled);
  link.setAttribute('aria-disabled',String(!enabled));
  if (enabled) { if (link.dataset.nextHref) link.setAttribute('href',link.dataset.nextHref); link.removeAttribute('tabindex'); }
  else { if (link.hasAttribute('href')) link.dataset.nextHref=link.getAttribute('href'); link.removeAttribute('href'); link.setAttribute('tabindex','-1'); }
}

function renderCourseProgress(completed) {
  hbCompletedModules = completed;
  const done = new Set(completed);
  const current = HB_COURSE_PAGES.indexOf(hbPage());
  if (current >= 0) hbSetNext(done.has('module-'+HB_COURSE_MODULES[current]));
  const count = HB_COURSE_MODULES.filter(id => done.has(`module-${id}`)).length;
  const percent = Math.round(count / HB_COURSE_MODULES.length * 100) + '%';
  document.getElementById('prog-fill').style.width = percent;
  document.getElementById('prog-pct').textContent = percent;

  const items = document.querySelectorAll('.sidebar .sb-item');
  HB_COURSE_MODULES.forEach((id, index) => {
    let item = items[index];
    if (!item) return;
    const finished = done.has(`module-${id}`);
    const unlocked = index === 0 || finished || HB_COURSE_MODULES.slice(0,index).every(id => done.has('module-' + id));
    if (unlocked && item.tagName !== 'A') {
      const link = document.createElement('a');
      link.className = item.className;
      link.href = HB_COURSE_PAGES[index];
      link.append(...item.childNodes);
      item.replaceWith(link);
      item = link;
    }
    if (!unlocked && item.tagName === 'A') {
      const locked = document.createElement('div');
      locked.className = item.className;
      locked.append(...item.childNodes);
      item.replaceWith(locked);
      item = locked;
    }
    const badge = item.querySelector('.sb-check');
    badge.textContent = finished ? '✓' : unlocked ? '' : '🔒';
    badge.classList.toggle('done', finished);
    badge.classList.toggle('locked', !unlocked);
  });
}

function renderModuleCompletion(moduleId) {
  renderCourseProgress([...hbCompletedModules, moduleId]);
  hbSetNext(true);
}

async function saveModuleCompletion(save, moduleId, button, retryLabel) {
  try {
    const saved = await save();
    if (saved.error) throw saved.error;
    if (!hbCompletedModules.includes(moduleId)) {
      const completion = await markModuleComplete(moduleId);
      if (completion.error) throw completion.error;
    }
  } catch {
    const alert = document.getElementById('alert-complete');
    alert.textContent = 'Could not finish saving. Check your connection and try again.';
    alert.className = 'alert-msg alert-err show';
    button.disabled = false;
    button.textContent = retryLabel;
    return false;
  }
  return true;
}

function fieldText(id) {
  return document.getElementById(id)?.value.trim() || '';
}

// Keep an editable review in sync until the learner writes their own version.
function refreshWorksheetSummary(id, build, saved) {
  const field = document.getElementById(id);
  const generated = build();
  if (saved !== undefined) {
    field.dataset.generated = saved ?? generated;
  }
  if (!field.value || field.value === field.dataset.generated) {
    field.value = generated;
    field.dataset.generated = generated;
  }
  return field.dataset.generated || '';
}

// Get all completed modules for current user
async function getProgress() {
  const user = await getUser();
  if (!user) return [];
  const { data } = await sb
    .from('progress')
    .select('module_id, completed')
    .eq('user_id', user.id)
    .eq('completed', true);
  return data ? data.map(d => d.module_id) : [];
}

// ── WORKSHEET UTILITIES ─────────────────────

// Save worksheet data (any module)
const hbWorksheetWrites = new Map();
const HB_DRAFT_WORKSHEETS = {'module1.html':'harvest-matrix','module3.html':'direction-compass','module4.html':'offer-blueprint','module5.html':'delivery-system-map','module6.html':'scope-protection-toolkit','bonus.html':'revenue-roadmap'};
let hbDraftDirty = false;
let hbSpecialDraft = null;
let hbDraftRevision = 0;
let hbDraftMemory = null;
const hbDraftKey = (user,name) => 'hella-build:draft:v1:'+user+':'+name;
// Durable answer storage is off by default. A learner must opt in on a private device.
// Only unsynced worksheet text is cached; never store the source resume file or credentials.
const HB_DRAFT_MAX_AGE = 24*60*60*1000;
const hbDraftPreferenceKey = user => 'hella-build:private-device-drafts:'+user;
const hbPersistentKey = key => 'hella-build:durable:'+key;
function hbDurableEnabled(user) {
  try { return localStorage.getItem(hbDraftPreferenceKey(user)) === '1'; } catch (_) { return false; }
}
function hbReadStoredDraft(user,key) {
  let sameTab = null, durable = null;
  try { sameTab = JSON.parse(sessionStorage.getItem(key)); } catch (_) {}
  try {
    durable = JSON.parse(localStorage.getItem(hbPersistentKey(key)));
    if (!hbDurableEnabled(user) || !Number.isFinite(durable?.at) || Date.now()-durable.at > HB_DRAFT_MAX_AGE) {
      localStorage.removeItem(hbPersistentKey(key));
      durable = null;
    }
  } catch (_) {}
  return durable && (!sameTab || durable.at > (sameTab.at || 0)) ? durable : sameTab;
}
function hbWriteStoredDraft(user,key,draft) {
  try { sessionStorage.setItem(key,JSON.stringify(draft)); } catch (_) {}
  if (!hbDurableEnabled(user)) return false;
  try {
    localStorage.setItem(hbPersistentKey(key),JSON.stringify(draft));
    return true;
  } catch (_) {
    const status = typeof document !== 'undefined' && document.getElementById('hb-draft-preference-status');
    if (status) status.textContent='Device storage is unavailable. Keep this tab open until your work syncs.';
    return false;
  }
}
function hbClearStoredDraft(key, matches=()=>true) {
  for (const [store,storageKey] of [[sessionStorage,key],[localStorage,hbPersistentKey(key)]]) {
    try {
      const cached=JSON.parse(store.getItem(storageKey));
      if (cached && matches(cached)) store.removeItem(storageKey);
    } catch (_) {}
  }
}
function hbDraftPreferenceControl(user,page) {
  if (typeof document === 'undefined' || (!HB_DRAFT_WORKSHEETS[page] && page !== 'module2.html')) return;
  const main=document.querySelector('main.main');
  if (!main || document.getElementById('hb-draft-preference')) return;
  const panel=document.createElement('section');
  panel.id='hb-draft-preference';
  panel.style.cssText='font-size:13px;line-height:1.5;margin:12px 0;padding:12px 16px;border:1px solid var(--border,#c8c8c8);border-radius:8px;';
  const label=document.createElement('label'), check=document.createElement('input');
  check.type='checkbox';check.id='hb-durable-draft-optin';check.checked=hbDurableEnabled(user);
  label.append(check,document.createTextNode(' Remember unsynced drafts on this private device'));
  const status=document.createElement('p');
  status.id='hb-draft-preference-status';
  status.textContent='Optional: saves a temporary copy on this browser until synced. Anyone with access to this browser profile may be able to read it. Do not enable on shared devices. Copies older than 24 hours are discarded when accessed.';
  panel.append(label,status);main.prepend(panel);
  check.addEventListener('change',()=>{
    try {
      if (check.checked) {
        localStorage.setItem(hbDraftPreferenceKey(user),'1');
        const name=HB_DRAFT_WORKSHEETS[page];
        const key=name?hbDraftKey(user,name):'hella-build:stack-draft:'+user;
        const cached=hbReadStoredDraft(user,key);
        if(cached) hbWriteStoredDraft(user,key,{...cached,at:cached.at||Date.now()});
        status.textContent='Private-device recovery enabled. Unsynced copies are temporary and remain on this browser until synced, disabled, or discarded when accessed after 24 hours.';
      } else {
        localStorage.removeItem(hbDraftPreferenceKey(user));
        for(const name of Object.values(HB_DRAFT_WORKSHEETS)) localStorage.removeItem(hbPersistentKey(hbDraftKey(user,name)));
        localStorage.removeItem(hbPersistentKey('hella-build:stack-draft:'+user));
        status.textContent='Private-device recovery disabled; device copies cleared. Keep this tab open until work syncs.';
      }
    } catch (_) {
      check.checked=hbDurableEnabled(user);
      status.textContent='Could not update device storage. Keep this tab open until work syncs.';
    }
  });
}
function hbReadDraft(user,name) {
  return hbReadStoredDraft(user,hbDraftKey(user,name));
}
function hbCacheCurrentDraft() {
  const name = HB_DRAFT_WORKSHEETS[hbPage()];
  if (!hbActiveUser || !name || typeof collect !== 'function') return;
  const draft = {data:collect(), at:Date.now(), revision:++hbDraftRevision};
  hbDraftMemory = draft;
  hbDraftDirty = true;
  hbWriteStoredDraft(hbActiveUser,hbDraftKey(hbActiveUser,name),draft);
}
function hbAcknowledgeDraft(user,name,data) {
  if (HB_DRAFT_WORKSHEETS[hbPage()] !== name) return;
  const cached = hbDraftMemory || hbReadDraft(user,name);
  if (cached && JSON.stringify(cached.data) === JSON.stringify(data)) {
    hbClearStoredDraft(hbDraftKey(user,name),item=>JSON.stringify(item.data)===JSON.stringify(data));
    hbDraftMemory = null;
    hbDraftDirty = false;
  }
}
async function hbFlushCurrentDraft() {
  if (hbSpecialDraft?.dirty()) {
    try {
      if (await hbSpecialDraft.flush()) return true;
    } catch (_) {}
    alert('Your latest changes have not synced. Stay here and try saving again.');
    return false;
  }
  if (!hbDraftDirty || typeof doSave !== 'function') return true;
  try {
    if (typeof saveTimer !== 'undefined') clearTimeout(saveTimer);
    hbCacheCurrentDraft();
    const result = await doSave();
    if (result?.error || hbDraftDirty) throw Error('Draft not synced');
    return true;
  } catch (_) {
    alert('Your latest changes have not synced. Stay here and try saving again.');
    return false;
  }
}
if (typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', event => {
    if (!hbDraftDirty && !hbSpecialDraft?.dirty()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  window.addEventListener('pagehide', () => {
    if (hbDraftDirty && !hbRecoveryPending()) { hbCacheCurrentDraft(); void doSave(); }
  });
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && hbDraftDirty && !hbRecoveryPending()) { hbCacheCurrentDraft(); void doSave(); }
  });
  document.addEventListener('click', async event => {
    if (!hbDraftDirty || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link=event.target.closest?.('a[href]');
    if (!link || link.origin!==location.origin || link.target || link.hasAttribute('download') || link.pathname===location.pathname) return;
    event.preventDefault();
    if (await hbFlushCurrentDraft()) location.href=link.href;
  });
}
function saveWorksheet(worksheetName, data) {
  const expectedUser = hbActiveUser;
  const previous = hbWorksheetWrites.get(worksheetName) || Promise.resolve();
  const next = previous.then(async () => {
    const user = await getUser();
    if (!user || hbRecoveryPending() || (expectedUser && user.id !== expectedUser)) {
      if (expectedUser && !hbRecoveryPending() && HB_DRAFT_WORKSHEETS[hbPage()] === worksheetName) hbCacheCurrentDraft();
      return { error: 'Sign in again before saving' };
    }
    const result = await sb.from('worksheets').upsert({
      user_id: user.id,
      worksheet_name: worksheetName,
      data,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id,worksheet_name' });
    if (!result.error) hbAcknowledgeDraft(user.id,worksheetName,data);
    else if (HB_DRAFT_WORKSHEETS[hbPage()] === worksheetName) hbCacheCurrentDraft();
    return result;
  }).catch(error => {
    if (expectedUser && !hbRecoveryPending() && HB_DRAFT_WORKSHEETS[hbPage()] === worksheetName) hbCacheCurrentDraft();
    return { error };
  });
  hbWorksheetWrites.set(worksheetName, next);
  return next;
}

// Load worksheet data
async function loadWorksheet(worksheetName) {
  // requireAuth already established this user for the page. Reuse that identity
  // so a temporary Auth API outage does not hide an available local draft.
  const userId = hbActiveUser || (await getUser())?.id;
  if (!userId) return null;
  const { data, error } = await sb
    .from('worksheets')
    .select('data,updated_at')
    .eq('user_id', userId)
    .eq('worksheet_name', worksheetName)
    .maybeSingle();
  const draft = HB_DRAFT_WORKSHEETS[hbPage()] === worksheetName ? hbReadDraft(userId,worksheetName) : null;
  if (draft && (error || !data || draft.at >= Date.parse(data.updated_at))) {
    hbDraftDirty = true;
    hbDraftMemory = draft;
    setTimeout(() => { if (hbDraftDirty && !hbRecoveryPending()) { hbCacheCurrentDraft(); void doSave(); } }, 500);
    return draft.data;
  }
  if (error) { alert('Could not load your saved work. Reload before editing.'); throw error; }
  if (draft) hbClearStoredDraft(hbDraftKey(userId,worksheetName),item=>(item.at||0)<=draft.at);
  return data ? data.data : null;
}

// ── UI UTILITIES ────────────────────────────

// Show alert message
function showAlert(elementId, message, type = 'error') {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = message;
  el.className = `alert alert-${type} show`;
  setTimeout(() => el.classList.remove('show'), 5000);
}

// Set loading state on button
function setLoading(btn, loading) {
  if (loading) {
    btn.dataset.original = btn.innerHTML;
    btn.innerHTML = '<span class="spinner"></span> Processing...';
    btn.disabled = true;
  } else {
    btn.innerHTML = btn.dataset.original || btn.innerHTML;
    btn.disabled = false;
  }
}

// Format user display name from email
function displayName(email) {
  if (!email) return 'Builder';
  return email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
