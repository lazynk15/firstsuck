// After Dark — single-page frontend (no build step).
const $ = (sel, el = document) => el.querySelector(sel);
const view = $('#view');
const state = { me: null, socket: null, route: '' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (name) => esc((name || '?').trim()[0]?.toUpperCase() || '?');
const avatar = (u, cls = '') => `<div class="avatar ${cls}" style="background:${esc(u.avatarColor || u.avatar_color || '#a855f7')}">${initial(u.displayName || u.display_name || u.name || u.username)}</div>`;
const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 2800);
}

async function api(url, opts = {}) {
  const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) { state.me = null; go('#/login'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

function formError(form, err) { $('.error', form).textContent = err.message; }
const go = (hash) => { if (location.hash !== hash) location.hash = hash; else render(); };

// ---------- Age gate ----------
function ageGate() {
  let ok = false;
  try { ok = localStorage.getItem('ad_age_ok') === '1'; } catch {}
  if (ok) return;
  const gate = $('#age-gate');
  gate.hidden = false;
  $('#gate-yes').onclick = () => { try { localStorage.setItem('ad_age_ok', '1'); } catch {} gate.hidden = true; };
}

// ---------- Socket ----------
function connectSocket() {
  if (state.socket || !state.me) return;
  state.socket = io();
  state.socket.on('dm:message', (m) => {
    const other = m.from_id === state.me.id ? m.to_id : m.from_id;
    if (state.route === `#/chat/${other}`) appendDm(m);
    else if (m.from_id !== state.me.id) toast('New message received');
  });
  state.socket.on('lounge:message', (m) => { if (state.route === '#/lounge') appendLounge(m); });
}

// ---------- Nav ----------
function renderNav() {
  const links = state.me
    ? [['#/explore', 'Explore'], ['#/lounge', 'Lounge'], ['#/chat', 'Messages'], ['#/companions', 'Companions'], ['#/studio', state.me.isCreator ? 'Studio' : 'Become a creator']]
        .concat(state.me.isAdmin ? [['#/mod', 'Moderation']] : [])
    : [['#/login', 'Log in'], ['#/signup', 'Sign up']];
  $('#nav').innerHTML = links.map(([h, l]) => `<a href="${h}" class="${state.route.startsWith(h) ? 'active' : ''}">${l}</a>`).join('')
    + (state.me ? `<a href="#" id="logout">Log out</a>` : '');
  const lo = $('#logout');
  if (lo) lo.onclick = async (e) => { e.preventDefault(); await api('/api/logout', { method: 'POST' }); state.me = null; state.socket?.disconnect(); state.socket = null; go('#/login'); };
}

// ---------- Views ----------
const routes = {
  login: () => {
    view.innerHTML = `<div class="card narrow"><h2>Welcome back</h2>
      <form id="f"><label>Username</label><input name="username" autocomplete="username" required>
      <label>Password</label><input name="password" type="password" autocomplete="current-password" required>
      <p class="error"></p><button class="btn primary">Log in</button>
      <p class="muted small">New here? <a href="#/signup">Create an account</a></p></form></div>`;
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      try { const d = await api('/api/login', { body: Object.fromEntries(new FormData(e.target)) }); state.me = d.user; connectSocket(); go('#/explore'); }
      catch (err) { formError(e.target, err); }
    };
  },

  signup: () => {
    view.innerHTML = `<div class="card narrow"><h2>Join After Dark</h2><p class="muted small">Adults only. Your date of birth is checked when you sign up.</p>
      <form id="f"><label>Username</label><input name="username" autocomplete="username" required pattern="[A-Za-z0-9_]{3,24}">
      <label>Password (8+ characters)</label><input name="password" type="password" autocomplete="new-password" minlength="8" required>
      <label>Date of birth</label><input name="dob" type="date" required>
      <label class="check"><input type="checkbox" name="acceptTerms" required> I am 18 or older, and I agree to the community rules: no minors, no content without consent, no harassment, no illegal content.</label>
      <p class="error"></p><button class="btn primary">Create account</button>
      <p class="muted small">Already a member? <a href="#/login">Log in</a></p></form></div>`;
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target)); body.acceptTerms = !!body.acceptTerms;
      try { const d = await api('/api/register', { body }); state.me = d.user; connectSocket(); toast('Welcome to After Dark!'); go('#/explore'); }
      catch (err) { formError(e.target, err); }
    };
  },

  explore: async () => {
    view.innerHTML = `<section class="hero spread"><div><h1>Discover creators</h1><p class="muted">Follow, message and support adult creators.</p></div>
      <input class="search" id="search" placeholder="Search names or tags…"></section><div id="list" class="grid"></div>`;
    const load = async (term = '') => {
      const { creators } = await api('/api/creators?q=' + encodeURIComponent(term));
      $('#list').innerHTML = creators.length ? creators.map((c) => `
        <a class="card creator-card" href="#/creator/${c.id}">
          <div class="banner" style="background:linear-gradient(135deg, ${esc(c.avatarColor)}, #1e1827)"></div>
          <div class="body">${avatar(c)}<h3 style="margin-top:8px">${esc(c.displayName)}</h3>
          <div class="muted small">@${esc(c.username)} · ${c.followers} followers · ${c.posts} posts</div>
          <div class="tags">${c.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div></div></a>`).join('')
        : `<div class="empty card">No creators yet. <a href="#/studio">Be the first!</a></div>`;
    };
    let t; $('#search').oninput = (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value), 250); };
    await load();
  },

  creator: async (id) => {
    const d = await api('/api/creators/' + id);
    const c = d.creator; const mine = c.id === state.me.id;
    view.innerHTML = `<div class="card"><div class="profile-head">${avatar(c, 'lg')}
        <div style="flex:1;min-width:200px"><h1>${esc(c.displayName)}</h1><div class="muted">@${esc(c.username)} · ${c.followers} followers${c.price ? ` · $${Number(c.price).toFixed(2)}/mo` : ''}</div>
        <div class="tags">${c.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div></div>
        <div class="row">${mine ? `<a class="btn" href="#/studio">Edit profile</a>` : `
          <button class="btn primary" id="follow">${d.following ? 'Following' : 'Follow'}</button>
          <a class="btn" href="#/chat/${c.id}">Message</a>
          <button class="btn ghost sm" id="block">Block</button>
          <button class="btn ghost sm danger" id="report">Report</button>`}</div></div>
      <p style="white-space:pre-wrap;margin-top:16px">${esc(c.bio)}</p></div>
      <h2 style="margin-top:24px">Posts</h2>
      <div class="media-grid">${d.media.length ? d.media.map((m) => mediaTile(m, mine)).join('') : `<div class="empty">No posts yet.</div>`}</div>`;
    if (!mine) {
      $('#follow').onclick = async () => { const r = await api(`/api/creators/${c.id}/follow`, { method: 'POST' }); $('#follow').textContent = r.following ? 'Following' : 'Follow'; };
      $('#block').onclick = () => blockUser(c.id);
      $('#report').onclick = () => report('user', c.id);
    }
    bindMediaActions();
  },

  studio: async () => {
    const me = state.me;
    view.innerHTML = `<div class="split">
      <div class="card"><h2>${me.isCreator ? 'Your creator profile' : 'Become a creator'}</h2>
        <form id="pf"><label>Display name</label><input name="displayName" value="${esc(me.isCreator ? me.displayName : '')}" maxlength="40" required>
        <label>Bio</label><textarea name="bio" rows="4" maxlength="1000">${esc(me.bio)}</textarea>
        <label>Tags (comma separated)</label><input name="tags" value="${esc(me.tags.join(', '))}" placeholder="cosplay, fitness, lingerie">
        <label>Monthly price shown on profile (USD, 0 = free)</label><input name="price" type="number" min="0" max="999" step="0.01" value="${esc(me.price ?? 0)}">
        <label class="check"><input type="checkbox" name="attest" ${me.isCreator ? 'checked' : ''} required> I am 18+, I will only post content of myself or of adults who have consented and whose age I have verified, and I accept responsibility for what I post.</label>
        <p class="error"></p><button class="btn primary">${me.isCreator ? 'Save profile' : 'Create my creator page'}</button></form></div>
      <div class="card"><h2>Upload</h2>${me.isCreator ? `
        <form id="uf"><label>Photo or video</label><input type="file" name="file" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime" required>
        <label>Caption</label><input name="caption" maxlength="300">
        <label class="check"><input type="checkbox" name="attest" value="true" required> Everyone shown is 18+, consented to this being recorded and posted, and I hold their age and consent records.</label>
        <p class="error"></p><button class="btn primary">Post</button></form>
        <p class="muted small" style="margin-top:12px"><a href="#/creator/${me.id}">View your public page →</a></p>`
        : `<p class="muted">Create your creator page first, then you can post photos and videos.</p>`}</div></div>`;
    $('#pf').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target)); body.attest = !!body.attest;
      try { const d = await api('/api/creator', { body }); state.me = d.user; toast('Profile saved'); render(); }
      catch (err) { formError(e.target, err); }
    };
    const uf = $('#uf');
    if (uf) uf.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('button', uf); btn.disabled = true; btn.textContent = 'Uploading…';
      try { await api('/api/media', { body: new FormData(uf) }); toast('Posted!'); go(`#/creator/${me.id}`); }
      catch (err) { formError(uf, err); btn.disabled = false; btn.textContent = 'Post'; }
    };
  },

  lounge: async () => {
    view.innerHTML = `<div class="card chat-pane" style="height:calc(100vh - 140px);min-height:420px">
      <div class="head"><strong>The Lounge</strong> <span class="muted small">— public chat for all members. Be respectful.</span></div>
      <div class="msgs" id="msgs"></div>
      <form class="composer" id="cf"><textarea name="body" placeholder="Say something to everyone…" maxlength="1000"></textarea><button class="btn primary">Send</button></form></div>`;
    const { messages } = await api('/api/lounge');
    messages.forEach(appendLounge);
    bindComposer($('#cf'), (body, done) => state.socket.emit('lounge:send', body, done));
  },

  chat: async (id) => {
    const { conversations } = await api('/api/conversations');
    view.innerHTML = `<div class="chat-layout"><div class="card chat-list" id="clist">
        ${conversations.length ? conversations.map((c) => `<a href="#/chat/${c.user.id}" class="${String(c.user.id) === id ? 'active' : ''}">${avatar(c.user, 'sm')}
          <div><div>${esc(c.user.displayName)}</div><div class="preview">${esc(c.last.body)}</div></div></a>`).join('')
        : `<p class="muted small" style="padding:8px">No conversations yet. Visit a creator's page and tap Message.</p>`}</div>
      <div class="card chat-pane" id="pane"><div class="empty">Pick a conversation.</div></div></div>`;
    if (!id) return;
    const d = await api('/api/messages/' + id);
    $('#pane').innerHTML = `<div class="head spread"><div class="row">${avatar(d.user, 'sm')}<strong>${esc(d.user.displayName)}</strong>
        ${d.user.isCreator ? `<a class="small" href="#/creator/${d.user.id}">View profile</a>` : ''}</div>
        <div class="row"><button class="btn ghost sm" id="block">Block</button><button class="btn ghost sm danger" id="report">Report</button></div></div>
      <div class="msgs" id="msgs"></div>
      ${d.blocked ? `<div class="composer muted small">You can't message this person.</div>`
        : `<form class="composer" id="cf"><textarea name="body" placeholder="Write a message…" maxlength="2000"></textarea><button class="btn primary">Send</button></form>`}`;
    d.messages.forEach(appendDm);
    $('#block').onclick = () => blockUser(d.user.id);
    $('#report').onclick = () => report('user', d.user.id);
    if ($('#cf')) bindComposer($('#cf'), (body, done) => state.socket.emit('dm:send', { to: d.user.id, body }, done));
  },

  companions: async () => {
    const d = await api('/api/companions');
    view.innerHTML = `<div class="split"><div class="card"><h2>Create a companion</h2>
        <p class="muted small">Design your own AI character to chat with. Companions are fictional adults and are private to you.</p>
        <form id="f"><label>Name</label><input name="name" maxlength="40" required>
        <label>Appearance</label><textarea name="appearance" rows="2" maxlength="600" placeholder="Tall, freckles, leather jacket, always smirking…"></textarea>
        <label>Personality</label><textarea name="personality" rows="3" maxlength="1200" placeholder="Teasing, confident, secretly a romantic, loves late-night talks…"></textarea>
        <label>First message</label><input name="greeting" maxlength="400" placeholder="Well, look who finally showed up.">
        <p class="error"></p><button class="btn primary">Create companion</button></form>
        ${d.aiEnabled ? '' : '<p class="muted small" style="margin-top:10px">AI is offline: the server has no ANTHROPIC_API_KEY, so companions give canned replies.</p>'}</div>
      <div class="card"><h2>Your companions</h2>${d.companions.length ? d.companions.map((c) => `
        <a class="row chat-list" href="#/companion/${c.id}" style="padding:8px;border-radius:10px;color:var(--text)">${avatar({ ...c, avatarColor: c.avatar_color }, 'sm')}
        <div><strong>${esc(c.name)}</strong><div class="muted small">${esc((c.personality || '').slice(0, 60))}</div></div></a>`).join('')
        : '<p class="muted">None yet.</p>'}</div></div>`;
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('/api/companions', { body: Object.fromEntries(new FormData(e.target)) }); go('#/companion/' + r.id); }
      catch (err) { formError(e.target, err); }
    };
  },

  companion: async (id) => {
    const d = await api('/api/companions/' + id);
    const c = d.companion;
    view.innerHTML = `<div class="card chat-pane" style="height:calc(100vh - 140px);min-height:420px">
      <div class="head spread"><div class="row">${avatar({ ...c, avatarColor: c.avatar_color }, 'sm')}<div><strong>${esc(c.name)}</strong> <span class="badge">AI</span>
        <div class="muted small">${esc(c.appearance)}</div></div></div>
        <div class="row"><button class="btn ghost sm" id="reset">Reset chat</button><button class="btn ghost sm danger" id="del">Delete</button></div></div>
      <div class="msgs" id="msgs"></div>
      <form class="composer" id="cf"><textarea name="body" placeholder="Message ${esc(c.name)}…" maxlength="2000"></textarea><button class="btn primary">Send</button></form></div>`;
    const add = (role, text) => { const el = document.createElement('div'); el.className = 'msg' + (role === 'user' ? ' me' : ''); el.textContent = text; $('#msgs').append(el); el.scrollIntoView({ block: 'end' }); return el; };
    d.messages.forEach((m) => add(m.role, m.content));
    $('#reset').onclick = async () => { await api(`/api/companions/${c.id}/reset`, { method: 'POST' }); render(); };
    $('#del').onclick = async () => { if (confirm(`Delete ${c.name}? This can't be undone.`)) { await api(`/api/companions/${c.id}`, { method: 'DELETE' }); go('#/companions'); } };
    bindComposer($('#cf'), async (body, done) => {
      add('user', body);
      const typing = add('assistant', `${c.name} is typing…`); typing.classList.add('typing');
      try { const r = await api(`/api/companions/${c.id}/chat`, { body: { message: body } }); typing.classList.remove('typing'); typing.textContent = r.reply; done({ ok: true }); }
      catch (err) { typing.remove(); done({ error: err.message }); }
    });
  },

  mod: async () => {
    const { reports } = await api('/api/mod/reports');
    const describe = (r) => {
      if (!r.target) return '<span class="muted">(already removed)</span>';
      if (r.target_type === 'user') return `User <a href="#/creator/${r.target.id}">@${esc(r.target.username)}</a>`;
      if (r.target_type === 'message') return `Message by @${esc(r.target.username)}: “${esc(r.target.body)}”`;
      return `Media #${r.target.id}${r.target.hidden ? ' (hidden pending review)' : ''}<br><a href="/media/${r.target.id}" target="_blank" rel="noopener">Open</a> · ${esc(r.target.caption || '')}`;
    };
    view.innerHTML = `<div class="card"><h2>Moderation queue</h2>${reports.length ? reports.map((r) => `
      <div class="report-row"><div class="spread"><strong>${esc(r.target_type)} report · ${esc(r.status)}</strong><span class="muted small">by @${esc(r.reporter)} · ${new Date(r.created_at).toLocaleString()}</span></div>
      <p>${describe(r)}</p><p class="muted">Reason: ${esc(r.reason)}</p>
      ${r.status === 'open' ? `<div class="row">
        ${r.target_type !== 'user' ? `<button class="btn sm danger" data-act="remove" data-id="${r.id}">Remove content</button>` : ''}
        <button class="btn sm danger" data-act="ban" data-id="${r.id}">Ban user</button>
        ${r.target_type === 'media' ? `<button class="btn sm" data-act="restore" data-id="${r.id}">Restore</button>` : ''}
        <button class="btn sm ghost" data-act="dismiss" data-id="${r.id}">Dismiss</button></div>` : ''}</div>`).join('')
      : '<p class="muted">No reports. 🎉</p>'}</div>`;
    view.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
      await api(`/api/mod/reports/${b.dataset.id}`, { body: { action: b.dataset.act } }); toast('Done'); render();
    }));
  },
};

