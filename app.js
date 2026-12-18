(() => {
  'use strict';
  const cfg = window.PITCHIN_CONFIG || {};
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: false } });

  const METHODS = {
    pay:       { label: 'Cover the cost', verb: 'covering', help: "We'll email you the purchase link or how to pay." },
    bring:     { label: 'Bring it',       verb: 'bringing', help: 'Drop it off at Hermann Hall on event day.' },
    ship:      { label: 'Ship it',        verb: 'shipping', help: 'Ship it to Career Services by March 5, 2027.' },
    donate:    { label: 'Donate it',      verb: 'donating', help: 'Bring it or ship it to us.' },
    volunteer: { label: 'Volunteer',      verb: 'volunteering', help: "We'll reach out to plan your role." }
  };
  const ADDRESS = 'Illinois Tech Career Services\nAttn: Fred Logan / Spring 2027 AWS GameDay\nMcCormick Tribune Campus Center, Suite 106\n3201 S State St\nChicago, IL 60616';
  const ADDRESS_HTML = 'Illinois Tech Career Services<br>Attn: Fred Logan / Spring 2027 AWS GameDay<br>McCormick Tribune Campus Center, Suite 106<br>3201 S State St<br>Chicago, IL 60616';
  const NEXT = {
    pay: `<p><b>Thank you!</b> Fred Logan will email you within two business days with the purchase link or how to pay. Please don't send money before you hear from us.</p>`,
    bring: `<p>Please drop it off at <b>Hermann Hall Ballroom</b>, 3241 S Federal St, Chicago, by <b>11:30 a.m. on Friday, March 12, 2027</b> (pizza deliveries by 11:45 a.m.). We'll confirm by email.</p>`,
    ship: `<p>Please ship by <b>Friday, March 5, 2027</b> to:</p><address>${ADDRESS_HTML}</address><button type="button" class="btn small" data-qa="copy">Copy address</button>`,
    volunteer: `<p>Thank you! We'll email you within two business days to plan your role for the day.</p>`
  };
  NEXT.donate = `<p>You can bring it or ship it, whichever is easier.</p>${NEXT.bring}<p>Or ship by <b>Friday, March 5, 2027</b> to:</p><address>${ADDRESS_HTML}</address><button type="button" class="btn small" data-qa="copy">Copy address</button>`;

  const FULL_EVENT = 'the entire event';
  const CAT_SUFFIX = ' (whole category)';
  const isSponsor = p => !p.item_id && (p.custom_item === FULL_EVENT || String(p.custom_item || '').endsWith(CAT_SUFFIX));

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  // Totals are kept in whole cents so every line, category and grand total agrees to the cent.
  const toCents = (qty, price) => Math.round(Number(qty || 0) * Math.round(Number(price || 0) * 100));
  const moneyC = c => { c = Math.round(Number(c || 0)); return '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
  const safeUrl = u => (typeof u === 'string' && /^https:\/\//i.test(u)) ? u : null;

  const state = { items: [], pledges: [], target: null, cat: 'All', method: 'any', openOnly: false, current: null };
  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
  }
  async function copy(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch { toast('Copy failed: select the text and copy it manually.'); }
  }

  // ---------- data ----------
  async function load() {
    const [it, pl] = await Promise.all([
      sb.from('items').select('*').eq('active', true).order('sort_order'),
      sb.rpc('public_pledges')
    ]);
    if (it.error) throw it.error;
    if (pl.error) throw pl.error;
    state.items = it.data || [];
    state.pledges = pl.data || [];
    render();
  }
  function pledgedFor(id) { return state.pledges.filter(p => p.item_id === id).reduce((s, p) => s + p.quantity, 0); }

  // ---------- render ----------
  function render() { renderStatus(); renderFull(); renderChips(); renderItems(); renderWall(); }

  function renderStatus() {
    let goal = 0, covered = 0, done = 0;
    for (const i of state.items) {
      goal += toCents(i.qty_needed, i.unit_price);
      const got = Math.min(pledgedFor(i.id), i.qty_needed);
      covered += toCents(got, i.unit_price);
      if (i.qty_needed > 0 && got >= i.qty_needed) done++;
    }
    state.goal = goal; state.covered = covered;
    const pct = goal ? Math.min(100, Math.round(covered / goal * 100)) : 0;
    $('#covered').textContent = moneyC(covered);
    $('#goal').textContent = moneyC(goal);
    $('#barfill').style.width = pct + '%';
    $('#bar').setAttribute('aria-valuenow', pct);
    $('#stItems').textContent = `${done} / ${state.items.length}`;
    const people = new Set(state.pledges.map(p => (p.display_name || '') + '|' + (p.organization || '') + '|' + p.created_at.slice(0, 10)));
    $('#stPeople').textContent = state.pledges.length ? people.size : 0;
    $('#stPledges').textContent = state.pledges.length;
    const open = state.items.length - done;
    $('#plan').innerHTML = `Plan: <span class="add">${open} to add</span>, ${done} covered, ${pct}% funded.`;
  }

  function renderFull() {
    const goal = state.goal || 0, left = Math.max(0, goal - (state.covered || 0));
    $('#fullAmt').textContent = goal ? moneyC(goal) : '…';
    const fl = $('#fullLeft');
    fl.hidden = !(goal && left < goal);
    if (!fl.hidden) fl.textContent = `${moneyC(left)} still uncovered`;
    const cats = {};
    for (const i of state.items) cats[i.category] = (cats[i.category] || 0) + toCents(i.qty_needed, i.unit_price);
    state.catTotals = cats;
    $('#fullCats').innerHTML = Object.entries(cats).map(([c, v]) => `<li><span class="gc-name">${esc(c)}</span><b class="mono">${moneyC(v)}</b><button type="button" class="gold-cat-btn" data-cover="${esc(c)}" aria-label="Cover all of ${esc(c)}, ${moneyC(v)}"><span aria-hidden="true">★</span> Cover this</button></li>`).join('');
    renderTarget();
    const sponsors = state.pledges.filter(isSponsor);
    const th = $('#fullThanks');
    th.hidden = !sponsors.length;
    if (sponsors.length) th.innerHTML = `★ Pledged by ${sponsors.map(p => esc(p.display_name || 'Anonymous') + (p.organization ? ` · ${esc(p.organization)}` : '') + (p.custom_item === FULL_EVENT ? '' : ` (${esc(p.custom_item.slice(0, -CAT_SUFFIX.length))})`)).join(', ')}. Thank you!`;
  }

  function targetLabel() { return state.target ? `Cover ${state.target}` : 'Cover the entire event'; }
  function renderTarget() {
    const t = state.target, amt = t ? (state.catTotals || {})[t] : null;
    $('#fullHead').textContent = t ? 'Pledge one whole category' : 'Pledge the full event';
    $('#fullPick').hidden = !t;
    if (t) $('#fullPickTxt').textContent = `${t}: ${moneyC(amt)}`;
    $('#fullSubmit').textContent = targetLabel();
    $$('#fullCats [data-cover]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cover === t)));
  }

  function renderChips() {
    const cats = ['All', ...new Set(state.items.map(i => i.category))];
    $('#chips').innerHTML = cats.map(c => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${c === state.cat}">${esc(c)}</button>`).join('');
    const ms = [['any', 'Any way to help'], ['pay', 'Cover the cost'], ['bring', 'Bring it'], ['ship', 'Ship it']];
    $('#mchips').innerHTML = ms.map(([k, l]) => `<button type="button" class="chip" data-method="${k}" aria-pressed="${k === state.method}">${l}</button>`).join('');
  }

  function renderItems() {
    let list = state.items;
    if (state.cat !== 'All') list = list.filter(i => i.category === state.cat);
    if (state.method !== 'any') list = list.filter(i => (i.allowed_methods || []).includes(state.method));
    if (state.openOnly) list = list.filter(i => pledgedFor(i.id) < i.qty_needed);
    if (!list.length) { $('#itemList').innerHTML = `<p class="empty">Nothing matches these filters${state.openOnly ? ', and everything shown here may already be covered. Thank you!' : '.'} <button type="button" class="btn small" data-reset>Show everything</button></p>`; return; }
    const groups = {};
    list.forEach(i => (groups[i.category] ||= []).push(i));
    $('#itemList').innerHTML = Object.entries(groups).map(([cat, items]) => {
      const open = items.filter(i => pledgedFor(i.id) < i.qty_needed).length;
      return `<div class="cat"><h3>${esc(cat)}</h3><span>${open} of ${items.length} still needed</span></div>
      <div class="grid">${items.map(card).join('')}</div>`;
    }).join('');
  }

  function card(i) {
    const got = pledgedFor(i.id), need = i.qty_needed, left = Math.max(0, need - got);
    const pct = need ? Math.min(100, Math.round(got / need * 100)) : 100;
    const done = left === 0;
    const url = safeUrl(i.example_url);
    return `<article class="item${done ? ' done' : ''}">
      <div class="item-top"><h4>${esc(i.name)}</h4><span class="price">${money(i.unit_price)}<small> ea</small></span></div>
      ${i.description ? `<p class="desc">${esc(i.description)}</p>` : ''}
      <div class="qty"><span>need <b>${need}</b></span><span>pledged <b>${got}</b></span><span>left <b>${left}</b></span></div>
      <div class="pbar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <div class="badges">${(i.allowed_methods || []).map(m => `<span class="badge">${esc(METHODS[m]?.label || m)}</span>`).join('')}</div>
      <div class="item-foot">
        ${url ? `<a class="ex" href="${esc(url)}" target="_blank" rel="noopener">Example product ↗</a>` : '<span></span>'}
        ${done ? `<span class="covered">✓ covered</span>` : ''}
        <button type="button" class="btn ${done ? '' : 'primary'}" data-pledge="${i.id}">${done ? 'Add more anyway' : 'I can help'}</button>
      </div>
    </article>`;
  }

  function renderWall() {
    const items = Object.fromEntries(state.items.map(i => [i.id, i]));
    if (!state.pledges.length) { $('#wallList').innerHTML = `<p class="empty">No pledges yet. Be the first to pitch in!</p>`; return; }
    $('#wallList').innerHTML = state.pledges.slice(0, 36).map(p => {
      const what = p.item_id ? (items[p.item_id]?.name || 'an item') : (p.custom_item || 'something special');
      const verb = METHODS[p.method]?.verb || 'giving';
      const who = esc(p.display_name || 'Anonymous') + (p.organization ? ` · ${esc(p.organization)}` : '');
      const qty = p.item_id ? `${p.quantity} × ` : (p.quantity > 1 ? `${p.quantity} × ` : '');
      const d = new Date(p.created_at);
      const gold = isSponsor(p) ? ' gold' : '';
      return `<div class="w${gold}"><b>${who}</b><span>${esc(verb)} ${esc(qty)}${esc(what)}</span><time datetime="${esc(p.created_at)}">${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</time></div>`;
    }).join('');
  }

  // ---------- forms ----------
  function mountContact(container) {
    container.innerHTML = '';
    container.append($('#contactTpl').content.cloneNode(true));
    const saved = lsGet('pitchin.contact');
    if (saved) for (const k of ['first_name', 'last_name', 'email', 'organization', 'phone']) {
      const el = container.querySelector(`[name="${k}"]`); if (el && saved[k]) el.value = saved[k];
    }
  }
  function readContact(form) {
    const f = n => (form.querySelector(`[name="${n}"]`)?.value || '').trim();
    return {
      first_name: f('first_name'), last_name: f('last_name'), email: f('email'),
      organization: f('organization') || null, phone: f('phone') || null, note: f('note') || null,
      show_on_wall: !!form.querySelector('[name="show_on_wall"]')?.checked,
      _hp: f('website')
    };
  }
  function validate(form, c) {
    const bad = [];
    if (!c.first_name) bad.push('first name');
    if (!c.last_name) bad.push('last name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) bad.push('a valid email');
    $$('input,textarea', form).forEach(el => el.removeAttribute('aria-invalid'));
    if (bad.length) {
      if (!c.first_name) form.querySelector('[name=first_name]').setAttribute('aria-invalid', 'true');
      if (!c.last_name) form.querySelector('[name=last_name]').setAttribute('aria-invalid', 'true');
      if (bad.includes('a valid email')) form.querySelector('[name=email]').setAttribute('aria-invalid', 'true');
    }
    return bad;
  }
  async function submitPledge(row, contact) {
    if (contact._hp) return { ok: true }; // bot trap: pretend success
    const { _hp, ...c } = contact;
    const { error } = await sb.from('pledges').insert({ ...row, ...c });
    if (error) return { ok: false, error };
    lsSet('pitchin.contact', { first_name: c.first_name, last_name: c.last_name, email: c.email, organization: c.organization, phone: c.phone });
    return { ok: true };
  }
  function friendly(err) {
    const m = (err && (err.message || '')) || '';
    if (/Too many pledges/i.test(m)) return 'You have made several pledges in the last hour. Please try again a little later.';
    if (/violates check constraint/i.test(m)) return 'Something in the form looks off. Please check the fields and try again.';
    return 'We could not save that just now. Please check your connection and try again.';
  }

  // pledge dialog
  const dlg = $('#pledgeDlg');
  function openPledge(id, preferMethod) {
    const i = state.items.find(x => x.id === Number(id)); if (!i) return;
    state.current = i;
    const left = Math.max(0, i.qty_needed - pledgedFor(i.id));
    $('#dlgCat').textContent = i.category;
    $('#dlgTitle').textContent = i.name;
    $('#dlgMeta').textContent = `About ${money(i.unit_price)} each · ${left} of ${i.qty_needed} still needed`;
    const methods = i.allowed_methods || ['pay'];
    const pick = methods.includes(preferMethod) ? preferMethod : methods[0];
    $('#dlgMethods').innerHTML = methods.map(m => `<label class="radio"><input type="radio" name="method" value="${m}" ${m === pick ? 'checked' : ''}><span><b>${esc(METHODS[m].label)}</b><small>${esc(METHODS[m].help)}</small></span></label>`).join('');
    const q = $('#p_qty'); q.value = Math.max(1, Math.min(left || 1, 1)); q.max = 500;
    $('#dlgRemain').textContent = left ? `(${left} still needed)` : '(already covered; extras welcome)';
    updEst();
    mountContact($('#pledgeForm .contact'));
    $('#pledgeForm .formmsg').textContent = ''; $('#pledgeForm .formmsg').className = 'formmsg';
    $('#pledgeForm').hidden = false; $('#dlgDone').hidden = true;
    $('#pledgeSubmit').disabled = false;
    dlg.showModal();
  }
  function updEst() {
    const i = state.current; if (!i) return;
    const n = Math.max(1, parseInt($('#p_qty').value || '1', 10));
    $('#dlgEst').textContent = `≈ ${moneyC(toCents(n, i.unit_price))} estimated value`;
  }
  $('#p_qty').addEventListener('input', updEst);
  $$('[data-step]').forEach(b => b.addEventListener('click', () => {
    const q = $('#p_qty'); q.value = Math.min(500, Math.max(1, (parseInt(q.value || '1', 10) || 1) + Number(b.dataset.step))); updEst();
  }));

  $('#pledgeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget, msg = form.querySelector('.formmsg');
    const c = readContact(form);
    const bad = validate(form, c);
    const qty = parseInt($('#p_qty').value, 10);
    if (!(qty >= 1 && qty <= 500)) bad.push('a quantity from 1 to 500');
    if (bad.length) { msg.textContent = 'Please add ' + bad.join(', ') + '.'; msg.className = 'formmsg err'; return; }
    const method = form.querySelector('[name=method]:checked')?.value || 'pay';
    const btn = $('#pledgeSubmit'); btn.disabled = true; btn.textContent = 'Saving…';
    const r = await submitPledge({ item_id: state.current.id, method, quantity: qty, est_value: toCents(qty, state.current.unit_price) / 100 }, c);
    btn.textContent = 'Submit pledge';
    if (!r.ok) { btn.disabled = false; msg.textContent = friendly(r.error); msg.className = 'formmsg err'; return; }
    form.hidden = true;
    const done = $('#dlgDone');
    done.innerHTML = `<h3>You're in. Thank you, ${esc(c.first_name)}!</h3>
      <p class="mono small">pledge: ${esc(METHODS[method].label.toLowerCase())} · ${qty} × ${esc(state.current.name)}</p>
      <div class="next">${state.current.category === 'Prizes and giveaways' && method === 'ship' ? `<p>Order it on the <a href="https://bncvirtualmerch.com/illinois-tech" target="_blank" rel="noopener">Illinois Tech Gear store</a> and enter this shipping address at checkout. Items are made to order, so please order by mid-February.</p>` : ''}${NEXT[method]}</div>
      <p class="small">A copy of these details is always on this page under Logistics. Questions? elevate@illinoistech.edu</p>
      <div class="dlg-foot" style="padding:12px 0 0;border:0"><button type="button" class="btn" data-close>Close</button><button type="button" class="btn primary" data-another>Pledge another item</button></div>`;
    done.hidden = false;
    refresh();
  });

  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
    if (e.target.closest('[data-another]')) { dlg.close(); document.getElementById('needs').scrollIntoView(); }
  });

  // other form
  mountContact($('#otherForm .contact'));
  $('#otherForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget, msg = form.querySelector('.formmsg');
    const c = readContact(form);
    const bad = validate(form, c);
    const what = $('#o_item').value.trim();
    const qty = parseInt($('#o_qty').value || '1', 10);
    const val = $('#o_val').value ? Number($('#o_val').value) : null;
    if (!what) bad.unshift('what you would like to give');
    if (!(qty >= 1 && qty <= 500)) bad.push('a quantity from 1 to 500');
    if (bad.length) { msg.textContent = 'Please add ' + bad.join(', ') + '.'; msg.className = 'formmsg err'; return; }
    const method = form.querySelector('[name=method]:checked').value;
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
    const r = await submitPledge({ item_id: null, custom_item: what, method, quantity: qty, est_value: val }, c);
    btn.disabled = false; btn.textContent = 'Submit offer';
    if (!r.ok) { msg.textContent = friendly(r.error); msg.className = 'formmsg err'; return; }
    msg.textContent = `Thank you, ${c.first_name}! We'll email you within two business days with next steps.`;
    msg.className = 'formmsg good';
    $('#o_item').value = ''; $('#o_qty').value = 1; $('#o_val').value = '';
    refresh();
  });

  // full-event sponsor form
  mountContact($('#fullForm .contact'));
  $('#fullCats').addEventListener('click', e => {
    const b = e.target.closest('[data-cover]'); if (!b) return;
    state.target = b.dataset.cover; renderTarget();
    $('#fullForm .formmsg').textContent = '';
    $('#fullForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#fullForm input')?.focus({ preventScroll: true });
  });
  $('#fullReset').addEventListener('click', () => { state.target = null; renderTarget(); });
  $('#fullForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget, msg = form.querySelector('.formmsg');
    const c = readContact(form);
    const bad = validate(form, c);
    if (bad.length) { msg.textContent = 'Please add ' + bad.join(', ') + '.'; msg.className = 'formmsg err'; return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
    const t = state.target, total = t ? (state.catTotals || {})[t] : state.goal;
    const est = total ? Math.min(99999, total / 100) : null;
    const r = await submitPledge({ item_id: null, custom_item: t ? t + CAT_SUFFIX : FULL_EVENT, method: 'pay', quantity: 1, est_value: est }, c);
    btn.disabled = false; btn.textContent = targetLabel();
    if (!r.ok) { msg.textContent = friendly(r.error); msg.className = 'formmsg err'; return; }
    msg.textContent = `Thank you, ${c.first_name}! Fred Logan will email you within two business days with the purchase plan or how to pay.`;
    msg.className = 'formmsg good';
    refresh();
  });

  // ---------- events ----------
  document.addEventListener('click', e => {
    const t = e.target.closest('button,a'); if (!t) return;
    if (t.dataset.cat) { state.cat = t.dataset.cat; renderChips(); renderItems(); }
    if (t.dataset.method) { state.method = t.dataset.method; renderChips(); renderItems(); }
    if (t.dataset.pledge) openPledge(t.dataset.pledge, state.method !== 'any' ? state.method : null);
    if ('reset' in t.dataset) { state.cat = 'All'; state.method = 'any'; state.openOnly = false; $('#openOnly').checked = false; renderChips(); renderItems(); }
    const qa = t.dataset.qa;
    if (qa === 'pay' || qa === 'ship') { state.method = qa; state.cat = 'All'; renderChips(); renderItems(); $('#needs').scrollIntoView(); toast(qa === 'pay' ? 'Showing items you can cover' : 'Showing items you can ship'); }
    if (qa === 'store') { state.cat = 'Prizes and giveaways'; state.method = 'any'; renderChips(); renderItems(); $('#store').scrollIntoView(); }
    if (qa === 'food') { state.cat = 'Food and drinks'; state.method = 'any'; renderChips(); renderItems(); $('#needs').scrollIntoView(); }
    if (qa === 'other') { $('#other').scrollIntoView(); setTimeout(() => $('#o_item').focus({ preventScroll: true }), 400); }
    if (qa === 'copy') copy(ADDRESS, 'Shipping address copied');
    if (qa === 'share') {
      const data = { title: document.title, url: location.origin + '/' };
      if (navigator.share) navigator.share(data).catch(() => {}); else copy(data.url, 'Link copied');
    }
  });
  $('#openOnly').addEventListener('change', e => { state.openOnly = e.target.checked; renderItems(); });

  async function refresh() { try { await load(); } catch (e) { console.warn(e); } }
  load().catch(err => {
    console.error(err);
    $('#itemList').innerHTML = `<p class="empty">We couldn't load the list right now. Please refresh the page in a moment.</p>`;
    $('#wallList').innerHTML = '';
    $('#plan').textContent = 'Error: could not reach the database.';
  });
  setInterval(() => { if (!document.hidden && !dlg.open) refresh(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
