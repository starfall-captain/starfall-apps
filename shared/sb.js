/* Starfall apps – Supabase connection shared by all three apps.
   Provides the small "claude.use(...)" interface the apps were written against,
   backed by Supabase tables (id, data jsonb) and the private "files" storage bucket. */
(() => {
  const URL_ = 'https://nxkemnokgqbstzhjhiss.supabase.co';
  const KEY = 'sb_publishable_gDqCWeeS2ecFn0eSFE_nnw_EgC_NvmJ';
  const BUCKET = 'files';
  const PREFIX = (document.currentScript && document.currentScript.dataset.prefix) || 'ml_';
  /* Password reset: the emailed link brings the user back here with "?reset=1" (and the sign-in in the address). */
  const HASH = new URLSearchParams(location.hash.replace(/^#/, ''));
  let recovering = new URLSearchParams(location.search).has('reset') || HASH.get('type') === 'recovery';
  const linkError = HASH.get('error_description');
  const cleanUrl = () => { try { history.replaceState(null, '', location.pathname); } catch {} };
  const sb = supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, flowType: 'implicit' } });
  window.SB = { client: sb, prefix: PREFIX };

  /* ---------- sign-in ---------- */
  let ready;
  const signedIn = new Promise(r => (ready = r));
  function signInScreen() {
    const w = document.createElement('div');
    w.id = 'sbLogin';
    w.innerHTML = `<style>
      #sbLogin{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:#0b4f5c;font:16px/1.4 Barlow,system-ui,sans-serif;padding:24px}
      #sbLogin form{background:#fff;color:#0f1e22;border-radius:14px;padding:26px 22px;width:min(360px,100%);box-shadow:0 10px 40px rgb(0 0 0/.3)}
      #sbLogin h1{font:700 24px/1.1 'Barlow Condensed',system-ui,sans-serif;margin:0 0 4px}
      #sbLogin p{margin:0 0 18px;color:#566a6e;font-size:14px}
      #sbLogin label{display:block;font-weight:600;font-size:14px;margin:12px 0 4px}
      #sbLogin input{width:100%;box-sizing:border-box;font:inherit;padding:11px 12px;border:1px solid #c9d4d6;border-radius:9px}
      #sbLogin button{margin-top:18px;width:100%;font:600 16px Barlow,system-ui,sans-serif;padding:12px;border:0;border-radius:9px;background:#c8321f;color:#fff}
      #sbLogin .err{color:#c8321f;font-size:14px;min-height:20px;margin-top:10px}
      #sbLogin .err.ok{color:#1f7a4d}
      #sbLogin .lnk{margin-top:10px;background:none;color:#0b4f5c;font-weight:600;font-size:14px;padding:6px;text-decoration:underline}
    </style>
    <form autocomplete="on">
      <h1>S/Y Starfall</h1><p>Sign in to open the ship's apps.</p>
      <label for="sbE">Email</label><input id="sbE" type="email" autocomplete="username" required>
      <label for="sbP">Password</label><input id="sbP" type="password" autocomplete="current-password" required>
      <button type="submit">Sign in</button>
      <button type="button" class="lnk" id="sbForgot">Forgot password?</button>
      <div class="err" id="sbErr"></div>
    </form>`;
    document.body.appendChild(w);
    const msg = (t, ok) => { const e = w.querySelector('#sbErr'); e.textContent = t; e.classList.toggle('ok', !!ok); };
    if (linkError) { msg('That reset link no longer works (' + linkError + '). Ask for a new one below.'); cleanUrl(); }
    w.querySelector('#sbForgot').onclick = async () => {
      const email = w.querySelector('#sbE').value.trim();
      if (!email) { msg('Type your email above first, then tap "Forgot password?" again.'); w.querySelector('#sbE').focus(); return; }
      const b = w.querySelector('#sbForgot'); b.disabled = true; b.textContent = 'Sending…';
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '?reset=1' });
      b.disabled = false; b.textContent = 'Forgot password?';
      if (error) return msg('Could not send the reset email: ' + error.message);
      msg('Reset email sent to ' + email + '. Open the link in it to choose a new password.', true);
    };
    w.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      const b = w.querySelector('button'); b.disabled = true; b.textContent = 'Signing in…';
      const { error } = await sb.auth.signInWithPassword({ email: w.querySelector('#sbE').value.trim(), password: w.querySelector('#sbP').value });
      if (error) { w.querySelector('#sbErr').textContent = 'Could not sign in: ' + error.message; b.disabled = false; b.textContent = 'Sign in'; return; }
      w.remove(); ready();
    };
  }
  function newPasswordScreen() {
    if (document.getElementById('sbNewPw')) return;
    if (!document.body) return addEventListener('DOMContentLoaded', newPasswordScreen);
    const old = document.getElementById('sbLogin'); if (old) old.remove();
    signInScreen();
    const w = document.getElementById('sbLogin'); const f = w.querySelector('form'); f.id = 'sbNewPw';
    f.innerHTML = `<h1>S/Y Starfall</h1><p>Choose a new password for the ship's apps.</p>
      <label for="sbN1">New password</label><input id="sbN1" type="password" autocomplete="new-password" minlength="8" required>
      <label for="sbN2">New password again</label><input id="sbN2" type="password" autocomplete="new-password" minlength="8" required>
      <button type="submit">Save new password</button><div class="err" id="sbErr"></div>`;
    f.onsubmit = async ev => {
      ev.preventDefault();
      const p1 = f.querySelector('#sbN1').value, p2 = f.querySelector('#sbN2').value, err = f.querySelector('#sbErr');
      if (p1 !== p2) { err.textContent = 'The two passwords are not the same.'; return; }
      const b = f.querySelector('button'); b.disabled = true; b.textContent = 'Saving…';
      const { error } = await sb.auth.updateUser({ password: p1 });
      if (error) { err.textContent = 'Could not save: ' + error.message; b.disabled = false; b.textContent = 'Save new password'; return; }
      recovering = false; cleanUrl(); w.remove(); go();
    };
  }
  /* Start-up: confirm the saved sign-in. A bad connection or an expired sign-in must never leave the app
     waiting forever – retry, and if it still can't be confirmed, show the sign-in screen. */
  let done = false;
  const go = () => { if (recovering) return newPasswordScreen(); if (!done) { done = true; const w = document.getElementById('sbLogin'); if (w) w.remove(); ready(); } };
  const login = () => { if (!done && !document.getElementById('sbLogin')) { if (document.body) signInScreen(); else addEventListener('DOMContentLoaded', signInScreen); } };
  sb.auth.onAuthStateChange((ev, session) => { if (ev === 'PASSWORD_RECOVERY') recovering = true; if (session && (ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED' || ev === 'INITIAL_SESSION')) go(); });
  (async () => {
    for (let i = 0; i < 6 && !done; i++) {
      try {
        const r = await Promise.race([sb.auth.getSession(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
        if (r.error) throw r.error;
        if (r.data.session) return go();
        if (recovering) { recovering = false; cleanUrl(); }
        return login();
      } catch (e) {
        if (/refresh|invalid|expired|jwt/i.test(String(e && e.message))) { try { await sb.auth.signOut({ scope: 'local' }); } catch {} return login(); }
        await new Promise(r => setTimeout(r, 2000 * (i + 1)));
      }
    }
    if (!done) { try { await sb.auth.signOut({ scope: 'local' }); } catch {} login(); }
  })();
  window.SB.signOut = async () => { await sb.auth.signOut(); location.reload(); };

  /* ---------- files (photos, documents) ---------- */
  const CK = 'sbUrls_v1', DAY = 864e5, LIFE = 30 * DAY;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CK) || '{}'); } catch {}
  const now = () => Date.now();
  const pending = new Set(); let tmr = null;
  const PIX = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  async function flush() {
    tmr = null;
    const ids = [...pending]; pending.clear();
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(part, LIFE / 1000);
      if (error) { console.error('files', error); continue; }
      data.forEach(d => { if (d.signedUrl) cache[d.path] = { u: d.signedUrl, x: now() + LIFE }; });
    }
    try { localStorage.setItem(CK, JSON.stringify(cache)); } catch {}
    if (typeof window.render === 'function') try { window.render(); } catch {}
    document.querySelectorAll('img[data-sbid]').forEach(im => { const c = cache[im.dataset.sbid]; if (c) im.src = c.u; });
    document.querySelectorAll('a[data-sbid]').forEach(a => { const c = cache[a.dataset.sbid]; if (c) a.href = c.u; });
  }
  window.SB.url = id => {
    const c = cache[id];
    if (c && c.x - now() > 3 * DAY) return c.u;
    pending.add(id); if (!tmr) tmr = setTimeout(flush, 30);
    return c ? c.u : PIX;
  };
  window.SB.urlAsync = async id => { window.SB.url(id); if (tmr) { clearTimeout(tmr); await flush(); } return cache[id]?.u; };
  window.SB.warm = ids => ids.forEach(id => window.SB.url(id));

  async function shrink(file) {
    if (!/^image\/(jpeg|png|heic|heif|webp)/i.test(file.type)) return file;
    try {
      const bm = await createImageBitmap(file);
      const k = Math.min(1, 2000 / Math.max(bm.width, bm.height));
      if (k === 1 && file.size < 900e3) return file;
      const c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
      c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
      const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
      return out && out.size < file.size ? out : file;
    } catch { return file; }
  }
  const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const assets = {
    async upload(file) {
      const body = await shrink(file), id = newId();
      const { error } = await sb.storage.from(BUCKET).upload(id, body, { contentType: body.type || file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return { id };
    }
  };

  /* ---------- records ---------- */
  const listeners = {};
  const table = c => PREFIX + c;
  const snapDoc = (id, data) => ({ id, exists: data != null, data: () => (data == null ? undefined : JSON.parse(JSON.stringify(data))) });
  async function readAll(c, limit, filt) {
    let rows = [], from = 0; const step = 1000, max = limit || 100000;
    for (;;) {
      let q = sb.from(table(c)).select('id,data').order('id');
      if (filt) q = q.eq('data->>' + filt[0], String(filt[1]));
      const { data, error } = await q.range(from, Math.min(from + step, max) - 1);
      if (error) throw error;
      rows = rows.concat(data);
      if (data.length < step || rows.length >= max) break;
      from += step;
    }
    return rows;
  }
  function changed(c) { (listeners[c] || []).forEach(f => f()); }
  function poller(c, fetchOnce, cb, fail) {
    let live = true, busy = false, again = false;
    const run = async () => {
      if (!live) return; if (busy) { again = true; return; } busy = true;
      try { const r = await fetchOnce(); if (live) cb(r); } catch (e) { e.code = e.code || 'unavailable'; fail && fail(e); }
      busy = false; if (again) { again = false; run(); }
    };
    (listeners[c] = listeners[c] || []).push(run);
    const vis = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', vis);
    const iv = setInterval(() => { if (document.visibilityState === 'visible') run(); }, 30000);
    run();
    return () => { live = false; clearInterval(iv); document.removeEventListener('visibilitychange', vis); listeners[c] = listeners[c].filter(f => f !== run); };
  }
  function docRef(c, id) {
    const ref = {
      id, path: c + '/' + id,
      async get() {
        const { data, error } = await sb.from(table(c)).select('data').eq('id', id).maybeSingle();
        if (error) throw error;
        return snapDoc(id, data ? data.data : null);
      },
      async set(d) {
        const { error } = await sb.from(table(c)).upsert({ id, data: d, updated_at: new Date().toISOString() });
        if (error) throw error; changed(c);
      },
      async update(patch) {
        const cur = await ref.get();
        if (!cur.exists) throw Object.assign(new Error('Record not found'), { code: 'not-found' });
        await ref.set({ ...cur.data(), ...patch });
      },
      async delete() {
        const { error } = await sb.from(table(c)).delete().eq('id', id);
        if (error) throw error; changed(c);
      },
      onSnapshot(cb, fail) {
        let last;
        return poller(c, () => ref.get(), s => { const k = JSON.stringify(s.exists ? s.data() : null); if (k !== last) { last = k; cb(s); } }, fail);
      }
    };
    return ref;
  }
  function query(c, limit, filt) {
    const q = {
      limit: n => query(c, n, filt),
      where: (f, op, v) => { if (op !== '==') throw new Error('Only == filters are supported'); return query(c, limit, [f, v]); },
      orderBy: () => q,
      doc: id => docRef(c, id || newId()),
      async add(d) { const r = docRef(c, newId()); await r.set(d); return r; },
      async get() { const rows = await readAll(c, limit, filt); return { docs: rows.map(r => snapDoc(r.id, r.data)), metadata: { fromCache: false }, docChanges: () => rows.map(r => ({ type: 'added', doc: snapDoc(r.id, r.data) })) }; },
      onSnapshot(cb, fail) {
        let prev = null;
        return poller(c, () => readAll(c, limit, filt), rows => {
          const cur = new Map(rows.map(r => [r.id, JSON.stringify(r.data)]));
          const ch = [];
          if (!prev) rows.forEach(r => ch.push({ type: 'added', doc: snapDoc(r.id, r.data) }));
          else {
            rows.forEach(r => { const o = prev.get(r.id); if (o === undefined) ch.push({ type: 'added', doc: snapDoc(r.id, r.data) }); else if (o !== cur.get(r.id)) ch.push({ type: 'modified', doc: snapDoc(r.id, r.data) }); });
            prev.forEach((v, id) => { if (!cur.has(id)) ch.push({ type: 'removed', doc: snapDoc(id, JSON.parse(v)) }); });
            if (!ch.length) return;
          }
          prev = cur;
          cb({ docs: rows.map(r => snapDoc(r.id, r.data)), size: rows.length, empty: !rows.length, metadata: { fromCache: false }, docChanges: () => ch });
        }, fail);
      }
    };
    return q;
  }
  const db = { collection: c => query(c), doc: path => { const i = path.indexOf('/'); return docRef(path.slice(0, i), path.slice(i + 1)); } };

  /* old "/_blob/<id>" links and images stored in records: point them at Supabase */
  const BL = /\/_blob\/([0-9a-f]{32})/;
  function fixLinks(root) {
    (root.querySelectorAll ? root : document).querySelectorAll('a[href*="/_blob/"],img[src*="/_blob/"]').forEach(el => {
      const at = el.tagName === 'A' ? 'href' : 'src', m = (el.getAttribute(at) || '').match(BL);
      if (!m) return; el.dataset.sbid = m[1]; el.setAttribute(at, window.SB.url(m[1]));
      if (at === 'href') { el.target = '_blank'; el.rel = 'noopener'; }
    });
    document.querySelectorAll('a[data-sbid]').forEach(a => { const u = window.SB.url(a.dataset.sbid); if (!u.startsWith('data:')) a.href = u; });
  }
  new MutationObserver(() => fixLinks(document)).observe(document.documentElement, { childList: true, subtree: true });

  const downloads = {
    async save({ filename, mimeType, data }) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mimeType || 'application/octet-stream' }));
      a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    }
  };
  const user = { canEdit: async () => true, can: async () => true };

  window.claude = {
    async use(name) {
      await signedIn;
      return { db, assets, downloads, user }[name] || null;
    }
  };
})();