// ---------- Shared helpers ----------
function mediaTile(m, mine) {
  const src = `/media/${m.id}`;
  const el = m.mime.startsWith('video/') ? `<video src="${src}" controls preload="metadata" playsinline></video>` : `<img src="${src}" loading="lazy" alt="">`;
  return `<div class="media-item">${el}<div class="actions">
      ${mine ? `<button class="btn sm" data-del="${m.id}">Delete</button>` : `<button class="btn sm" data-rep="${m.id}">Report</button>`}</div>
    ${m.caption ? `<div class="cap">${esc(m.caption)}</div>` : ''}</div>`;
}

function bindMediaActions() {
  view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Delete this post?')) { await api('/api/media/' + b.dataset.del, { method: 'DELETE' }); render(); } }));
  view.querySelectorAll('[data-rep]').forEach((b) => (b.onclick = () => report('media', b.dataset.rep)));
}

function bindComposer(form, send) {
  const ta = $('textarea', form);
  const submit = () => {
    const body = ta.value.trim(); if (!body) return;
    ta.value = '';
    send(body, (r) => { if (r?.error) { toast(r.error); ta.value = body; } });
  };
  form.onsubmit = (e) => { e.preventDefault(); submit(); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } };
  ta.focus();
}

function appendDm(m) {
  const box = $('#msgs'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'msg' + (m.from_id === state.me.id ? ' me' : '');
  el.innerHTML = `${esc(m.body)}<div class="meta">${time(m.created_at)}</div>`;
  box.append(el); box.scrollTop = box.scrollHeight;
}

function appendLounge(m) {
  const box = $('#msgs'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'lounge-msg';
  const name = m.display_name || m.username;
  el.innerHTML = `${avatar({ avatar_color: m.avatar_color, display_name: name }, 'sm')}<div style="flex:1">
    <div class="who">${m.is_creator ? `<a href="#/creator/${m.from_id}">${esc(name)}</a> <span class="badge">creator</span>` : esc(name)}
      <span class="muted small">${time(m.created_at)}</span>
      ${m.from_id !== state.me.id ? `<button class="btn ghost sm report" data-msg="${m.id}">Report</button> <a class="small" href="#/chat/${m.from_id}">DM</a>` : ''}</div>
    <div class="text">${esc(m.body)}</div></div>`;
  const rb = $('[data-msg]', el); if (rb) rb.onclick = () => report('message', m.id);
  box.append(el); box.scrollTop = box.scrollHeight;
}

async function report(type, id) {
  const reason = prompt('What is wrong? (e.g. possible minor, non-consensual content, harassment, spam)');
  if (!reason) return;
  try { await api('/api/report', { body: { targetType: type, targetId: id, reason } }); toast('Report sent. Thank you.'); } catch (e) { toast(e.message); }
}

async function blockUser(id) {
  const r = await api('/api/block/' + id, { method: 'POST' });
  toast(r.blocked ? 'Blocked. They can no longer message you.' : 'Unblocked.');
  if (r.blocked) go('#/explore'); else render();
}

// ---------- Router ----------
async function render() {
  state.route = location.hash || '#/explore';
  const [, name = 'explore', arg] = state.route.split('/');
  const isPublic = name === 'login' || name === 'signup';
  if (!state.me && !isPublic) return go('#/login');
  if (state.me && isPublic) return go('#/explore');
  if (name === 'mod' && !state.me.isAdmin) return go('#/explore');
  renderNav();
  const fn = routes[name] || routes.explore;
  try { await fn(arg); } catch (err) { view.innerHTML = `<div class="card empty">${esc(err.message)}</div>`; }
}

(async () => {
  ageGate();
  try { state.me = (await api('/api/me')).user; } catch {}
  connectSocket();
  window.addEventListener('hashchange', render);
  render();
})();
