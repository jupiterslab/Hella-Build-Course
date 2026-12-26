async function openStackBuilder(userId) {
  const byId = id => document.getElementById(id);
  const status = byId('stack-status'), retry = byId('retry-stack');
  const draftKey = `hella-build:stack-draft:${userId}`;
  let pendingDraft = null;
  try { pendingDraft = JSON.parse(sessionStorage.getItem(draftKey)); } catch {}
  async function read(name) {
    const {data,error} = await sb.from('worksheets').select('data,updated_at').eq('user_id',userId).eq('worksheet_name',name).maybeSingle();
    if (error) throw error;
    return data || {data:{},updated_at:null};
  }
  let harvest, saved;
  retry.hidden = true;
  try {
    const [harvestRow, stackRow] = await Promise.all([read('harvest-matrix'),read('skill-stack-builder')]);
    harvest = harvestRow.data || {};
    saved = stackRow.data || {};
    const serverTime = Date.parse(stackRow.updated_at);
    if (pendingDraft && Number.isFinite(serverTime) &&
        (!Number.isFinite(pendingDraft.at) || pendingDraft.at < serverTime)) {
      pendingDraft = null;
      try { sessionStorage.removeItem(draftKey); } catch {}
      status.textContent = 'Newer saved work restored.';
    }
  } catch {
    status.textContent = 'Your work could not be loaded. Try again.';
    retry.hidden = false;
    retry.onclick = () => openStackBuilder(userId);
    return;
  }
  if (pendingDraft?.guidedStack) saved = { ...saved, ...pendingDraft };
  const lead = byId('lead'), support = byId('support'), audience = byId('audience'), result = byId('result');
  const confirm = byId('confirm-stack');
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const key = value => clean(value).toLowerCase();
  const rows = (Array.isArray(harvest.rows) ? harvest.rows : []).map(row => ({
    role:clean(row?.a), work:clean(row?.b), outcome:clean(row?.d),
    skills:clean(row?.c).split(/[,;+\n]/).map(clean).filter(Boolean)
  }));
  const skills = new Map();
  function add(value) { if (clean(value) && !skills.has(key(value))) skills.set(key(value),clean(value)); }
  const old = saved.guidedStack || {};
  const legacy = saved.previousStacks || (!saved.guidedStack && Object.keys(saved).length ? {...saved} : {});
  const previous = byId('previous-stacks');
  for (const [field,value] of Object.entries(legacy)) {
    if (!clean(value)) continue;
    const line = document.createElement('p');
    line.textContent = field.replace(/^s(\d)-/, 'Stack $1 · ').replace('primaryStack','Primary stack') + ' · ' + value;
    previous.lastElementChild.append(line);
    previous.hidden = false;
  }
  [old.lead,saved['s1-primary'],harvest.primary].forEach(add);
  rows.forEach(row => row.skills.forEach(add));
  [old.support,saved['s1-support']].forEach(add);
  function options(select, values, preferred) {
    select.replaceChildren(...values.map(value => new Option(value,value)));
    if (skills.has(key(preferred)) && values.includes(skills.get(key(preferred)))) select.value = skills.get(key(preferred));
  }
  options(lead,[...skills.values()],old.lead || saved['s1-primary'] || harvest.primary);
  function supports(preferred) {
    const sameRole = rows.filter(row => row.skills.some(s=>key(s)===key(lead.value))).flatMap(row=>row.skills);
    const choices = [...skills.values()].filter(s=>s!==lead.value);
    options(support,choices,preferred || sameRole.find(s=>key(s)!==key(lead.value)));
  }
  supports(old.support || saved['s1-support']);
  audience.value = clean(old.audience ?? saved['s1-context']);
  const initialEvidence = rows.find(row => row.outcome && row.skills.some(s => key(s) === key(lead.value)));
  result.value = clean(old.result ?? saved['s1-advantage'] ?? initialEvidence?.outcome);
  function sentence() {
    return lead.value + ' + ' + support.value + ' helps ' + (audience.value.trim() || '[who you help]') + ' ' + (result.value.trim() || '[what they can do]') + '.';
  }
  function render() {
    const evidence = byId('evidence');
    evidence.replaceChildren();
    const matches = rows.filter(row=>row.skills.some(s=>[key(lead.value),key(support.value)].includes(key(s))));
    for (const row of matches) {
      if (!(row.role || row.work)) continue;
      const item = document.createElement('p'), title = document.createElement('strong');
      title.textContent = row.role;
      item.append(title,document.createTextNode((row.role && row.work ? ' · ' : '')+row.work));
      if (row.outcome) item.append(document.createElement('br'),document.createTextNode('Result: '+row.outcome));
      evidence.append(item);
    }
    if (evidence.childElementCount) {
      const source = document.createElement('details'), summary = document.createElement('summary');
      summary.textContent = 'See the work behind these skills';
      source.append(summary,...Array.from(evidence.children));
      evidence.append(source);
    }
    const pair = Boolean(lead.value && support.value && key(lead.value) !== key(support.value));
    const shared = matches.find(row => row.role && [lead.value,support.value].every(skill => row.skills.some(s => key(s) === key(skill))));
    byId('pair-context').textContent = !pair ? '' : shared ? 'You identified both skills in this role: ' + shared.role + '.' : 'Try these together. Where could one skill make the other more useful?';
    byId('need-harvest').hidden = pair;
    byId('stack-details').hidden = !pair;
    byId('stack-preview').textContent = sentence();
  }
  byId('guided-work').hidden = false;
  status.textContent = skills.size < 2 ? 'Choose two skills in Harvest to build a pair here.' : old.lead ? 'Saved stack restored.' : 'Starting pair from your saved work';
  render();
  let queue = Promise.resolve(), revision = 0, timer;
  function snapshot() {
    const title = lead.value+' + '+support.value;
    return {...saved,previousStacks:legacy,guidedStack:{lead:lead.value,support:support.value,audience:audience.value.trim(),result:result.value.trim()},
      's1-primary':lead.value,'s1-support':support.value,'s1-name':title,'s1-context':audience.value.trim(),
      's1-advantage':result.value.trim(),'s1-sentence':sentence()};
  }
  function write(payload) {
    queue = queue.catch(()=>{}).then(async()=>{
      const {error} = await saveWorksheet('skill-stack-builder',payload);
      if (error) throw error;
    });
    return queue;
  }
  let unsaved = false;
  function cacheDraft(payload) {
    try { sessionStorage.setItem(draftKey, JSON.stringify({ guidedStack: payload.guidedStack, at: Date.now() })); } catch {}
  }
  function clearDraft(payload) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(draftKey));
      if (JSON.stringify(cached?.guidedStack) === JSON.stringify(payload.guidedStack)) sessionStorage.removeItem(draftKey);
    } catch {}
  }
  async function saveDraft(version) {
    const payload = snapshot();
    try {
      await write(payload);
      if (version === revision) {
        clearDraft(payload);
        unsaved = false;
        status.textContent = 'Draft saved.';
        retry.hidden = true;
      }
      return !unsaved;
    } catch {
      if (version === revision) {
        status.textContent = 'Your draft could not sync. Try again.';
        retry.hidden = false;
        retry.onclick = () => saveDraft(revision);
      }
      return false;
    }
  }
  hbSpecialDraft = {
    dirty: () => unsaved,
    flush: async () => {
      if (!unsaved) return true;
      clearTimeout(timer);
      return saveDraft(revision);
    }
  };
  window.addEventListener('pagehide', () => {
    if (unsaved && !hbRecoveryPending()) void hbSpecialDraft.flush();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && unsaved && !hbRecoveryPending()) void hbSpecialDraft.flush();
  });
  function edited() {
    render(); retry.hidden=true;
    const version=++revision;
    unsaved = true;
    cacheDraft(snapshot());
    clearTimeout(timer); status.textContent='Saving draft…';
    timer=setTimeout(()=>saveDraft(version),350);
  }
  lead.onchange=()=>{supports(support.value===lead.value ? '' : support.value);edited();};
  support.onchange=edited; audience.oninput=edited; result.oninput=edited;
  if (pendingDraft?.guidedStack) edited();
  document.addEventListener('click', async event => {
    const link = event.target.closest('a[href]');
    if (!unsaved || !link || link.origin !== location.origin || link.target || link.hasAttribute('download') ||
        event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    clearTimeout(timer);
    if (await saveDraft(revision)) location.href = link.href;
  });
  confirm.onclick=async()=>{
    if (!lead.value || !support.value || key(lead.value) === key(support.value)) {
      status.textContent='Choose two different skills before completing Module 2.';
      return;
    }
    for(const field of [audience,result]) {
      if(!field.value.trim()) { field.focus(); status.textContent=field===audience?'Add who you would help.':'Add what they could do with your help.';return; }
    }
    clearTimeout(timer); ++revision;
    byId('stack-details').disabled=true; lead.disabled=support.disabled=true; retry.hidden=true;
    try {
      const draft = snapshot();
      const payload = {...draft, primaryStack: draft['s1-sentence'], 'primary-stack': draft['s1-sentence']};
      await write(payload); saved=payload;
      clearDraft(draft);
      unsaved = false;
      const {error}=await markModuleComplete('module-02');
      if(error) throw error;
      renderModuleCompletion('module-02');
      status.textContent='Stack saved. Module 2 complete.';
      byId('next-btn').focus();
    } catch { status.textContent='Could not finish saving. Try again.'; }
    finally {byId('stack-details').disabled=false;lead.disabled=support.disabled=false;}
  };
}
