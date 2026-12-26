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
  return i < 2 || completed.includes('module-' + HB_COURSE_MODULES[i]) ||
    completed.includes('module-' + HB_COURSE_MODULES[i-1]);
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
    return true;
  } catch (_) {
    alert('Could not check your course progress. Check your connection and reload this page.');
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
    const unlocked = index < 2 || finished || done.has(`module-${HB_COURSE_MODULES[index - 1]}`);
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
function hbReadDraft(user,name) {
  try { return JSON.parse(sessionStorage.getItem(hbDraftKey(user,name))) || null; } catch (_) { return null; }
}
function hbCacheCurrentDraft() {
  const name = HB_DRAFT_WORKSHEETS[hbPage()];
  if (!hbActiveUser || !name || typeof collect !== 'function') return;
  const draft = {data:collect(), at:Date.now(), revision:++hbDraftRevision};
  hbDraftMemory = draft;
  hbDraftDirty = true;
  try { sessionStorage.setItem(hbDraftKey(hbActiveUser,name),JSON.stringify(draft)); } catch (_) {}
}
function hbAcknowledgeDraft(user,name,data) {
  if (HB_DRAFT_WORKSHEETS[hbPage()] !== name) return;
  const cached = hbDraftMemory || hbReadDraft(user,name);
  if (cached && JSON.stringify(cached.data) === JSON.stringify(data)) {
    try { sessionStorage.removeItem(hbDraftKey(user,name)); } catch (_) {}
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
    if (!user || hbRecoveryPending() || (expectedUser && user.id !== expectedUser)) return { error: 'Sign in again before saving' };
    const result = await sb.from('worksheets').upsert({
      user_id: user.id,
      worksheet_name: worksheetName,
      data,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id,worksheet_name' });
    if (!result.error) hbAcknowledgeDraft(user.id,worksheetName,data);
    return result;
  }).catch(error => ({ error }));
  hbWorksheetWrites.set(worksheetName, next);
  return next;
}

// Load worksheet data
async function loadWorksheet(worksheetName) {
  const user = await getUser();
  if (!user) return null;
  const { data, error } = await sb
    .from('worksheets')
    .select('data,updated_at')
    .eq('user_id', user.id)
    .eq('worksheet_name', worksheetName)
    .maybeSingle();
  const draft = HB_DRAFT_WORKSHEETS[hbPage()] === worksheetName ? hbReadDraft(user.id,worksheetName) : null;
  if (draft && (error || !data || draft.at >= Date.parse(data.updated_at))) {
    hbDraftDirty = true;
    hbDraftMemory = draft;
    setTimeout(() => { if (hbDraftDirty && !hbRecoveryPending()) { hbCacheCurrentDraft(); void doSave(); } }, 500);
    return draft.data;
  }
  if (error) { alert('Could not load your saved work. Reload before editing.'); throw error; }
  if (draft) { try { sessionStorage.removeItem(hbDraftKey(user.id,worksheetName)); } catch (_) {} }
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
