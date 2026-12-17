(() => {
  'use strict';
  const cfg = window.PITCHIN_CONFIG || {};
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const S = { items: [], pledges: [], sort: 'created_at', dir: -1, armed: null };
  const show = id => ['login', 'denied', 'dash'].forEach(x => { $('#' + x).hidden = x !== id; });
  const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600); };

  async function gate() {
    const { data } = await sb.auth.getSession();
    $('#signOut').hidden = !data.session;
    if (!data.session) return show('login');
    const { data: ok } = await sb.rpc('is_admin');
    if (!ok) return show('denied');
    show('dash'); await load();
  }

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('#loginForm .formmsg');
    const { error } = await sb.auth.signInWithPassword({ email: $('#l_email').value.trim(), password: $('#l_pass').value });
    if (error) { msg.textContent = 'Sign-in failed: ' + error.message; msg.className = 'formmsg err'; return; }
    gate();
  });
  $('#createBtn').addEventListener('click', async () => {
    const msg = $('#loginForm .formmsg');
    const email = $('#l_email').value.trim(), password = $('#l_pass').value;
    if (!email || password.length < 8) { msg.textContent = 'Enter your email and a password of at least 8 characters.'; msg.className = 'formmsg err'; return; }
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + '/admin' } });
    if (error) { msg.textContent = 'Could not create login: ' + error.message; msg.className = 'formmsg err'; return; }
    if (!data.session) { msg.textContent = 'Login created. Check your email to confirm, then sign in.'; msg.className = 'formmsg good'; return; }
    gate();
  });
  $('#signOut').addEventListener('click', async () => { await sb.auth.signOut(); gate(); });

  async function load() {
    const [it, pl] = await Promise.all([
      sb.from('items').select('*').order('sort_order'),
      sb.from('pledges').select('*').order('created_at', { ascending: false })
    ]);
    if (it.error || pl.error) { toast('Load failed: ' + (it.error || pl.error).message); return; }
    S.items = it.data; S.pledges = pl.data;
    renderAll();
  }
  const itemName = id => S.items.find(i => i.id === id)?.name;
  const est = p => p.est_value != null ? Number(p.est_value) : (p.item_id ? p.quantity * (S.items.find(i => i.id === p.item_id)?.unit_price || 0) : 0);
  const live = () => S.pledges.filter(p => p.status !== 'cancelled');

  function renderAll() { renderKpis(); renderFilters(); renderTable(); renderNeeds(); renderItems(); }

  function renderKpis() {
    const L = live();
    const total = L.reduce((s, p) => s + est(p), 0);
    const by = m => L.filter(p => p.method === m).reduce((s, p) => s + est(p), 0);
    const goal = S.items.filter(i => i.active).reduce((s, i) => s + i.qty_needed * i.unit_price, 0);
    const k = [['pledged value (est.)', money(total)], ['goal (est.)', money(goal)], ['pledges', L.length], ['to confirm', L.filter(p => p.status === 'pledged').length],
      ['cover the cost', money(by('pay'))], ['bring / ship', money(by('bring') + by('ship'))], ['donated / other', money(by('donate') + by('volunteer'))]];
    $('#kpis').innerHTML = k.map(([a, b]) => `<div class="kpi"><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  }
  function renderFilters() {
    const cur = $('#fItem').value;
    $('#fItem').innerHTML = `<option value="">All items</option><option value="other">Something else</option>` + S.items.map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
    $('#fItem').value = cur;
  }
  function filtered() {
    const fi = $('#fItem').value, fm = $('#fMethod').value, fs = $('#fStatus').value, q = $('#fSearch').value.trim().toLowerCase();
    let L = S.pledges.filter(p => (!fi || (fi === 'other' ? !p.item_id : String(p.item_id) === fi)) && (!fm || p.method === fm) && (!fs || p.status === fs)
      && (!q || [p.first_name, p.last_name, p.email, p.organization].join(' ').toLowerCase().includes(q)));
    const key = { created_at: p => p.created_at, item: p => itemName(p.item_id) || p.custom_item || '', method: p => p.method, quantity: p => p.quantity, est: p => est(p), name: p => p.last_name + p.first_name, status: p => p.status }[S.sort];
    return L.sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * S.dir);
  }
  function renderTable() {
    $('#pTable tbody').innerHTML = filtered().map(p => {
      const subj = encodeURIComponent('Spring 2027 AWS GameDay: thank you for your pledge');
      return `<tr data-id="${esc(p.id)}">
      <td class="mono">${new Date(p.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
      <td>${esc(itemName(p.item_id) || ('Other: ' + (p.custom_item || '')))}</td>
      <td>${esc(p.method)}</td><td class="mono">${p.quantity}</td><td class="mono">${money(est(p))}</td>
      <td>${esc(p.first_name)} ${esc(p.last_name)}${p.organization ? `<br><span class="small">${esc(p.organization)}</span>` : ''}${p.show_on_wall ? '' : '<br><span class="small">(anonymous on wall)</span>'}</td>
      <td><a href="mailto:${esc(p.email)}?subject=${subj}">${esc(p.email)}</a>${p.phone ? `<br>${esc(p.phone)}` : ''}</td>
      <td class="small">${esc(p.note || '')}</td>
      <td><select data-status aria-label="Status">${['pledged', 'confirmed', 'received', 'cancelled'].map(s => `<option ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      <td><button class="btn small" data-del>${S.armed === p.id ? 'Confirm delete' : 'Delete'}</button></td></tr>`;
    }).join('') || `<tr><td colspan="10" class="small">No pledges match.</td></tr>`;
  }
  function renderNeeds() {
    $('#needBody').innerHTML = S.items.filter(i => i.active).map(i => {
      const got = live().filter(p => p.item_id === i.id).reduce((s, p) => s + p.quantity, 0), left = Math.max(0, i.qty_needed - got);
      return `<tr><td>${esc(i.name)}</td><td class="mono">${i.qty_needed}</td><td class="mono">${got}</td><td class="mono"><b>${left}</b></td><td class="mono">${money(left * i.unit_price)}</td></tr>`;
    }).join('');
  }
  function renderItems() {
    $('#itemBody').innerHTML = S.items.map(i => `<tr data-item="${i.id}">
      <td><input data-f="sort_order" type="number" value="${i.sort_order}"></td>
      <td><input data-f="category" value="${esc(i.category)}"></td>
      <td><input data-f="name" value="${esc(i.name)}"></td>
      <td><input data-f="description" value="${esc(i.description || '')}"></td>
      <td><input data-f="qty_needed" type="number" min="0" value="${i.qty_needed}"></td>
      <td><input data-f="unit_price" type="number" min="0" step="0.01" value="${i.unit_price}"></td>
      <td><input data-f="allowed_methods" value="${esc((i.allowed_methods || []).join(', '))}"></td>
      <td><input data-f="example_url" value="${esc(i.example_url || '')}"></td>
      <td><input data-f="active" type="checkbox" ${i.active ? 'checked' : ''} style="width:20px;height:20px"></td>
      <td><button class="btn small primary" data-save>Save</button></td></tr>`).join('');
  }

  document.addEventListener('click', async e => {
    const t = e.target.closest('button,th'); if (!t) return;
    if (t.dataset.tab) { $$('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b === t)); $$('[data-panel]').forEach(p => p.hidden = p.dataset.panel !== t.dataset.tab); }
    if (t.dataset.sort) { S.dir = S.sort === t.dataset.sort ? -S.dir : 1; S.sort = t.dataset.sort; renderTable(); }
    if ('del' in t.dataset) {
      const id = t.closest('tr').dataset.id;
      if (S.armed !== id) { S.armed = id; renderTable(); setTimeout(() => { if (S.armed === id) { S.armed = null; renderTable(); } }, 4000); return; }
      const { error } = await sb.from('pledges').delete().eq('id', id);
      S.armed = null; if (error) return toast(error.message); toast('Pledge deleted'); load();
    }
    if ('save' in t.dataset) {
      const tr = t.closest('tr'), row = {};
      $$('[data-f]', tr).forEach(el => {
        const f = el.dataset.f;
        row[f] = el.type === 'checkbox' ? el.checked : el.value.trim();
      });
      row.sort_order = Number(row.sort_order) || 0; row.qty_needed = Number(row.qty_needed) || 0; row.unit_price = Number(row.unit_price) || 0;
      row.allowed_methods = row.allowed_methods.split(',').map(s => s.trim()).filter(s => ['pay', 'bring', 'ship'].includes(s));
      if (!row.allowed_methods.length) row.allowed_methods = ['pay'];
      row.example_url = /^https:\/\//.test(row.example_url) ? row.example_url : null;
      row.description = row.description || null;
      const id = tr.dataset.item;
      const r = id === 'new' ? await sb.from('items').insert(row) : await sb.from('items').update(row).eq('id', id);
      if (r.error) return toast(r.error.message); toast('Saved'); load();
    }
  });
  $('#addItem').addEventListener('click', () => {
    const tb = $('#itemBody');
    tb.insertAdjacentHTML('beforeend', `<tr data-item="new"><td><input data-f="sort_order" type="number" value="${(S.items.at(-1)?.sort_order || 0) + 10}"></td><td><input data-f="category" value="Prizes and giveaways"></td><td><input data-f="name" placeholder="Item name"></td><td><input data-f="description"></td><td><input data-f="qty_needed" type="number" value="1"></td><td><input data-f="unit_price" type="number" step="0.01" value="0"></td><td><input data-f="allowed_methods" value="pay"></td><td><input data-f="example_url"></td><td><input data-f="active" type="checkbox" checked style="width:20px;height:20px"></td><td><button class="btn small primary" data-save>Save</button></td></tr>`);
  });
  document.addEventListener('change', async e => {
    if (e.target.matches('[data-status]')) {
      const id = e.target.closest('tr').dataset.id;
      const { error } = await sb.from('pledges').update({ status: e.target.value }).eq('id', id);
      if (error) return toast(error.message);
      const p = S.pledges.find(x => x.id === id); if (p) p.status = e.target.value;
      toast('Status updated'); renderKpis(); renderNeeds();
    }
    if (e.target.matches('#fItem,#fMethod,#fStatus')) renderTable();
  });
  $('#fSearch').addEventListener('input', renderTable);

  $('#csvBtn').addEventListener('click', () => {
    const cols = ['created_at', 'status', 'item', 'custom_item', 'method', 'quantity', 'unit_price', 'est_value', 'first_name', 'last_name', 'email', 'phone', 'organization', 'show_on_wall', 'note'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered().map(p => {
      const it = S.items.find(i => i.id === p.item_id);
      const r = { ...p, item: it?.name || '', unit_price: it?.unit_price ?? '', est_value: est(p).toFixed(2) };
      return cols.map(c => q(r[c])).join(',');
    });
    const blob = new Blob([cols.join(',') + '\n' + rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `aws-gameday-pledges-${new Date().toLocaleDateString('en-CA')}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  sb.auth.onAuthStateChange(() => {});
  gate();
})();
