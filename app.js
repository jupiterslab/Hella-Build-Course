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
  try { return sessionStorage.getItem(HB_RECOVERY_PENDING) === '1'; }
  catch (_) { return false; }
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
  try { sessionStorage.setItem(HB_RECOVERY_PENDING, '1'); } catch (_) {}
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
    window.location.href = destination;
  }
}

// Sign out
async function signOut() {
  try { sessionStorage.removeItem(HB_RECOVERY_PENDING); } catch (_) {}
  await sb.auth.signOut();
  window.location.href = 'login.html';
}

// ── PROGRESS UTILITIES ──────────────────────

// Mark a module as complete
async function markModuleComplete(moduleId) {
  const user = await getUser();
  if (!user) return { error: 'Not logged in' };
  return sb.from('progress').upsert({
    user_id: user.id,
    module_id: moduleId,
    completed: true,
    completed_at: new Date().toISOString()
  }, { onConflict: 'user_id,module_id' });
}

const HB_COURSE_MODULES = ['00', '01', '02', '03', '04', '05', '06', 'bonus'];
let hbCompletedModules = [];

function renderCourseProgress(completed) {
  hbCompletedModules = completed;
  const done = new Set(completed);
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
      link.href = id === 'bonus' ? 'bonus.html' : `module${Number(id)}.html`;
      link.append(...item.childNodes);
      item.replaceWith(link);
      item = link;
    }
    const badge = item.querySelector('.sb-check');
    badge.textContent = finished ? '✓' : unlocked ? '' : '🔒';
    badge.classList.toggle('done', finished);
    badge.classList.toggle('locked', !unlocked);
  });
}

function renderModuleCompletion(moduleId) {
  renderCourseProgress([...hbCompletedModules, moduleId]);
  document.getElementById('next-btn')?.classList.add('unlocked');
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
function saveWorksheet(worksheetName, data) {
  const previous = hbWorksheetWrites.get(worksheetName) || Promise.resolve();
  const next = previous.then(async () => {
    const user = await getUser();
    if (!user) return { error: 'Not logged in' };
    return sb.from('worksheets').upsert({
      user_id: user.id,
      worksheet_name: worksheetName,
      data,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id,worksheet_name' });
  }).catch(error => ({ error }));
  hbWorksheetWrites.set(worksheetName, next);
  return next;
}

// Load worksheet data
async function loadWorksheet(worksheetName) {
  const user = await getUser();
  if (!user) return null;
  const { data } = await sb
    .from('worksheets')
    .select('data')
    .eq('user_id', user.id)
    .eq('worksheet_name', worksheetName)
    .single();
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
