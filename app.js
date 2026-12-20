/* VND Việc – app công việc VND Capital (PWA) */
(() => {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = id => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const S = { token: null, me: null, tasks: [], filter: 'open', person: 'all', q: '', current: null, attach: [], tab: 'viec' };

  // ---------------- Máy chủ ----------------
  async function api(action, body = {}) {
    if (CFG.API_URL === 'MOCK') return window.MockApi(action, body);
    const res = await fetch(CFG.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token: S.token, ...body })
    });
    const j = await res.json();
    if (!j.ok) {
      // Đã xác minh nhưng chưa được duyệt / chưa đăng ký / bị khóa: chuyển sang màn hình tương ứng
      if (j.code && GUEST_CODES.includes(j.code) && !body._noRoute) { routeGuest(j.code, j.error); const e = new Error(j.error); e.handled = true; e.code = j.code; throw e; }
      if (j.code) { const e = new Error(j.error); e.code = j.code; throw e; }
      if (/đăng nhập|hết hạn/i.test(j.error) && !body._retry && !['taoPhien', 'dangNhap', 'guiMaEmail'].includes(action)) {
        if (await silentAuth()) { await upgradeSession(); return api(action, { ...body, _retry: 1 }); }
        setTk(''); showLogin(j.error);
      }
      throw new Error(j.error);
    }
    return j.data;
  }
  const setTk = v => { S.token = v || null; try { localStorage.setItem('vnd_tk', v || ''); } catch (e) {} };
  const getTk = () => { try { return localStorage.getItem('vnd_tk'); } catch (e) { return null; } };
  const isSess = t => /^vs1\./.test(t || '');
  // Đổi đăng nhập Google (1 giờ) thành phiên app 90 ngày; máy chủ cũ chưa có thì giữ cách cũ
  async function upgradeSession() {
    if (!S.token || isSess(S.token) || CFG.API_URL === 'MOCK') return;
    try { const r = await api('taoPhien'); if (r && isSess(r.phien)) setTk(r.phien); } catch (e) {}
  }
  const tokenOk = t => { if (isSess(t)) return true; try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 > Date.now() + 60000; } catch (e) { return false; } };

  // ---------------- Đăng nhập / Đăng ký ----------------
  // Cách vào: Gmail, email bất kỳ có mã 6 số gửi về email, Facebook. Tài khoản mới phải chờ Quản trị duyệt (máy chủ chặn).
  const GUEST_CODES = ['CHUA_DANG_KY', 'CHO_DUYET', 'KHOA'];
  const TOP = ['#scr-login', '#scr-reg', '#scr-wait', '#scr-main', '#scr-task', '#scr-new', '#scr-duyet'];
  const only = id => TOP.forEach(x => { const el = $(x); if (el) el.hidden = x !== id; });
  const L = { mode: 'in', email: '', busy: false, guest: null };
  const FB_ID = String(CFG.FB_APP_ID || '');
  const appUrl = () => location.origin + location.pathname;
  function setMode(m) {
    L.mode = m === 'up' ? 'up' : 'in';
    $$('#scr-login input[name="mode"]').forEach(r => r.checked = r.value === L.mode);
    $('#login-lead').textContent = L.mode === 'up'
      ? 'Tạo tài khoản bằng Gmail, Facebook hoặc email bất kỳ. Chủ tịch duyệt xong bạn mới xem được việc.'
      : 'Giao việc, trả lời và gửi giấy tờ của VND Capital.';
    $('#btn-fb span').textContent = 'Tiếp tục với Facebook';
    renderGsi();
  }
  $('#scr-login').addEventListener('change', e => { if (e.target.name === 'mode') setMode(e.target.value); });
  function renderGsi() {
    if (CFG.API_URL === 'MOCK') return;
    const init = () => {
      if (!window.google?.accounts?.id) return setTimeout(init, 200);
      google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, auto_select: L.mode === 'in', callback: r => loginWith('google', { credential: r.credential }) });
      $('#gsi-btn').innerHTML = '';
      google.accounts.id.renderButton($('#gsi-btn'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: L.mode === 'up' ? 'signup_with' : 'signin_with', locale: 'vi', width: 300 });
      if (L.mode === 'in') google.accounts.id.prompt();
    };
    init();
  }
  function showLogin(msg, mode) {
    only('#scr-login');
    $('#login-msg').textContent = msg || '';
    $('#btn-fb').hidden = !FB_ID;
    if (CFG.API_URL === 'MOCK') {
      $('#gsi-btn').innerHTML = '<button class="btn-primary" id="mock-in">Đăng nhập thử</button>';
      $('#mock-in').onclick = () => { S.token = 'mock'; boot(); };
      return;
    }
    setMode(mode || L.mode);
  }
  const loginMsg = m => { $('#login-msg').textContent = m || ''; };
  async function loginWith(cach, extra) {
    if (L.busy) return; L.busy = true; loginMsg('');
    $$('#scr-login button').forEach(b => b.disabled = true);
    try {
      const r = await api('dangNhap', { cach, ...extra });
      setTk(r.phien); L.guest = r;
      if (r.trangThai === 'ok') { only('#scr-main'); return boot(); }
      if (r.trangThai === 'cho') return showWait();
      showReg(r, L.mode === 'in' ? 'Tài khoản này chưa đăng ký. Điền thông tin dưới đây để gửi đăng ký.' : '');
    } catch (e) { if (!e.handled) loginMsg(e.message); }
    finally { L.busy = false; $$('#scr-login button').forEach(b => b.disabled = false); }
  }
  // Email có mã xác minh
  const reMail = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
  async function sendCode(again) {
    const em = again ? L.email : $('#in-email').value.trim().toLowerCase();
    if (!reMail.test(em)) { loginMsg('Email chưa đúng dạng, ví dụ: ten@gmail.com'); $('#in-email').focus(); return; }
    const b = again ? $('#btn-resend') : $('#btn-sendcode'); b.disabled = true; loginMsg('');
    try {
      const r = await api('guiMaEmail', { email: em });
      L.email = em; $('#email-form').hidden = true; $('#code-form').hidden = false;
      $('#code-hint').textContent = 'Đã gửi mã 6 số tới ' + em + '. Mã dùng được ' + r.phut + ' phút. Không thấy thư thì xem mục Thư rác.';
      $('#in-code').value = ''; $('#in-code').focus();
    } catch (e) { loginMsg(e.message); }
    finally { b.disabled = false; }
  }
  $('#email-form').addEventListener('submit', e => { e.preventDefault(); sendCode(false); });
  $('#btn-resend').onclick = () => sendCode(true);
  $('#btn-chgmail').onclick = () => { $('#code-form').hidden = true; $('#email-form').hidden = false; loginMsg(''); $('#in-email').focus(); };
  $('#in-code').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });
  $('#code-form').addEventListener('submit', e => {
    e.preventDefault();
    const ma = $('#in-code').value.trim();
    if (!/^\d{6}$/.test(ma)) { loginMsg('Mã gồm đúng 6 chữ số'); return; }
    loginWith('email', { email: L.email, ma });
  });
  // Facebook: chuyển sang trang đăng nhập của Facebook rồi quay về app (chạy được cả khi cài app trên màn hình chính)
  $('#btn-fb').onclick = () => {
    if (!FB_ID) return;
    const st = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem('vnd_fb_st', st); sessionStorage.setItem('vnd_fb_mode', L.mode); } catch (e) {}
    location.href = 'https://www.facebook.com/v21.0/dialog/oauth?client_id=' + encodeURIComponent(FB_ID) +
      '&redirect_uri=' + encodeURIComponent(appUrl()) + '&response_type=token&scope=public_profile&state=' + st;
  };
  function fbReturn() {
    if (!/access_token=|error=/.test(location.hash)) return false;
    const h = new URLSearchParams(location.hash.slice(1)); let st = null, md = 'in';
    try { st = sessionStorage.getItem('vnd_fb_st'); md = sessionStorage.getItem('vnd_fb_mode') || 'in'; sessionStorage.removeItem('vnd_fb_st'); } catch (e) {}
    history.replaceState(null, '', location.pathname);
    L.mode = md;
    if (!h.get('access_token')) { showLogin('Bạn chưa cho phép đăng nhập bằng Facebook.'); return true; }
    if (!st || h.get('state') !== st) { showLogin('Đăng nhập Facebook không hợp lệ, thử lại.'); return true; }
    showLogin('Đang đăng nhập bằng Facebook…');
    loginWith('facebook', { accessToken: h.get('access_token') });
    return true;
  }
  // Điền thông tin đăng ký
  const CACH_TXT = { google: 'Gmail', email: 'email', facebook: 'Facebook' };
  function showReg(g, note) {
    g = g || L.guest || {};
    only('#scr-reg');
    const f = $('#reg-form');
    if (!f.elements.hoTen.value && g.ten) f.elements.hoTen.value = g.ten;
    if (g.dangKy) { f.elements.hoTen.value = g.dangKy.hoTen || f.elements.hoTen.value; f.elements.sdt.value = g.dangKy.sdt || ''; }
    const who = g.email ? g.email : (CACH_TXT[g.cach] ? 'tài khoản ' + CACH_TXT[g.cach] : 'tài khoản này');
    $('#reg-lead').textContent = (note ? note + ' ' : '') + 'Đăng ký bằng ' + who + '.';
    $('#reg-err').textContent = '';
  }
  const normPhone = v => { let t = String(v || '').replace(/[\s.\-()]/g, ''); if (/^\+84\d{9}$/.test(t)) t = '0' + t.slice(3); return t; };
  $('#reg-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, hoTen = f.elements.hoTen.value.replace(/\s+/g, ' ').trim(), sdt = normPhone(f.elements.sdt.value), err = $('#reg-err');
    err.textContent = '';
    if (hoTen.length < 2 || /[\d<>{}\[\]\\\/|@#$%^*=+~`"]/.test(hoTen)) { err.textContent = 'Họ tên cần 2–60 chữ cái, không có số hay ký hiệu'; f.elements.hoTen.focus(); return; }
    if (sdt && !/^0\d{9}$/.test(sdt)) { err.textContent = 'Số điện thoại cần đúng 10 số, bắt đầu bằng 0'; f.elements.sdt.focus(); return; }
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    try {
      const r = await api('dangKy', { hoTen, sdt });
      if (r.trangThai === 'ok') { only('#scr-main'); return boot(); }
      showWait(r.capNhat ? 'Đã cập nhật thông tin đăng ký.' : '');
    } catch (x) { if (!x.handled) err.textContent = x.message; }
    finally { b.disabled = false; }
  });
  // Chờ duyệt
  function showWait(msg) { only('#scr-wait'); $('#wait-err').textContent = ''; if (msg) toast(msg); }
  $('#btn-recheck').onclick = async () => {
    const b = $('#btn-recheck'); b.disabled = true; $('#wait-err').textContent = '';
    try {
      const r = await api('trangThaiTK');
      if (r.trangThai === 'ok') { only('#scr-main'); toast('Tài khoản đã được duyệt'); return boot(); }
      L.guest = r;
      if (r.trangThai === 'moi') return showReg(r, 'Đăng ký trước của bạn không được duyệt. Bạn có thể gửi lại.');
      $('#wait-err').textContent = 'Chưa được duyệt. Bạn có thể nhắn Chủ tịch để được duyệt sớm.';
    } catch (e) { if (!e.handled) $('#wait-err').textContent = e.message; }
    finally { b.disabled = false; }
  };
  async function guestLogout() {
    try { if (isSess(S.token)) await api('dangXuat', { _noRoute: 1 }); } catch (x) {}
    try { if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect(); } catch (x) {}
    setTk(''); cClear(); S.me = null; L.guest = null; booted = false;
    $('#reg-form').reset(); $('#code-form').hidden = true; $('#email-form').hidden = false;
    showLogin('');
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('#scr-reg [data-act], #scr-wait [data-act]'); if (!b) return;
    if (b.dataset.act === 'other') return guestLogout();
    if (b.dataset.act === 'edit') {
      try { const r = await api('trangThaiTK'); if (r.trangThai === 'ok') { only('#scr-main'); return boot(); } L.guest = r; showReg(r); } catch (x) { if (!x.handled) toast(x.message); }
    }
  });
  function routeGuest(code, msg) {
    S.me = null; booted = false; cClear();
    if (code === 'CHO_DUYET') return showWait();
    if (code === 'CHUA_DANG_KY') { api('trangThaiTK', { _noRoute: 1 }).then(r => { L.guest = r; showReg(r); }).catch(() => showReg(L.guest)); return; }
    setTk(''); showLogin(msg);   // KHOA
  }

  // Bộ nhớ trên máy: mở app hiện ngay dữ liệu lần trước, rồi cập nhật ngầm từ máy chủ
  const cSave = (k, v) => { try { localStorage.setItem('vnd_c_' + k, JSON.stringify({ e: S.me && S.me.email, v })); } catch (e) {} };
  const cLoad = k => { try { const o = JSON.parse(localStorage.getItem('vnd_c_' + k) || 'null'); return o && (!S.me || o.e === S.me.email) ? o.v : null; } catch (e) { return null; } };
  const cClear = () => { try { Object.keys(localStorage).filter(k => k.startsWith('vnd_c_')).forEach(k => localStorage.removeItem(k)); } catch (e) {} };
  const syncing = on => $('#btn-refresh').classList.toggle('spin', !!on);
  function showMain(me) {
    S.me = me;
    $('#me-avatar').textContent = initials(me.tenViec);
    $('#me-avatar').className = 'avatar sm ' + avClass(me.tenViec);
    buildTabbar();
    ['#scr-login', '#scr-reg', '#scr-wait'].forEach(x => $(x).hidden = true); $('#scr-main').hidden = false;
    $('#fab-new').hidden = !(isAdmin() && S.tab === 'viec');
  }
  let booted = false;
  async function boot() {
    syncing(true);
    try {
      const d = await api('boot');
      const first = !S.me;
      showMain(d.me); S.tasks = d.tasks; cSave('boot', d); render();
      if (first || !booted) { booted = true; handleDeepLink(); setTimeout(() => registerPush(false), 2500); }
      if (!isSess(S.token)) upgradeSession();
    } catch (e) { if (e.handled) return; if (!S.me) showLogin(e.message); else toast('Chưa cập nhật được: ' + e.message); }
    finally { syncing(false); }
  }
  // Phiên Google hết hạn (1 giờ): lấy phiên mới ngầm, không bắt đăng nhập lại
  function silentAuth() {
    return new Promise(ok => {
      let done = false; const fin = v => { if (!done) { done = true; ok(v); } };
      const go = () => {
        if (!window.google?.accounts?.id) return setTimeout(go, 150);
        google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, auto_select: true, callback: r => { setTk(r.credential); fin(true); } });
        google.accounts.id.prompt(n => { if (n.isNotDisplayed && n.isNotDisplayed() || n.isSkippedMoment && n.isSkippedMoment()) fin(false); });
      };
      go(); setTimeout(() => fin(false), 10000);
    });
  }
  const isAdmin = () => S.me && S.me.vaiTro === 'Quản trị';
  const initials = n => { const w = String(n || '?').replace(/^(Chị|Anh)\s+/i, '').trim().split(/\s+/); return n === 'Chủ tịch' ? 'CT' : n === 'Trợ Lý X' ? 'X' : (w[w.length - 1] || '?').slice(0, 2).toUpperCase(); };
  const avClass = n => n === 'Chủ tịch' ? 'av-ct' : n === 'Trợ Lý X' ? 'av-tl' : 'av-ly';
  const displayName = n => (S.me && n === S.me.tenViec) ? n + ' (bạn)' : n;

  // ---------------- Thanh dưới ----------------
  function buildTabbar() {
    const items = [['viec', 'home', 'Việc'], ['lich', 'cal', 'Lịch'], isAdmin() ? ['baocao', 'chart', 'Báo cáo'] : ['thunhap', 'wallet', 'Thu nhập']];
    $('#tabbar').innerHTML = items.map(([k, i, t]) => `<button data-tab="${k}" ${k === S.tab ? 'aria-current="page"' : ''}>${icon(i)}<span>${t}</span></button>`).join('');
  }
  $('#tabbar').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    if (b.dataset.tab === S.tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    S.tab = b.dataset.tab;
    $$('#tabbar button').forEach(x => x === b ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'));
    ['viec', 'lich', 'thunhap', 'baocao'].forEach(k => $('#tab-' + k).hidden = k !== S.tab);
    $('#fab-new').hidden = !(isAdmin() && S.tab === 'viec');
    $('#searchbar').hidden = true;
    if (S.tab === 'lich') loadCal();
    if (S.tab === 'thunhap') loadInc();
    if (S.tab === 'baocao') loadRep();
  });
  $('#btn-search').onclick = () => { const sb = $('#searchbar'); sb.hidden = !sb.hidden; if (!sb.hidden) $('#q').focus(); else { $('#q').value = ''; S.q = ''; render(); } };
  $('#btn-refresh').onclick = () => ({ lich: loadCal, thunhap: loadInc, baocao: loadRep }[S.tab] || loadTasks)(true);

  // Điều hướng quay lại
  document.addEventListener('click', e => { if (e.target.closest('[data-back]')) history.back(); });
  window.addEventListener('popstate', () => {
    if (!$('#cam').hidden) return closeCam();
    if (!$('#plus-menu').hidden) return ($('#plus-menu').hidden = true);
    if (!$('#acct-menu').hidden) return ($('#acct-menu').hidden = true);
    if (!$('#scr-new').hidden) return ($('#scr-new').hidden = true);
    if (!$('#scr-duyet').hidden) return ($('#scr-duyet').hidden = true);
    $('#scr-task').hidden = true;
  });

  // ---------------- Ngày, trạng thái ----------------
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const pd = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  const dm = s => { const d = pd(s); return d ? String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') : ''; };
  function state(t) {
    if (t.ngayXong) return 'done';
    if (t.baoXong) return 'wait';
    const h = pd(t.han); if (!h) return 'open';
    const d = (h - today()) / 864e5;
    return d < 0 ? 'late' : d <= 2 ? 'soon' : 'open';
  }
  function due(t) {
    if (t.ngayXong) return 'Xong ' + dm(t.ngayXong);
    const h = pd(t.han); if (!h) return 'Không có hạn';
    const d = Math.round((h - today()) / 864e5);
    return d < 0 ? 'Trễ ' + (-d) + ' ngày' : d === 0 ? 'Hạn hôm nay' : d === 1 ? 'Hạn ngày mai' : 'Hạn ' + dm(t.han);
  }
  const nextCheck = () => { const n = new Date(), d = new Date(n); d.setHours(7, 10, 0, 0); if (n >= d) d.setDate(d.getDate() + 1);
    const td = today(), dd = new Date(d); dd.setHours(0, 0, 0, 0);
    return '07:10 ' + (dd - td === 0 ? 'sáng nay' : 'sáng mai') + ' (' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ')'; };
  const TAG = { late: ['late', 'Quá hạn'], soon: ['soon', 'Sắp đến hạn'], open: ['', 'Đang làm'], wait: ['wait', 'Chờ kiểm tra'], done: ['done', 'Đã xong'] };


  // ---------------- Lịch ----------------
  const CAL_TYPES = [['all', 'Tất cả'], ['viec', 'Việc'], ['thu', 'Thu'], ['chi', 'Chi'], ['phaply', 'Pháp lý, thuế'], ['xe', 'Giấy tờ xe'], ['hd', 'Hợp đồng']];
  const CAL_NAME = { viec: 'Việc', thu: 'Thu tiền', chi: 'Chi tiền', phaply: 'Pháp lý, thuế', xe: 'Giấy tờ xe', hd: 'Hợp đồng' };
  const C2 = { data: null, y: 0, m: 0, sel: '', type: 'all', loading: false };
  const isoOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const money = n => n ? Number(n).toLocaleString('vi-VN') + 'đ' : '';
  async function loadCal(force) {
    if (C2.data && !force && C2.fresh) return renderCal();
    if (!C2.data) { const t = today(); C2.y = t.getFullYear(); C2.m = t.getMonth(); C2.sel = isoOf(t); C2.data = cLoad('cal'); }
    if (C2.data) renderCal(); else $('#cal-list').innerHTML = '<div class="card skel"></div>';
    syncing(true);
    try { C2.data = await api('listCalendar'); C2.fresh = true; cSave('cal', C2.data); if (S.tab === 'lich') renderCal(); if (force) toast('Đã cập nhật'); }
    catch (e) { if (!C2.data) $('#cal-list').innerHTML = `<p class="empty">Không tải được lịch. ${esc(e.message)}</p>`; else toast('Chưa cập nhật được: ' + e.message); }
    finally { syncing(false); }
  }
  const calEvents = () => (C2.data ? C2.data.suKien : []).filter(e => C2.type === 'all' || e.loai === C2.type);
  const isLate = e => !e.xong && e.ngay < isoOf(today());
  function renderCal() {
    const ev = calEvents();
    const byDay = {}; ev.forEach(e => (byDay[e.ngay] = byDay[e.ngay] || []).push(e));
    $('#cal-title').textContent = 'Tháng ' + (C2.m + 1) + ', ' + C2.y;
    $('#cal-chips').innerHTML = CAL_TYPES.map(([k, l]) => `<button class="chip" role="tab" data-t="${k}" aria-selected="${C2.type === k}">${k !== 'all' ? `<i class="dot d-${k}"></i>` : ''}${l}</button>`).join('');
    const first = new Date(C2.y, C2.m, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const tIso = isoOf(today()); let html = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      if (i >= 35 && d.getMonth() !== C2.m) break;
      const k = isoOf(d), list = byDay[k] || [];
      const types = [...new Set(list.map(e => e.loai))].slice(0, 4);
      const late = list.some(isLate);
      html += `<button class="cal-day${d.getMonth() !== C2.m ? ' out' : ''}${k === tIso ? ' today' : ''}${k === C2.sel ? ' sel' : ''}${late ? ' late' : ''}" data-d="${k}" role="gridcell"
        aria-label="Ngày ${d.getDate()}/${d.getMonth() + 1}: ${list.length ? list.length + ' mốc' : 'trống'}" aria-selected="${k === C2.sel}">
        <span class="n">${d.getDate()}</span><span class="dots">${types.map(t => `<i class="dot d-${t}"></i>`).join('')}</span>${list.length > 1 ? `<span class="cnt">${list.length}</span>` : ''}</button>`;
    }
    $('#cal-grid').innerHTML = html;
    // Danh sách
    const day = (byDay[C2.sel] || []).slice().sort((a, b) => a.xong - b.xong);
    const sd = pd(C2.sel); const dayName = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'][sd.getDay()];
    let out = `<section class="card agenda"><div class="agenda-title">${C2.sel === tIso ? 'Hôm nay, ' : ''}${dayName} ${dm(C2.sel)}/${sd.getFullYear()}</div>
      ${day.length ? day.map(evRow).join('') : '<p class="hint agenda-empty">Không có mốc nào trong ngày này.</p>'}</section>`;
    if (C2.sel === tIso) {
      const late = ev.filter(isLate).sort((a, b) => a.ngay < b.ngay ? -1 : 1);
      const next = ev.filter(e => !e.xong && e.ngay > tIso).slice(0, 12);
      if (late.length) out += `<section class="card agenda"><div class="agenda-title red">Quá hạn chưa xong (${late.length})</div>${late.map(e => evRow(e, true)).join('')}</section>`;
      if (next.length) out += `<section class="card agenda"><div class="agenda-title">Sắp tới</div>${next.map(e => evRow(e, true)).join('')}</section>`;
    }
    $('#cal-list').innerHTML = out;
  }
  function evRow(e, withDate) {
    const st = e.xong ? '<span class="tag done">Xong</span>' : isLate(e) ? '<span class="tag late">Quá hạn</span>' : '';
    const who = e.loai === 'viec' ? ' · ' + esc(displayName(e.nguoi)) : '';
    return `<${e.ma ? 'button' : 'div'} class="ev ev-${e.loai}${e.xong ? ' is-done' : ''}" ${e.ma ? `data-ma="${esc(e.ma)}"` : ''}>
      <i class="bar"></i>
      <div class="ev-main">
        <div class="ev-top"><span class="ev-kind">${withDate ? esc(dm(e.ngay)) + ' · ' : ''}${CAL_NAME[e.loai] || ''}${who}</span>${st}</div>
        <div class="ev-label">${esc(e.nhan)}</div>
        <div class="ev-text">${esc(e.tieuDe)}</div>
        ${e.soTien ? `<div class="ev-money ${e.loai}">${e.loai === 'thu' ? '+' : e.loai === 'chi' ? '−' : ''}${money(e.soTien)}</div>` : ''}
        ${e.ghiChu ? `<div class="ev-note">${esc(e.ghiChu)}</div>` : ''}
      </div></${e.ma ? 'button' : 'div'}>`;
  }
  $('#cal-grid').addEventListener('click', e => {
    const b = e.target.closest('.cal-day'); if (!b) return;
    C2.sel = b.dataset.d; const d = pd(C2.sel);
    if (d.getMonth() !== C2.m) { C2.y = d.getFullYear(); C2.m = d.getMonth(); }
    renderCal();
  });
  $('#cal-chips').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; C2.type = b.dataset.t; renderCal(); });
  const shiftMonth = k => { const d = new Date(C2.y, C2.m + k, 1); C2.y = d.getFullYear(); C2.m = d.getMonth();
    const t = today(); C2.sel = (t.getFullYear() === C2.y && t.getMonth() === C2.m) ? isoOf(t) : isoOf(d); renderCal(); };
  $('#cal-prev').onclick = () => shiftMonth(-1);
  $('#cal-next').onclick = () => shiftMonth(1);
  $('#cal-today').onclick = () => { const t = today(); C2.y = t.getFullYear(); C2.m = t.getMonth(); C2.sel = isoOf(t); renderCal(); };
  $('#cal-list').addEventListener('click', e => { const b = e.target.closest('[data-ma]'); if (b) openTask(b.dataset.ma); });


  // ---------------- Thu nhập (kế toán) ----------------
  const R = { inc: null, rep: null };
  const vnd = n => (n < 0 ? '−' : '') + Math.abs(Math.round(n || 0)).toLocaleString('vi-VN') + 'đ';
  const tr = n => { const a = Math.abs(n || 0); const s = a >= 1e9 ? (a / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tỷ' : a >= 1e6 ? (a / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr' : a.toLocaleString('vi-VN') + 'đ'; return (n < 0 ? '−' : '') + s; };
  const ky = k => k ? 'Tháng ' + Number(k.slice(5, 7)) + '/' + k.slice(0, 4) : '';
  async function loadInc(force) {
    if (R.inc && !force && R.incFresh) return renderInc();
    if (!R.inc) R.inc = cLoad('inc');
    if (R.inc) renderInc(); else $('#inc').innerHTML = '<div class="card skel"></div>';
    syncing(true);
    try { R.inc = await api('getIncome'); R.incFresh = true; cSave('inc', R.inc); if (S.tab === 'thunhap') renderInc(); if (force) toast('Đã cập nhật'); }
    catch (e) { if (!R.inc) $('#inc').innerHTML = `<p class="empty">${esc(e.message)}</p>`; else toast('Chưa cập nhật được: ' + e.message); }
    finally { syncing(false); }
  }
  function renderInc() {
    const d = R.inc, t = isoOf(today());
    const nhan = d.thang.filter(m => m.ngayNhan), chua = d.thang.filter(m => !m.ngayNhan);
    const sum = (a, k) => a.reduce((x, m) => x + (m[k] || 0), 0);
    const c = d.coCau, gross = c.luongChinh + c.phuCap + c.anTrua * c.ngayCong;
    $('#inc').innerHTML = `
      <div class="stats">
        <div class="stat s-ok"><b>${tr(sum(nhan, 'thucNhan'))}</b><span>Đã nhận (${nhan.length} tháng)</span></div>
        <div class="stat ${chua.some(m => m.hanTra < t) ? 's-late' : 's-open'}"><b>${tr(sum(chua, 'thucNhan'))}</b><span>Chưa nhận (${chua.length} tháng)</span></div>
      </div>
      <section class="card rp">
        <h3 class="rp-h">Từng tháng</h3>
        ${d.thang.length ? d.thang.map(m => `<div class="inc-row">
          <div class="inc-main"><b>${esc(ky(m.ky))}</b>
            <small>${m.ngayNhan ? 'Tổng' : 'Tạm tính'} ${vnd(m.tongThuNhap)} · trừ thuế TNCN ${vnd(m.khauTru)}</small>
            <small>${m.ngayNhan ? 'Nhận ngày ' + dm(m.ngayNhan) : 'Hạn trả ' + dm(m.hanTra)}</small></div>
          <div class="inc-right"><b>${vnd(m.thucNhan)}</b>${m.ngayNhan ? '<span class="tag done">Đã nhận</span>' : m.hanTra < t ? '<span class="tag late">Chậm trả</span>' : '<span class="tag">Chưa đến hạn</span>'}</div>
        </div>`).join('') : '<p class="hint rp-pad">Chưa có kỳ lương nào.</p>'}
      </section>
      <section class="card rp">
        <h3 class="rp-h">Cơ cấu lương mỗi tháng</h3>
        <div class="kv"><span>Lương chính</span><b>${vnd(c.luongChinh)}</b></div>
        <div class="kv"><span>Phụ cấp điện thoại, xăng</span><b>${vnd(c.phuCap)}</b></div>
        <div class="kv"><span>Ăn trưa ${vnd(c.anTrua)} × ${c.ngayCong} ngày công (dự kiến, chờ chấm công)</span><b>${vnd(c.anTrua * c.ngayCong)}</b></div>
        <div class="kv sum"><span>Tổng thu nhập</span><b>${vnd(gross)}</b></div>
        <div class="kv"><span>Thuế TNCN tạm khấu trừ</span><b>−${vnd(c.thueThang)}</b></div>
        <div class="kv sum"><span>Thực nhận dự kiến</span><b>${vnd(gross - c.thueThang)}</b></div>
        ${d.hopDong ? `<p class="hint rp-pad">Hợp đồng ${esc(d.hopDong.so)}, từ ${esc(dm(d.hopDong.tu))} đến ${esc(dm(d.hopDong.den))}/${esc(String(d.hopDong.den).slice(0, 4))}. Trả lương: ${esc(d.hopDong.kyTra)}. Số chưa nhận là tạm tính theo 26 ngày công; kế toán chốt theo ngày công thực tế. Thuế TNCN do công ty khấu trừ, nộp thay; bảo hiểm tai nạn lao động do công ty đóng, không trừ lương.</p>` : ''}
      </section>`;
  }

  // ---------------- Báo cáo (Chủ tịch) ----------------
  async function loadRep(force) {
    if (R.rep && !force && R.repFresh) return renderRep();
    if (!R.rep) R.rep = cLoad('rep');
    if (R.rep) renderRep(); else $('#rep').innerHTML = '<div class="card skel"></div><div class="card skel"></div>';
    syncing(true);
    try { R.rep = await api('getReport'); R.repFresh = true; cSave('rep', R.rep); if (S.tab === 'baocao') renderRep(); if (force) toast('Đã cập nhật'); }
    catch (e) { if (!R.rep) $('#rep').innerHTML = `<p class="empty">Không tải được báo cáo. ${esc(e.message)}</p>`; else toast('Chưa cập nhật được: ' + e.message); }
    finally { syncing(false); }
  }
  function bars(rows, max) {
    return rows.map(([label, v, cls, note]) => `<div class="bar-row" title="${esc(label)}: ${vnd(v)}">
      <span class="bl">${esc(label)}</span>
      <span class="bt"><i class="${cls || ''}" style="width:${max ? Math.max(1.5, Math.abs(v) / max * 100) : 0}%"></i></span>
      <b class="bv">${tr(v)}</b>${note ? `<small class="bn">${esc(note)}</small>` : ''}</div>`).join('');
  }
  function renderRep() {
    const d = R.rep, L = d.loiNhuan, D = d.dongTien, N = d.congNo, H = d.han;
    const lateTotal = Object.values(H.nhom).reduce((a, g) => a + g.quaHan, 0);
    let html = `<div class="stats kpi">
      <div class="stat s-open"><b>${tr(D.soDu)}</b><span>Tiền TK công ty</span></div>
      ${L ? `<div class="stat ${L.sauThue >= 0 ? 's-ok' : 's-late'}"><b>${tr(L.sauThue)}</b><span>Lợi nhuận lũy kế</span></div>` : ''}
      ${N.phaiThu ? `<div class="stat ${N.phaiThu.quaHan ? 's-late' : 's-soon'}"><b>${tr(N.phaiThu.conLai)}</b><span>${N.phaiThu.quaHan ? 'Phải thu, ' + tr(N.phaiThu.quaHan) + ' quá hạn' : 'Còn phải thu T&T'}</span></div>` : ''}
      <div class="stat ${lateTotal ? 's-late' : 's-ok'}" data-go="lich"><b>${lateTotal}</b><span>Mốc quá hạn</span></div></div>`;
    if (L) {
      const max = Math.max(L.doanhThu, 1);
      html += `<section class="card rp"><h3 class="rp-h">Lợi nhuận</h3><p class="hint rp-pad">Lũy kế từ 26/06/2026 đến ${esc(dm(L.ngay))}, theo sổ kế toán.</p>
        <div class="bars">${bars([['Doanh thu cho thuê xe', L.doanhThu, 'b-in'], ['Giá vốn (khấu hao, chi phí xe)', -L.giaVon, 'b-out'],
          ['Chi phí lãi vay', -L.cpTaiChinh, 'b-out'], ['Chi phí quản lý', -L.cpQuanLy, 'b-out']].concat(L.dtTaiChinh ? [['Thu tài chính', L.dtTaiChinh, 'b-in']] : []).concat(L.khac ? [['Lợi nhuận khác', L.khac, L.khac >= 0 ? 'b-in' : 'b-out']] : []), max)}</div>
        <div class="kv sum"><span>Lợi nhuận trước thuế</span><b class="${L.truocThue >= 0 ? 'pos' : 'neg'}">${vnd(L.truocThue)}</b></div>
        <div class="kv"><span>Biên lợi nhuận trên doanh thu</span><b>${L.doanhThu ? Math.round(L.truocThue / L.doanhThu * 100) + '%' : '—'}</b></div>
        <div class="kv"><span>Tổng tài sản</span><b>${vnd(L.tongTaiSan)}</b></div>
        <div class="kv"><span>Nợ phải trả / Vốn chủ sở hữu</span><b>${tr(L.noPhaiTra)} / ${tr(L.vonChu)}</b></div></section>`;
    } else html += `<section class="card rp"><h3 class="rp-h">Lợi nhuận</h3><p class="hint rp-pad">Chưa đọc được sổ kế toán: ${esc(d.loiNhuanLoi || '')}</p></section>`;
    const maxD = Math.max(...D.thang.map(m => Math.abs(m.cuoiKy)), 1);
    html += `<section class="card rp"><h3 class="rp-h">Dòng tiền tài khoản công ty</h3><p class="hint rp-pad">Số dư cuối mỗi tháng theo dự báo 3 tháng.</p>
      <div class="cols" role="img" aria-label="${esc(D.thang.map(m => m.ten + ': ' + vnd(m.cuoiKy)).join('; '))}">
        ${D.thang.map(m => `<div class="col" title="${esc(m.ten)}: đầu kỳ ${vnd(m.dauKy)}, thu ${vnd(m.thu)}, chi ${vnd(m.chi)}, cuối kỳ ${vnd(m.cuoiKy)}">
          <b>${tr(m.cuoiKy)}</b><span class="colbar"><i class="${m.cuoiKy < D.tonQuyToiThieu ? 'warn' : ''}" style="height:${Math.max(3, Math.abs(m.cuoiKy) / maxD * 100)}%"></i></span><small>${esc(m.ten.replace('Tháng ', 'T'))}</small></div>`).join('')}
      </div>
      <table class="tbl"><thead><tr><th></th>${D.thang.map(m => `<th>${esc(m.ten.replace('Tháng ', 'T'))}</th>`).join('')}</tr></thead><tbody>
        <tr><td>Đầu kỳ</td>${D.thang.map(m => `<td>${tr(m.dauKy)}</td>`).join('')}</tr>
        <tr><td>Thu</td>${D.thang.map(m => `<td class="pos">+${tr(m.thu)}</td>`).join('')}</tr>
        <tr><td>Chi</td>${D.thang.map(m => `<td class="neg">−${tr(m.chi)}</td>`).join('')}</tr>
        <tr class="sum"><td>Cuối kỳ</td>${D.thang.map(m => `<td>${tr(m.cuoiKy)}</td>`).join('')}</tr></tbody></table>
      <p class="hint rp-pad">Tồn quỹ tối thiểu nên giữ ${tr(D.tonQuyToiThieu)}. Nếu T&T không trả, số dư hiện tại đủ trả lãi và lương khoảng ${D.soThangChiuDuoc} tháng.</p></section>`;
    html += `<section class="card rp"><h3 class="rp-h">Công nợ</h3>
      <div class="rp-sub">Phải thu tiền thuê xe T&T</div>
      ${N.hoaDon.map(h => `<div class="inc-row"><div class="inc-main"><b>${esc(/^\d/.test(h.so) ? 'HĐ ' + h.so : h.so)}</b><small>${esc(h.xe)} · hạn ${esc(dm(h.han))}</small></div>
        <div class="inc-right"><b>${vnd(h.conLai)}</b>${!h.conLai ? '<span class="tag done">Đã thu</span>' : h.han && h.han < isoOf(today()) ? '<span class="tag late">Quá hạn</span>' : '<span class="tag">Chưa đến hạn</span>'}</div></div>`).join('')}
      ${N.phaiThu && N.phaiThu.laiPhat ? `<div class="kv"><span>Lãi phạt chậm trả tính đến hôm nay</span><b>${vnd(N.phaiThu.laiPhat)}</b></div>` : ''}
      <div class="rp-sub">Phải trả</div>
      <div class="kv"><span>Gốc vay bà Nga (đáo hạn 17/09/2029)</span><b>${vnd(N.vayGoc)}</b></div>
      <div class="kv"><span>Lãi vay dồn tích chưa đến kỳ trả</span><b>${vnd(N.laiDonTich)}</b></div>
      ${N.laiQuaHan ? `<div class="kv"><span>Lãi vay quá hạn</span><b class="neg">${vnd(N.laiQuaHan)}</b></div>` : ''}
      <div class="kv"><span>Nợ Chủ tịch trên sổ kế toán</span><b>${vnd(N.chuTichSoKeToan)}</b></div>
      <div class="kv"><span>Chủ tịch đã bỏ ra (sổ quản trị, chưa hoàn)</span><b>${vnd(N.chuTichQuanTri)}</b></div></section>`;
    const NAMES = { viec: 'Việc', thu: 'Thu tiền', chi: 'Chi tiền', phaply: 'Pháp lý, thuế', xe: 'Giấy tờ xe', hd: 'Hợp đồng' };
    html += `<section class="card rp"><h3 class="rp-h">Hạn các loại</h3>
      <table class="tbl"><thead><tr><th>Loại</th><th>Quá hạn</th><th>30 ngày tới</th></tr></thead><tbody>
      ${Object.keys(NAMES).filter(k => H.nhom[k]).map(k => `<tr><td><i class="dot d-${k}"></i> ${NAMES[k]}</td><td class="${H.nhom[k].quaHan ? 'neg' : ''}">${H.nhom[k].quaHan}</td><td>${H.nhom[k].trong30}</td></tr>`).join('')}
      </tbody></table>
      ${H.quaHan.slice(0, 8).map(e => evRow(e, true)).join('')}
      <button class="btn-link" data-go="lich">Xem đầy đủ trên Lịch</button></section>`;
    const pb = x => x.thueThang ? x.chiPhi / x.thueThang : 1e12; const xe = d.xe.slice().sort((a, b) => pb(a) - pb(b));
    html += `<section class="card rp"><h3 class="rp-h">Hoàn vốn theo xe</h3><p class="hint rp-pad">Tổng chi phí VND Capital đã bỏ vào từng xe chia cho tiền thuê mỗi tháng (chưa VAT).</p>
      <table class="tbl xe"><thead><tr><th>Xe</th><th>Đã bỏ vào</th><th>Thuê/tháng</th><th>Hoàn vốn</th></tr></thead><tbody>
      ${xe.map(x => `<tr><td><b>${esc(x.bks)}</b><small>${esc(x.loai)}</small></td><td>${tr(x.chiPhi)}</td><td>${x.thueThang ? tr(x.thueThang) : '<span class="neg">Chưa cho thuê</span>'}</td><td>${x.thueThang ? Math.round(x.chiPhi / x.thueThang) + ' tháng' : '—'}</td></tr>`).join('')}
      </tbody></table></section>
      <p class="hint rp-foot">Số liệu lấy trực tiếp từ sheet Quản lý VND Capital và Sổ kế toán, lúc ${esc(String(d.capNhat).slice(11, 16))}. Bấm nút tải lại ở trên để cập nhật.</p>`;
    $('#rep').innerHTML = html;
  }
  $('#rep').addEventListener('click', e => {
    if (e.target.closest('[data-go="lich"]')) return $('[data-tab="lich"]').click();
    const b = e.target.closest('[data-ma]'); if (b) openTask(b.dataset.ma);
  });

  // ---------------- Bảng tin việc ----------------
  async function loadTasks(spin) {
    if (!S.tasks.length) $('#feed').innerHTML = '<div class="card skel"></div><div class="card skel"></div><div class="card skel"></div>';
    syncing(true);
    try { S.tasks = await api('listTasks'); render(); cSave('boot', { me: S.me, tasks: S.tasks }); if (spin) toast('Đã cập nhật'); }
    catch (e) { if (!S.tasks.length) { $('#feed').innerHTML = ''; $('#empty').hidden = false; $('#empty').textContent = 'Không tải được việc. ' + e.message; } else toast('Chưa cập nhật được: ' + e.message); }
    finally { syncing(false); }
  }

  function render() {
    const mine = S.tasks.filter(t => S.person === 'all' || t.giaoCho === S.person);
    const open = mine.filter(t => !t.ngayXong);
    const n = k => open.filter(t => state(t) === k).length;
    const nCho = open.filter(t => t.choToi).length;
    const stats = (nCho ? [['cho', nCho, 'Chờ bạn phản hồi']] : []).concat([['late', n('late'), 'Quá hạn'], ['soon', n('soon'), 'Sắp đến hạn'], ['open', open.length, 'Đang làm']]);
    if (n('wait')) stats.push(['wait', n('wait'), 'Chờ kiểm tra']);
    $('#stats').innerHTML = stats.map(([k, v, l]) => `<button class="stat s-${k}" data-f="${k}" aria-pressed="${S.filter === k && k !== 'open'}"><b>${v}</b><span>${l}</span></button>`).join('');

    let chips = [];
    if (isAdmin()) {
      const ppl = [...new Set(S.tasks.filter(t => !t.ngayXong).map(t => t.giaoCho))].sort((a, b) => (a === S.me.tenViec ? -1 : b === S.me.tenViec ? 1 : a.localeCompare(b)));
      chips = [['all', 'Tất cả'], ...ppl.map(p => [p, p === S.me.tenViec ? 'Việc của tôi' : p])]
        .map(([k, l]) => `<button class="chip" role="tab" data-p="${esc(k)}" aria-selected="${S.person === k && S.filter !== 'done'}">${esc(l)}</button>`);
      chips.push(`<button class="chip" role="tab" data-f="done" aria-selected="${S.filter === 'done'}">Đã xong</button>`);
    }
    $('#chips').innerHTML = chips.join(''); $('#chips').hidden = !chips.length;

    const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
    const q = norm(S.q.trim());
    let list = S.filter === 'done' ? mine.filter(t => t.ngayXong) : open;
    if (['late', 'soon', 'wait'].includes(S.filter)) list = list.filter(t => state(t) === S.filter);
    if (S.filter === 'cho') list = list.filter(t => t.choToi);
    if (q) list = list.filter(t => norm(t.ma + ' ' + t.viec + ' ' + t.giaoCho).includes(q));
    const rank = { late: 0, soon: 1, wait: 2, open: 3, done: 4 };
    list.sort((a, b) => rank[state(a)] - rank[state(b)] || (a.han || '9').localeCompare(b.han || '9'));

    $('#feed').innerHTML = list.map(t => {
      const st = state(t); const [cls, label] = TAG[st];
      return `<article class="card">
        <button class="post" data-ma="${esc(t.ma)}" aria-label="Mở việc ${esc(t.ma)}">
          <div class="post-head">
            <span class="avatar ${avClass(t.giaoCho)}">${esc(initials(t.giaoCho))}</span>
            <div class="post-who"><b>${esc(displayName(t.giaoCho))}</b><small>${t.mucDo ? esc(t.mucDo) + ' · ' : ''}<span class="${st === 'late' ? 'due-late' : st === 'soon' ? 'due-soon' : ''}">${esc(due(t))}</span></small></div>
            <span class="plate">${esc(t.ma)}</span>
          </div>
          <p class="post-text">${esc(t.viec)}</p>
          <div class="post-meta"><span class="tag ${cls}">${label}${st === 'wait' ? ' · ' + nextCheck().split(' (')[0].replace(' sáng', '') : ''}</span>${t.choToi ? '<span class="tag cho">Chờ bạn phản hồi</span>' : ''}<span>${t.soTraLoi ? t.soTraLoi + ' trao đổi' : 'Chưa có trao đổi'}</span></div>
        </button>
        <div class="post-actions">
          <button data-ma="${esc(t.ma)}" data-go="reply">${icon('chat')}Trả lời</button>
          <button data-ma="${esc(t.ma)}" data-go="cam">${icon('camera')}Gửi giấy tờ</button>
        </div>
      </article>`;
    }).join('');
    $('#empty').hidden = list.length > 0;
    $('#empty').textContent = S.q ? 'Không có việc khớp "' + S.q + '".' : S.filter === 'done' ? 'Chưa có việc đã xong.' : S.filter === 'cho' ? 'Không còn việc nào chờ bạn phản hồi.' : 'Không còn việc nào ở mục này.';
    renderPushCard();
  }
  $('#stats').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; S.filter = S.filter === b.dataset.f ? 'open' : b.dataset.f; render(); });
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    if (b.dataset.f) S.filter = S.filter === 'done' ? 'open' : 'done';
    else { S.person = b.dataset.p; if (S.filter === 'done') S.filter = 'open'; }
    render();
  });
  $('#q').addEventListener('input', e => { S.q = e.target.value; render(); });
  $('#feed').addEventListener('click', e => {
    const b = e.target.closest('[data-ma]'); if (!b) return;
    openTask(b.dataset.ma, b.dataset.go);
  });

  // ---------------- Chi tiết việc ----------------
  async function openTask(ma, go) {
    history.pushState({ s: 'task' }, '');
    $('#scr-task').hidden = false;
    $('#t-plate').textContent = ma; $('#t-status').textContent = ''; $('#t-status').className = 'tag';
    resetComposer();
    const cached = S.tasks.find(t => t.ma === ma);
    const saved = cLoad('t_' + ma);
    if (saved) { S.current = Object.assign({}, saved, cached || {}, { lichSu: saved.lichSu }); renderTask(); }
    else if (cached) { S.current = Object.assign({}, cached, { lichSu: null }); renderTask(); }
    else { S.current = null; $('#t-body').innerHTML = '<div class="card skel"></div>'; }
    if (go === 'reply') setTimeout(() => $('#reply-text').focus(), 50);
    if (go === 'cam') openCam();
    refreshTask(ma, !saved && !cached);
  }
  // Tải bản mới của việc ngầm; giữ các tin đang gửi trên máy
  async function refreshTask(ma, showErr) {
    try {
      const d = await api('getTask', { ma }); cSave('t_' + ma, d);
      if (S.current && S.current.ma !== ma) return;
      const pend = ((S.current && S.current.lichSu) || []).filter(m => m._p);
      d.lichSu = (d.lichSu || []).concat(pend.filter(m => m._p !== 'sent'));
      S.current = d; renderTask();
    } catch (e) { if (showErr && !S.current) $('#t-body').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  function renderTask() {
    const t = S.current; const st = state(t); const [cls, label] = TAG[st];
    $('#t-status').textContent = label; $('#t-status').className = 'tag ' + cls;
    const canDone = !t.ngayXong && !t.baoXong && t.giaoCho === S.me.tenViec;
    const when = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' lúc ' + s.slice(11, 16) : '';
    $('#t-body').innerHTML = `<div class="page-inner">
      <section class="card detail">
        <div class="post-head">
          <span class="avatar ${avClass(t.giaoCho)}">${esc(initials(t.giaoCho))}</span>
          <div class="post-who"><b>${esc(displayName(t.giaoCho))}</b><small>Giao ngày ${esc(dm(t.ngayGiao))}${t.phong ? ' · ' + esc(t.phong) : ''}</small></div>
        </div>
        <p class="detail-text">${esc(t.viec)}</p>
        <div class="facts">
          <div class="fact"><small>Hạn</small><b class="${st === 'late' ? 'due-late' : st === 'soon' ? 'due-soon' : ''}">${esc(dm(t.han))} · ${esc(due(t))}</b></div>
          <div class="fact"><small>Mức độ</small><b>${esc(t.mucDo || '—')}</b></div>
        </div>
        ${t.canCu ? `<div class="note navy"><small>Vì sao / căn cứ</small>${esc(t.canCu)}</div>` : ''}
        ${t.traLoi ? `<div class="note navy"><small>Kết quả đã ghi</small>${esc(t.traLoi)}</div>` : ''}
        ${t.tlx ? `<div class="note"><small>Trợ Lý X xử lý</small>${esc(t.tlx)}</div>` : ''}
        ${t.baoXong ? `<div class="note navy"><small>Tiến độ</small>${esc(t.baoXong)}${!t.ngayXong && /chờ Trợ Lý X kiểm/.test(t.baoXong) ? `<br><b>Trợ Lý X kiểm và trả lời lúc ${nextCheck()}</b>` : ''}</div>` : ''}
        ${canDone ? `<button type="button" class="btn-done" id="btn-done">${icon('check')}Báo đã làm xong</button>` : ''}
      </section>
      <section class="card comments">
        <div class="comments-title">Trao đổi${t.lichSu ? ' (' + t.lichSu.length + ')' : ''}</div>
        ${t.lichSu === null ? '<p class="hint" style="padding:0 4px 8px">Đang tải trao đổi…</p>' : ''}
        ${(t.lichSu || []).map(m => `
          <div class="cmt ${m.nguoi === S.me.tenViec ? 'me' : ''}">
            <span class="avatar xs ${avClass(m.nguoi)}">${esc(initials(m.nguoi))}</span>
            <div class="cmt-main">
              <div class="bubble"><b>${esc(m.nguoi)}</b><p>${esc(m.noiDung)}</p>
                ${m.tep && m.tep.length ? `<div class="files">${m.tep.map(f => `<a class="file" href="${esc(f.url)}" target="_blank" rel="noopener">${icon('clip')}${esc(f.ten)}</a>`).join('')}</div>` : ''}
              </div>
              <div class="cmt-sub"><span>${m._p === 'sending' ? 'Đang gửi…' : m._p === 'fail' ? '<span class="due-late">Chưa gửi được</span>' : esc(when(m.thoiGian))}</span>${m.loai === 'Hỏi Trợ Lý X' ? '<span class="ask">Hỏi Trợ Lý X</span>' : ''}${m._p === 'fail' ? `<button type="button" class="link-btn" data-retry="${esc(m._id)}">Gửi lại</button>` : ''}</div>
            </div>
          </div>`).join('') || (t.lichSu === null ? '' : '<p class="hint" style="padding:0 4px 8px">Chưa có trao đổi. Viết trả lời hoặc gửi giấy tờ ở ô bên dưới.</p>')}
      </section></div>`;
    const bd = $('#btn-done');
    if (bd) bd.onclick = async () => {
      if (!confirm('Báo việc ' + t.ma + ' đã làm xong? Trợ Lý X kiểm tra rồi đóng việc.')) return;
      const n = new Date(), hm = String(n.getDate()).padStart(2, '0') + '/' + String(n.getMonth() + 1).padStart(2, '0') + ' ' + String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
      const tam = 'Đã làm – chờ Trợ Lý X kiểm (' + hm + ' ' + S.me.tenViec + ')';
      const li = S.tasks.find(x => x.ma === t.ma);
      t.baoXong = tam; if (li) li.baoXong = tam; renderTask(); render(); toast('Đã báo làm xong ' + t.ma);
      api('markDone', { ma: t.ma }).then(r => { t.baoXong = r.baoXong; if (li) li.baoXong = r.baoXong; cSave('boot', { me: S.me, tasks: S.tasks }); if (S.current === t) renderTask(); })
        .catch(e => { if (/đã được đóng/.test(e.message)) return; t.baoXong = ''; if (li) li.baoXong = ''; if (S.current === t) renderTask(); render(); toast('Chưa báo xong được ' + t.ma + ': ' + e.message); });
    };
  }

  // ---------------- Ô trả lời ----------------
  const ta = $('#reply-text');
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; });
  function resetComposer() {
    S.attach = []; ta.value = ''; ta.style.height = 'auto'; renderAttach();
    $('#progress').hidden = true; $('#btn-send').disabled = false;
    $$('#composer input[name=loai]')[0].checked = true;
  }
  $('#btn-plus').onclick = () => { history.pushState({ s: 'menu' }, ''); $('#plus-menu').hidden = false; };
  $('#btn-cam-quick').onclick = () => openCam();
  $('#plus-menu').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b && e.target !== $('#plus-menu')) return;
    const act = b && b.dataset.act;
    history.back();
    if (act === 'photos') $('#in-photos').click();
    if (act === 'files') $('#in-files').click();
    if (act === 'camera') setTimeout(openCam, 120);
  });
  ['#in-photos', '#in-files', '#in-capture'].forEach(s => $(s).onchange = e => { addFiles(e.target.files); e.target.value = ''; });

  function addFiles(list) {
    [...list].forEach(f => { const img = (f.type || '').startsWith('image/'); S.attach.push({ file: f, name: f.name || 'anh.jpg', type: f.type, isImg: img, url: img ? URL.createObjectURL(f) : null }); });
    renderAttach();
  }
  function renderAttach() {
    const s = $('#attach-strip'); let n = 0;
    s.hidden = !S.attach.length;
    s.innerHTML = S.attach.map((a, i) => `<div class="att">${a.isImg ? `<img src="${a.url}" alt=""><span class="n">${++n}</span>` : `${icon('file')}<span>${esc(a.name.slice(0, 14))}</span>`}<button type="button" class="x" data-i="${i}" aria-label="Bỏ tệp">${icon('x')}</button></div>`).join('');
    $('#merge-row').hidden = S.attach.filter(a => a.isImg).length < 2;
  }
  $('#attach-strip').addEventListener('click', e => { const b = e.target.closest('.x'); if (!b) return; const [a] = S.attach.splice(+b.dataset.i, 1); if (a.url) URL.revokeObjectURL(a.url); renderAttach(); });

  // Máy ảnh chụp liên tục
  let stream = null; const shots = [];
  async function openCam() {
    if (!navigator.mediaDevices?.getUserMedia) return $('#in-capture').click();
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false }); }
    catch (e) { return $('#in-capture').click(); }
    shots.length = 0; $('#cam-strip').innerHTML = ''; $('#cam-count').textContent = '0 trang';
    $('#cam-video').srcObject = stream; $('#cam').hidden = false; history.pushState({ s: 'cam' }, '');
  }
  function closeCam() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('#cam').hidden = true; }
  $('#cam-shot').onclick = () => {
    const v = $('#cam-video'); if (!v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob(b => {
      shots.push(new File([b], 'trang-' + (shots.length + 1) + '.jpg', { type: 'image/jpeg' }));
      const im = new Image(); im.src = URL.createObjectURL(b); $('#cam-strip').appendChild(im);
      $('#cam-strip').scrollLeft = 1e6; $('#cam-count').textContent = shots.length + ' trang';
    }, 'image/jpeg', 0.9);
    if (navigator.vibrate) navigator.vibrate(25);
  };
  $('#cam-done').onclick = () => { addFiles(shots); shots.length = 0; history.back(); };
  $('#cam-cancel').onclick = () => { shots.length = 0; history.back(); };

  // Nén ảnh + gộp PDF
  function compress(file) {
    return new Promise(res => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res({ w: c.width, h: c.height, dataUrl: c.toDataURL('image/jpeg', 0.72) });
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }
  const b64 = d => d.split(',')[1];
  const fileB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(b64(r.result)); r.onerror = no; r.readAsDataURL(f); });
  async function buildUploads(ma, files, merge) {
    const imgs = files.filter(a => a.isImg), others = files.filter(a => !a.isImg), out = [];
    const stamp = new Date().toISOString().slice(0, 10);
    const comp = await Promise.all(imgs.map(a => compress(a.file)));   // nén song song
    if (merge && window.jspdf) {
      const { jsPDF } = window.jspdf; let pdf = null;
      comp.filter(Boolean).forEach(c => {
        const o = c.w > c.h ? 'l' : 'p';
        if (!pdf) pdf = new jsPDF({ orientation: o, unit: 'px', format: [c.w, c.h], compress: true }); else pdf.addPage([c.w, c.h], o);
        pdf.addImage(c.dataUrl, 'JPEG', 0, 0, c.w, c.h);
      });
      if (pdf) out.push({ ten: ma + '_' + stamp + '_' + imgs.length + 'trang.pdf', mime: 'application/pdf', base64: b64(pdf.output('datauristring')) });
    } else comp.forEach((c, i) => { if (c) out.push({ ten: ma + '_' + stamp + '_anh' + (i + 1) + '.jpg', mime: 'image/jpeg', base64: b64(c.dataUrl) }); });
    for (const a of others) {
      if (a.file.size > 25 * 1024 * 1024) throw new Error('Tệp "' + a.name + '" lớn hơn 25 MB');
      out.push({ ten: a.name, mime: a.type || 'application/octet-stream', base64: await fileB64(a.file) });
    }
    return out;
  }
  function progress(i, n, txt) { $('#progress').hidden = false; $('#progress-bar').style.width = Math.round(i / Math.max(n, 1) * 100) + '%'; $('#progress-txt').textContent = txt; }

  // Gửi ngầm: tin hiện ngay trên màn hình, app tự nén ảnh và gửi phía sau (gửi lần lượt để giữ đúng thứ tự)
  const OUT = []; let outBusy = false;
  $('#composer').addEventListener('submit', e => {
    e.preventDefault();
    const noiDung = ta.value.trim(), loai = $('#composer input[name=loai]:checked').value;
    if (!noiDung && !S.attach.length) { toast('Viết trả lời hoặc thêm ảnh, tệp trước khi gửi'); ta.focus(); return; }
    if (!S.current) { toast('Đang mở việc, thử lại sau 1 giây'); return; }
    const t = S.current, files = S.attach.slice(), merge = files.filter(a => a.isImg).length >= 2 && $('#merge-pdf').checked;
    const msg = { _id: 'm' + Date.now(), _p: 'sending', nguoi: S.me.tenViec, loai, thoiGian: '',
      noiDung: noiDung + (files.length ? (noiDung ? '\n' : '') + '[Kèm ' + (merge ? 1 + files.filter(a => !a.isImg).length : files.length) + ' tệp]' : ''),
      tep: files.map(a => ({ ten: a.name, url: a.url || '#' })) };
    t.lichSu = (t.lichSu || []).concat(msg);
    const li = S.tasks.find(x => x.ma === t.ma); if (li) { li.soTraLoi = (li.soTraLoi || 0) + 1; li.choToi = false; }
    S.attach = []; ta.value = ''; ta.style.height = 'auto'; renderAttach(); $$('#composer input[name=loai]')[0].checked = true;
    renderTask(); $('#t-body').scrollTop = 1e6; render();
    OUT.push({ ma: t.ma, noiDung, loai, files, merge, msg }); pump();
  });
  async function pump() {
    if (outBusy) return; outBusy = true;
    try {
      while (OUT.length) {
        const job = OUT[0];
        try {
          const tep = job.files.length ? await buildUploads(job.ma, job.files, job.merge) : [];
          try { await api('guiTraLoi', { ma: job.ma, noiDung: job.noiDung, loai: job.loai, tep }); }
          catch (x) {
            if (!/Không có chức năng/.test(x.message)) throw x;   // máy chủ cũ: gửi từng tệp rồi trả lời
            const ids = await Promise.all(tep.map(f => api('upload', { ma: job.ma, ...f }).then(r => r.id)));
            await api('reply', { ma: job.ma, noiDung: job.noiDung, loai: job.loai, tepIds: ids });
          }
          job.msg._p = 'sent'; OUT.shift();
          toast(tep.length ? 'Đã gửi kèm ' + tep.length + ' tệp' : 'Đã gửi');
          if (S.current && S.current.ma === job.ma) refreshTask(job.ma);
        } catch (err) {
          job.msg._p = 'fail'; job.msg._job = job; OUT.shift();
          toast('Chưa gửi được: ' + err.message);
          if (S.current && S.current.ma === job.ma) renderTask();
        }
      }
    } finally { outBusy = false; cSave('boot', { me: S.me, tasks: S.tasks }); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-retry]'); if (!b || !S.current) return;
    const m = (S.current.lichSu || []).find(x => x._id === b.dataset.retry); if (!m || !m._job) return;
    m._p = 'sending'; renderTask(); OUT.push(m._job); pump();
  });
  window.addEventListener('beforeunload', e => { if (OUT.length || outBusy) { e.preventDefault(); e.returnValue = ''; } });

  // ---------------- Giao việc mới ----------------
  $('#fab-new').onclick = () => {
    const f = $('#new-form'), L = S.me.luaChon;
    const opt = (a, ph) => (ph ? `<option value="">${ph}</option>` : '') + a.map(x => `<option>${esc(x)}</option>`).join('');
    f.giaoCho.innerHTML = opt(S.me.nguoi, 'Chọn người'); f.loai.innerHTML = opt(L.loai); f.mucDo.innerHTML = opt(L.mucDo); f.phong.innerHTML = opt(L.phong, 'Chọn phòng');
    f.mucDo.value = 'CAO';
    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    f.han.min = iso(today()); f.han.value = iso(new Date(today().getTime() + 3 * 864e5));
    f.viec.value = ''; f.canCu.value = ''; $('#new-err').textContent = ''; rule();
    history.pushState({ s: 'new' }, ''); $('#scr-new').hidden = false;
  };
  function rule() {   // nếu–thì: việc GẤP thì hạn tối đa 7 ngày (máy chủ kiểm tra lại)
    const f = $('#new-form');
    if (f.mucDo.value === 'GẤP') {
      const d = new Date(today().getTime() + 7 * 864e5); const max = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
      f.han.max = max; if (f.han.value > max) f.han.value = max; $('#new-hint').textContent = 'Việc GẤP: hạn tối đa 7 ngày kể từ hôm nay.';
    } else { f.han.removeAttribute('max'); $('#new-hint').textContent = ''; }
  }
  $('#new-form').addEventListener('change', rule);
  $('#new-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, d = Object.fromEntries(new FormData(f));
    const err = !d.giaoCho ? 'Chọn người được giao' : !d.phong ? 'Chọn phòng giao' : (d.viec || '').trim().length < 5 ? 'Ghi rõ việc cần làm' :
      !d.han ? 'Chọn hạn' : d.han < f.han.min ? 'Hạn không được trước hôm nay' : (f.han.max && d.han > f.han.max) ? 'Việc GẤP thì hạn tối đa 7 ngày' : '';
    if (err) { $('#new-err').textContent = err; return; }
    const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try { const r = await api('createTask', d); toast('Đã giao ' + r.ma + ' cho ' + d.giaoCho); history.back(); loadTasks(); }
    catch (x) { $('#new-err').textContent = x.message; } finally { btn.disabled = false; }
  });

  let tt;
  function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 2800); }



  // ---------------- Tài khoản / Đăng xuất ----------------
  $('#me-avatar').onclick = () => {
    if (!S.me) return;
    $('#acct-av').textContent = initials(S.me.tenViec); $('#acct-av').className = 'avatar ' + avClass(S.me.tenViec);
    $('#acct-name').textContent = S.me.ten || S.me.tenViec; $('#acct-mail').textContent = /^fb:/.test(S.me.email) ? 'Đăng nhập bằng Facebook' : S.me.email;
    $('#acct-role').textContent = 'Vai trò: ' + S.me.vaiTro;
    $('#acct-duyet').hidden = !isAdmin(); $('#acct-duyet-n').textContent = S.me.choDuyet ? '(' + S.me.choDuyet + ')' : '';
    history.pushState({ s: 'acct' }, ''); $('#acct-menu').hidden = false;
  };
  $('#acct-menu').addEventListener('click', async e => {
    if (e.target.closest('[data-act="duyet"]')) { $('#acct-menu').hidden = true; history.replaceState({ s: 'duyet' }, ''); openDuyet(true); return; }
    const b = e.target.closest('[data-act="logout"],[data-act="logout-all"]');
    if (!b) { if (e.target === $('#acct-menu')) history.back(); return; }
    if (b.dataset.act === 'logout-all' && !confirm('Đăng xuất tài khoản này trên MỌI điện thoại, máy tính?')) return;
    b.disabled = true;
    try { if (isSess(S.token)) await api(b.dataset.act === 'logout-all' ? 'dangXuatMoiNoi' : 'dangXuat'); } catch (x) {}
    // Ngừng nhận thông báo của tài khoản này trên máy này
    try { if (window.firebase && firebase.apps.length) await firebase.messaging().deleteToken(); } catch (x) {}
    try { localStorage.removeItem('vnd_push'); } catch (x) {}
    try { if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect(); } catch (x) {}
    setTk(''); cClear(); S.me = null; S.tasks = []; S.filter = 'open'; S.person = 'all'; S.tab = 'viec';
    C2.data = null; C2.fresh = false; R.inc = null; R.rep = null; R.incFresh = R.repFresh = false; booted = false;
    $('#acct-menu').hidden = true; b.disabled = false;
    $$('main.tab').forEach(m => m.hidden = m.id !== 'tab-viec');
    $('#feed').innerHTML = ''; $('#gsi-btn').innerHTML = '';
    history.replaceState(null, '', location.pathname);
    showLogin('Đã đăng xuất.', 'in');
  });

  // ---------------- Duyệt tài khoản (chỉ Quản trị; máy chủ kiểm lại mọi điều kiện) ----------------
  // Nếu "Người mới": nhập Tên trong Giao việc (không trùng người có sẵn) + chọn Vai trò.
  // Nếu "Người đã có": chỉ chọn người; vai trò tự lấy đúng vai trò hiện tại của người đó, không chọn được vai trò khác.
  const D = { data: null };
  async function openDuyet(push) {
    if (!isAdmin()) return;
    if (push !== false && $('#scr-duyet').hidden) history.pushState({ s: 'duyet' }, '');
    $('#scr-duyet').hidden = false;
    const box = $('#duyet-list');
    if (!D.data) box.innerHTML = '<div class="card form-card"><p class="hint">Đang tải…</p></div>';
    try { D.data = await api('dsDangKy'); renderDuyet(); }
    catch (e) { box.innerHTML = `<div class="card form-card"><p class="err">${esc(e.message)}</p></div>`; }
  }
  const fmtTime = t => { const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/); return m ? `${m[3]}/${m[2]}${m[4] ? ' ' + m[4] + ':' + m[5] : ''}` : ''; };
  function renderDuyet() {
    const d = D.data, box = $('#duyet-list');
    S.me.choDuyet = d.ds.length; renderPushCard();
    if (!d.ds.length) { box.innerHTML = '<div class="card form-card"><p class="hint">Không còn tài khoản nào chờ duyệt.</p></div>'; return; }
    const optsNguoi = d.nguoi.map(p => `<option value="${esc(p.tenViec)}" data-vt="${esc(p.vaiTro)}">${esc(p.tenViec)} (${esc(p.vaiTro)})</option>`).join('');
    const optsVt = d.vaiTro.map(v => `<option value="${esc(v)}"${v === 'Nhân viên' ? ' selected' : ''}>${esc(v)}</option>`).join('');
    box.innerHTML = d.ds.map((r, i) => `
      <form class="card form-card duyet" data-i="${i}" novalidate>
        <div class="duyet-head"><b>${esc(r.hoTen)}</b><small>${esc(r.cach)} · ${esc(fmtTime(r.thoiGian))}</small></div>
        <p class="hint">${r.email ? esc(r.email) : 'Không có email'}${r.sdt ? ' · ' + esc(r.sdt) : ''}</p>
        <div class="seg duyet-kieu" role="radiogroup" aria-label="Loại tài khoản">
          <label><input type="radio" name="kieu" value="moi" checked><span>Người mới</span></label>
          <label><input type="radio" name="kieu" value="cu"${d.nguoi.length ? '' : ' disabled'}><span>Người đã có</span></label>
        </div>
        <div class="k-moi">
          <label class="field"><span>Tên trong Giao việc</span><input name="tenViec" maxlength="40" value="${esc(r.hoTen)}"></label>
          <label class="field"><span>Vai trò</span><select name="vaiTro">${optsVt}</select></label>
        </div>
        <div class="k-cu" hidden>
          <label class="field"><span>Thêm cách đăng nhập cho người</span><select name="nguoi"><option value="">Chọn người</option>${optsNguoi}</select></label>
          <p class="hint vt-cu"></p>
        </div>
        <p class="err" role="alert"></p>
        <div class="row2 duyet-btns"><button type="button" class="btn-ghost" data-act="tuchoi">Từ chối</button><button type="submit" class="btn-primary">Duyệt</button></div>
      </form>`).join('');
  }
  $('#duyet-list').addEventListener('change', e => {
    const f = e.target.closest('form.duyet'); if (!f) return;
    if (e.target.name === 'kieu') { const cu = e.target.value === 'cu'; f.querySelector('.k-moi').hidden = cu; f.querySelector('.k-cu').hidden = !cu; }
    if (e.target.name === 'nguoi') { const o = e.target.selectedOptions[0]; f.querySelector('.vt-cu').textContent = o && o.dataset.vt ? 'Vai trò giữ như hiện tại: ' + o.dataset.vt : ''; }
    f.querySelector('.err').textContent = '';
  });
  $('#duyet-list').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, r = D.data.ds[+f.dataset.i], err = f.querySelector('.err'), kieu = f.elements.kieu.value;
    const body = { id: r.id, kieu };
    if (kieu === 'moi') {
      body.tenViec = f.elements.tenViec.value.replace(/\s+/g, ' ').trim(); body.vaiTro = f.elements.vaiTro.value;
      if (body.tenViec.length < 2) { err.textContent = 'Nhập Tên trong Giao việc (ít nhất 2 ký tự)'; return f.elements.tenViec.focus(); }
      if (D.data.nguoi.some(p => p.tenViec.toLowerCase() === body.tenViec.toLowerCase())) { err.textContent = 'Đã có người tên này. Chọn "Người đã có" nếu đúng là người đó, hoặc đặt tên khác.'; return f.elements.tenViec.focus(); }
      if (!D.data.vaiTro.includes(body.vaiTro)) { err.textContent = 'Chọn vai trò'; return; }
      if (body.vaiTro === 'Quản trị' && !confirm('Cấp quyền Quản trị cho ' + r.hoTen + '? Người này sẽ xem được mọi việc, báo cáo và duyệt tài khoản.')) return;
    } else {
      body.tenViec = f.elements.nguoi.value;
      if (!body.tenViec) { err.textContent = 'Chọn người đã có'; return f.elements.nguoi.focus(); }
    }
    $$('button', f).forEach(b => b.disabled = true);
    try { const x = await api('duyetDangKy', body); toast('Đã duyệt ' + r.hoTen + ' → ' + x.tenViec + ' (' + x.vaiTro + ')'); D.data = null; openDuyet(false); boot(); }
    catch (x) { err.textContent = x.message; $$('button', f).forEach(b => b.disabled = false); }
  });
  $('#duyet-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-act="tuchoi"]'); if (!b) return;
    const f = b.closest('form.duyet'), r = D.data.ds[+f.dataset.i];
    if (!confirm('Từ chối đăng ký của ' + r.hoTen + '? Người này sẽ không vào được app.')) return;
    $$('button', f).forEach(x => x.disabled = true);
    try { await api('tuChoiDangKy', { id: r.id }); toast('Đã từ chối ' + r.hoTen); D.data = null; openDuyet(false); }
    catch (x) { f.querySelector('.err').textContent = x.message; $$('button', f).forEach(x => x.disabled = false); }
  });
  document.addEventListener('click', e => { if (e.target.closest('#btn-open-duyet')) openDuyet(); });

  // ---------------- Thông báo bật lên (Firebase Cloud Messaging) ----------------
  const FB = CFG.FIREBASE || null;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushOK = () => FB && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  let pushBusy = false;
  function loadScript(src) { return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); }
  async function fbMessaging() {
    if (!window.firebase) {
      await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
      await loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
    }
    if (!firebase.apps.length) firebase.initializeApp(FB.config);
    return firebase.messaging();
  }
  async function registerPush(ask) {
    if (!pushOK() || pushBusy) return false;
    if (Notification.permission === 'denied') return false;
    if (Notification.permission !== 'granted') {
      if (!ask) return false;
      if (await Notification.requestPermission() !== 'granted') return false;
    }
    pushBusy = true;
    try {
      const reg = await navigator.serviceWorker.ready;
      const tok = await (await fbMessaging()).getToken({ vapidKey: FB.vapidKey, serviceWorkerRegistration: reg });
      if (!tok) return false;
      let last = null; try { last = localStorage.getItem('vnd_push'); } catch (e) {}
      if (ask || last !== tok + '|' + S.me.email) {
        await api('saveDevice', { fcmToken: tok });
        try { localStorage.setItem('vnd_push', tok + '|' + S.me.email); } catch (e) {}
      }
      return true;
    } catch (e) { if (ask) toast('Chưa bật được thông báo: ' + e.message); return false; }
    finally { pushBusy = false; renderPushCard(); }
  }
  function renderPushCard() {
    const box = $('#push-card'); if (!box) return;
    let html = '';
    if (FB && 'Notification' in window && Notification.permission === 'granted') html = '';
    else if (FB && isIOS && !standalone) html = `<div class="push-card">${icon('bell')}<div><b>Nhận thông báo việc trên iPhone</b><p>Mở bằng Safari, bấm nút Chia sẻ → <b>Thêm vào MH chính</b>, rồi mở app từ màn hình chính để bật thông báo.</p></div></div>`;
    else if (pushOK() && Notification.permission === 'denied') html = `<div class="push-card">${icon('bell')}<div><b>Thông báo đang bị chặn</b><p>Vào cài đặt trình duyệt, mục Thông báo, cho phép trang này rồi tải lại app.</p></div></div>`;
    else if (pushOK()) html = `<div class="push-card">${icon('bell')}<div><b>Bật thông báo trên máy này</b><p>Báo ngay khi có việc mới, có trả lời; 8:00 sáng nhắc việc chưa phản hồi.</p></div><button class="btn-primary sm" id="btn-push">Bật</button></div>`;
    if (isAdmin() && S.me.choDuyet > 0) html = `<div class="push-card">${icon('check')}<div><b>${S.me.choDuyet} tài khoản chờ duyệt</b><p>Người mới đăng ký chưa xem được việc cho tới khi bạn duyệt.</p></div><button class="btn-primary sm" id="btn-open-duyet">Xem</button></div>` + html;
    box.innerHTML = html; box.hidden = !html;
  }
  document.addEventListener('click', async e => {
    if (!e.target.closest('#btn-push')) return;
    if (await registerPush(true)) toast('Đã bật thông báo trên máy này');
  });
  // Mở từ thông báo: ?ma=KT-25 hoặc ?f=cho
  function handleDeepLink() {
    const p = new URLSearchParams(location.search); const ma = p.get('ma'), f = p.get('f');
    if (!ma && !f) return;
    history.replaceState(null, '', location.pathname);
    if (f === 'cho') { S.filter = 'cho'; render(); }
    if (f === 'duyet' && isAdmin()) openDuyet();
    if (ma) openTask(ma);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.type === 'open') { const u = new URL(e.data.link, location.href); history.replaceState(null, '', u.search ? location.pathname + u.search : location.pathname); handleDeepLink(); loadTasks(); }
  });

  if ('serviceWorker' in navigator && CFG.API_URL !== 'MOCK') {
    // Có bản app mới: nếu vừa mở app (chưa thao tác) thì tải lại ngay để dùng bản mới
    const t0 = Date.now(); let touched = false; addEventListener('pointerdown', () => touched = true, { once: true });
    const hadCtrl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadCtrl) return;
      if (!touched && Date.now() - t0 < 20000) location.reload(); else toast('Đã có bản mới, mở lại app để dùng');
    });
    navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  }
  // Khởi động: có dữ liệu lần trước thì hiện ngay (dưới 1 giây), rồi cập nhật ngầm
  (async () => {
    if (fbReturn()) return;
    const tk = getTk();
    let cache = null; try { const o = JSON.parse(localStorage.getItem('vnd_c_boot') || 'null'); cache = o && o.v; } catch (e) {}
    if (tk && cache && cache.me) {
      S.token = tk; showMain(cache.me); S.tasks = cache.tasks || []; render(); handleDeepLink(); booted = true;
      if (!tokenOk(tk)) { syncing(true); const ok = await silentAuth(); syncing(false); if (!ok) return showLogin('Phiên đăng nhập đã hết hạn, mời đăng nhập lại.'); }
      boot();
    } else if (tk && tokenOk(tk)) { S.token = tk; boot(); }
    else showLogin();
  })();
  // Tự cập nhật khi mở lại app sau một lúc
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !S.me) return;
    if (!tokenOk(S.token || '')) { if (!(await silentAuth())) return; }
    if (S.tab === 'lich') C2.fresh = false; if (S.tab === 'thunhap') R.incFresh = false; if (S.tab === 'baocao') R.repFresh = false;
    ({ lich: () => loadCal(), thunhap: () => loadInc(), baocao: () => loadRep() }[S.tab] || (() => loadTasks()))();
  });
})();
