(function () {
'use strict';

var app = document.getElementById('app');
var S = { user: null, rules: null, places: [], tab: 'dash', emps: [], version: '', filt: { q: '', wp: '', st: '' } };

/* ---------- Yardımcılar ---------- */
function h(tag, props) {
  var e = document.createElement(tag), p = props || {};
  Object.keys(p).forEach(function (k) {
    var v = p[k];
    if (k === 'class') e.className = v;
    else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  });
  for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
  return e;
}
function add(e, c) {
  if (c == null || c === false) return;
  if (Array.isArray(c)) c.forEach(function (x) { add(e, x); });
  else e.append(c.nodeType ? c : document.createTextNode(c));
}
function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
function norm(s) { return String(s || '').trim().replace(/\s+/g, ' '); }
function fmt(iso) {
  try { return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }); }
  catch (e) { return iso || ''; }
}
var toastT;
function toast(t) {
  var el = document.getElementById('toast');
  el.textContent = t; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove('show'); }, 2800);
}
function genPassword() {
  var A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', out = '';
  var a = new Uint32Array(10); crypto.getRandomValues(a);
  for (var i = 0; i < a.length; i++) out += A[a[i] % A.length];
  return out;
}
function status(u) { return API.ackStatus(u, S.version); }
var STATUS_LABEL = { ok: 'Bugün onayladı', old: 'Süresi doldu', none: 'Hiç onaylamadı' };
function pill(st) { return h('span', { class: 'pill ' + st }, STATUS_LABEL[st]); }
function errBox(msg) { return h('div', { class: 'err', role: 'alert' }, msg); }
function field(id, label, input, hint) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}
function logo(cls) { // 'nav': lacivert başlık bandı için beyaz yazılı logo
  return h('div', { class: 'logo-badge' + (cls ? ' ' + cls : '') }, h('img', { src: cls === 'nav' ? 'logo-beyaz.png' : 'logo.png', alt: 'WOVATEK MÜHENDİSLİK' }));
}
function messageCard(title, sub, extra) {
  clear(app);
  app.append(h('div', { class: 'card auth' }, h('div', { class: 'auth-logo' }, logo()), h('h2', {}, title), h('p', { class: 'sub' }, sub), extra));
}

/* ---------- Giriş ve başlangıç ---------- */
function showConfigNeeded() {
  messageCard('Kurulum tamamlanmamış', 'public/config.js dosyasındaki Supabase adresini, anahtarını ve giriş alan adını kendi bilgilerinizle doldurun. Adımlar README.md dosyasındadır.');
}
function showFatal(msg) {
  messageCard('Uygulama başlatılamadı', msg, h('button', { class: 'btn', type: 'button', onclick: function () { location.reload(); } }, 'Yeniden dene'));
}
function showProfileMissing() {
  messageCard('Profil bulunamadı',
    'Hesabınız var ancak profil kaydı oluşmamış. supabase/schema.sql dosyası, hesaplar oluşturulmadan önce çalıştırılmalıdır. Yöneticiye başvurun.',
    h('button', { class: 'btn ghost', type: 'button', onclick: logout }, 'Çıkış'));
}
function showLogin(msg) {
  var user = h('input', { type: 'text', id: 'l-user', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
  var pw = h('input', { type: 'password', id: 'l-pw', autocomplete: 'current-password' });
  var err = h('div'); if (msg) err.append(errBox(msg));
  var btn = h('button', { class: 'btn', type: 'submit' }, 'Giriş');
  var form = h('form', {
    onsubmit: function (e) {
      e.preventDefault(); clear(err); btn.disabled = true;
      API.login(user.value, pw.value).then(loadUser)
        .catch(function (x) { err.append(errBox(x.message)); })
        .then(function () { btn.disabled = false; });
    }
  }, field('l-user', 'Kullanıcı adı', user), field('l-pw', 'Şifre', pw), btn, err);
  messageCard('İSG Onay Kaydı', 'Yöneticinizin verdiği kullanıcı adı ve şifre ile giriş yapın.', form);
  user.focus();
}
function loadUser() {
  return API.me().then(function (u) {
    if (!u) return showProfileMissing();
    S.user = u;
    return fetch('rules.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('Kurallar dosyası okunamadı.');
      return r.json();
    }).then(function (r) {
      S.rules = r; S.version = r.version;
      return API.listWorkplaces().then(function (l) { S.places = l; }, function () { S.places = []; });
    }).then(function () {
      S.tab = u.role === 'admin' ? 'dash' : 'me';
      shell();
    });
  });
}
function logout() {
  API.logout().then(function () { S.user = null; showLogin(); });
}

/* ---------- Genel çerçeve ---------- */
function shell() {
  clear(app);
  var isAdmin = S.user.role === 'admin';
  var content = h('main', { id: 'content' });
  app.append(
    h('header', { class: 'top noprint' },
      h('div', { class: 'brand' }, logo('nav'),
        S.tab === 'stok' ? h('div', {}, h('h1', {}, 'Depo Stok Takip'), h('p', {}, 'Depodan alınan ve depoya gelen malzemeyi kaydedin'))
          : h('div', {}, h('h1', {}, 'İSG Onay Kaydı'), h('p', {}, 'İş sağlığı ve güvenliği kurallarını okuyup onaylayın'))),
      h('div', { class: 'who' }, h('span', {}, h('b', {}, S.user.name)),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: logout }, 'Çıkış'))));
  if (isAdmin && S.user.isOwner && S.tab === 'me') S.tab = 'dash';
  var hasStok = !!window.StokUI;
  if (!isAdmin && !(S.tab === 'stok' && hasStok)) S.tab = 'me';
  var tabDefs = isAdmin
    ? [['dash', 'Takip Paneli'], ['add', 'Çalışanlar'], ['daily', 'Günlük Rapor'], ['remind', 'Hatırlatma'], ['wp', 'Çalışma Yerleri'], ['stok', 'Depo Stok'], ['me', 'Onayım']].filter(function (t) { return t[0] === 'add' ? S.user.isOwner : t[0] === 'me' ? !S.user.isOwner : t[0] === 'stok' ? hasStok : true; })
    : (hasStok ? [['me', 'Onayım'], ['stok', 'Depo Stok']] : []);
  if (tabDefs.length) {
    var tabs = h('div', { class: 'tabs noprint', role: 'tablist' });
    tabDefs.forEach(function (t) {
      tabs.append(h('button', {
        role: 'tab', 'aria-selected': String(S.tab === t[0]),
        onclick: function () { S.tab = t[0]; shell(); }
      }, t[1]));
    });
    app.append(tabs);
  }
  app.append(content);
  if (S.tab === 'stok' && hasStok) window.StokUI.render(content, { user: S.user, toast: toast });
  else if (S.tab === 'dash') renderDash(content);
  else if (S.tab === 'add' && S.user.isOwner) renderAdd(content);
  else if (S.tab === 'wp') renderPlaces(content);
  else if (S.tab === 'daily') renderDaily(content);
  else if (S.tab === 'remind') renderRemind(content);
  else renderMine(content);
}

/* ---------- Çalışanın onayı ---------- */
function renderMine(root) {
  var u = S.user, rules = S.rules;
  var statusEl = h('div', { class: 'status' });
  var OTHER = '__other';
  var wpIn = h('input', { type: 'text', id: 'f-wp', maxlength: '80', autocomplete: 'organization', placeholder: 'Çalışma yerinin adını yazın' });
  var wpSelect = h('select', { id: 'f-wpsel' }, h('option', { value: '' }, 'Seçiniz…'),
    S.places.map(function (p) { return h('option', { value: p.name }, p.name); }), h('option', { value: OTHER }, 'Diğer (listede yok)'));
  var wpIn_wrap = h('div', { class: 'field' }, h('label', { for: 'f-wp' }, 'Çalışma yeri adı'), wpIn);
  var hasList = S.places.length > 0;
  var KINDS = ['saha', 'ofis', 'depo'];
  var kindSel = h('select', { id: 'f-kind' }, h('option', { value: '' }, 'Seçiniz…'),
    KINDS.map(function (k) { return h('option', { value: k }, { saha: 'Saha / şantiye', ofis: 'Ofis', depo: 'Depo / ardiye' }[k]); }));
  var kindWrap = field('f-kind', 'Çalışma yeri türü', kindSel, 'Kurallar seçtiğiniz türe göre gösterilir.');
  function curKind() {
    if (hasList && wpSelect.value && wpSelect.value !== OTHER) {
      var p = S.places.filter(function (x) { return x.name === wpSelect.value; })[0];
      return p ? p.kind : '';
    }
    return kindSel.value;
  }
  function wpValue() { return norm(!hasList || wpSelect.value === OTHER ? wpIn.value : wpSelect.value); }
  function wpShow() { var o = !hasList || wpSelect.value === OTHER; wpIn_wrap.hidden = !o; kindWrap.hidden = !o; }
  if (u.ack) {
    var inList = S.places.some(function (p) { return p.name === u.ack.workplace; });
    if (hasList && inList) wpSelect.value = u.ack.workplace;
    else { wpIn.value = u.ack.workplace; if (hasList) wpSelect.value = OTHER; }
  }
  if (u.ack) { var kk = String(u.ack.version).split('|')[1]; if (kk) kindSel.value = kk; }
  wpShow();
  var meter = h('i');
  var box = h('div', { class: 'rules', tabindex: '0', role: 'region', 'aria-label': 'İş sağlığı ve güvenliği kuralları' });
  var chk = h('input', { type: 'checkbox', id: 'f-agree', disabled: true });
  var agreeLbl = h('label', { for: 'f-agree' });
  var agree = h('div', { class: 'agree locked' }, chk, agreeLbl);
  var verEl = h('span', { class: 'ver' });
  var shownKind = null;
  function drawRules() {
    var k = curKind();
    if (k === shownKind) return;
    shownKind = k; read = false; chk.checked = false; chk.disabled = true; agree.classList.add('locked');
    hint.textContent = 'Onay kutusunu etkinleştirmek için kuralların sonuna kadar kaydırın.';
    clear(box); box.scrollTop = 0;
    if (!k) { box.append(h('p', { class: 'note' }, 'Önce çalışma yerinizi (ve türünü) seçin; o yere ait kurallar burada görünecek.')); verEl.textContent = ''; agreeLbl.textContent = ''; meter.style.width = '0'; return; }
    var prof = (rules.profiles && rules.profiles[k]) || {};
    var shown = 0;
    rules.sections.forEach(function (s) {
      if (s['for'] && s['for'].indexOf(k) < 0) return;
      var g = (s.groups && s.groups[k]) || s.group;
      if (g) box.append(h('h2', { class: 'grp' }, g));
      box.append(h('section', {}, h('h3', {}, s.title), h('ul', {}, s.items.map(function (x) { return h('li', {}, x); }))));
      shown++;
    });
    box.append(h('p', { class: 'note' }, prof.note || rules.note || ''));
    agreeLbl.textContent = prof.agreeText || rules.agreeText || 'Yukarıdaki kuralları okudum, anladım ve uymayı kabul ediyorum.';
    verEl.textContent = API.ruleLabel(rules.version + '|' + k);
    requestAnimationFrame(check);
  }
  var hint = h('p', { class: 'hint-line' }, 'Onay kutusunu etkinleştirmek için kuralların sonuna kadar kaydırın.');
  var errEl = h('div');
  var btn = h('button', { class: 'btn xl', type: 'button', disabled: true });
  var read = false;

  function paint() {
    var cur = API.ackStatus(u, S.version) === 'ok';
    statusEl.className = 'status' + (u.ack ? (cur ? ' ok' : ' old') : '');
    clear(statusEl);
    statusEl.append(h('span', { class: 'dot' }), h('div', {},
      h('strong', {}, u.ack ? (cur ? 'Bugünkü onayınız tamamlandı' : 'Bugünkü onayınız bekleniyor, her gün yenilenmelidir') : 'Henüz onay vermediniz'),
      h('span', {}, u.ack ? 'Çalışma yeri: ' + u.ack.workplace + ' · Son onay: ' + fmt(u.ack.at) : 'Çalışma yerinizi yazın, kuralları okuyun ve onaylayın. Onay her gün yenilenir.')));
    btn.textContent = u.ack ? 'Bugünkü onayı ver' : 'Onaylıyorum ve kaydet';
  }
  function sync() { btn.disabled = !(curKind() && read && chk.checked && wpValue().length >= 2); }
  function check() {
    var max = box.scrollHeight - box.clientHeight;
    meter.style.width = (max <= 8 ? 100 : Math.min(100, Math.round(box.scrollTop / max * 100))) + '%';
    if (!read && (max <= 8 || box.scrollTop >= max - 8)) {
      read = true; chk.disabled = false; agree.classList.remove('locked');
      hint.textContent = 'Teşekkürler. Artık onayınızı verebilirsiniz.';
    }
    sync();
  }
  box.addEventListener('scroll', check);
  wpIn.addEventListener('input', sync);
  kindSel.addEventListener('change', function () { drawRules(); sync(); });
  wpSelect.addEventListener('change', function () { wpShow(); drawRules(); if (wpSelect.value === OTHER) wpIn.focus(); sync(); });
  chk.addEventListener('change', sync);
  btn.addEventListener('click', function () {
    clear(errEl); btn.disabled = true;
    API.acknowledge(wpValue(), S.version + '|' + curKind())
      .then(function () { return API.me(); })
      .then(function (me) { if (me) { S.user = u = me; } chk.checked = false; paint(); toast('Onayınız kaydedildi'); })
      .catch(function (x) { errEl.append(errBox(x.message)); })
      .then(sync);
  });

  function tgCard() {
    var box = h('div', { class: 'card', hidden: true });
    var bot = (window.APP_CONFIG && window.APP_CONFIG.telegramBot) || (window.ISG_CONFIG && window.ISG_CONFIG.telegramBot) || '';
    function draw(linked) {
      clear(box);
      if (linked === null || !bot) { box.hidden = true; return; }
      box.hidden = false;
      box.append(h('h2', {}, 'Telegram Hatırlatması'));
      if (linked) {
        box.append(h('p', { class: 'sub' }, '✅ Telegram bağlı. Günlük onayı vermediğinizde bot size hatırlatma gönderir.'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { API.tgUnlink().then(function () { toast('Bağlantı kaldırıldı'); draw(false); }).catch(function (x) { toast(x.message); }); } }, 'Bağlantıyı kaldır'));
      } else {
        var out = h('div');
        box.append(h('p', { class: 'sub' }, 'Hatırlatmayı Telegram’dan ücretsiz almak için kod alın ve bota gönderin.'),
          h('button', { class: 'btn sm', type: 'button', onclick: function () {
            API.tgCode().then(function (c) {
              clear(out).append(h('p', {}, '1) ', h('a', { href: 'https://t.me/' + bot + '?start=' + c, target: '_blank', rel: 'noopener' }, 'Botu aç (@' + bot + ')'), ' ve «Başlat» düğmesine basın.'),
                h('p', {}, 'Olmazsa bota şunu yazın: ', h('b', { class: 'mono' }, '/start ' + c)),
                h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { API.tgStatus().then(function (l) { if (l) { toast('Bağlandı'); draw(true); } else toast('Henüz bağlanmadı'); }); } }, 'Bağlandı mı? Kontrol et'));
            }).catch(function (x) { clear(out).append(errBox(x.message)); });
          } }, 'Kod al'), out);
      }
    }
    API.tgStatus().then(draw, function () { box.hidden = true; });
    return box;
  }
  var pwCur = h('input', { type: 'password', id: 'p-cur', autocomplete: 'current-password' });
  var pwNew = h('input', { type: 'password', id: 'p-new', autocomplete: 'new-password' });
  var pwErr = h('div');
  var pwBtn = h('button', { class: 'btn ghost', type: 'button', onclick: function () {
    clear(pwErr);
    API.changePassword(u.username, pwCur.value, pwNew.value)
      .then(function () { pwCur.value = ''; pwNew.value = ''; toast('Şifre değiştirildi'); })
      .catch(function (x) { pwErr.append(errBox(x.message)); });
  } }, 'Şifreyi değiştir');

  root.append(h('div', { class: 'wrap' }, statusEl,
    h('div', { class: 'card' }, h('h2', {}, 'Çalışma Yeri'), h('p', { class: 'sub' }, 'Yönetici panelinde görünür.'),
      hasList ? field('f-wpsel', 'Çalışma yeriniz', wpSelect, 'Listede yoksa «Diğer» seçip adını yazın.') : null, wpIn_wrap, kindWrap),
    h('div', { class: 'card' },
      h('div', { class: 'rules-head' }, h('b', {}, 'İSG Kuralları ve Talimatlar'), verEl),
      h('div', { class: 'meter' }, meter), box, hint, agree, btn, errEl),
    tgCard(),
    h('div', { class: 'card' }, h('details', { class: 'pw' }, h('summary', {}, 'Şifreyi değiştir'),
      h('div', { class: 'row' }, field('p-cur', 'Mevcut şifre', pwCur), field('p-new', 'Yeni şifre', pwNew)),
      h('div', { class: 'hint-line' }, 'En az 8 karakter.'), pwBtn, pwErr))));
  drawRules(); paint();
  requestAnimationFrame(check);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(check);
}

/* ---------- Takip paneli ---------- */
function renderDash(root) {
  var stats = h('div', { class: 'stats' });
  var bars = h('div', { class: 'bars' });
  var q = h('input', { type: 'text', id: 'd-q', placeholder: 'Ad veya kullanıcı adı ara', 'aria-label': 'Ara', autocomplete: 'off' });
  var wpSel = h('select', { id: 'd-wp', 'aria-label': 'Çalışma yerine göre süz' });
  var stSel = h('select', { id: 'd-st', 'aria-label': 'Duruma göre süz' },
    h('option', { value: '' }, 'Tüm durumlar'), h('option', { value: 'pending' }, 'Bugün onaylamayanlar'), h('option', { value: 'ok' }, 'Bugün onayladı'), h('option', { value: 'old' }, 'Süresi doldu (bugün onaylamadı)'), h('option', { value: 'none' }, 'Hiç onaylamadı'));
  var tbody = h('tbody');
  var empty = h('div', { class: 'empty' });
  var result = h('div');
  var xlsxBtn = h('button', { class: 'btn ghost sm', type: 'button', onclick: exportXlsx }, 'Excel (.xlsx)');
  var pdfBtn = h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { window.open('report.html?auto=1&' + qs(), '_blank'); } }, 'PDF');
  q.value = S.filt.q; stSel.value = S.filt.st;

  function qs() {
    return 'q=' + encodeURIComponent(norm(S.filt.q)) + '&wp=' + encodeURIComponent(S.filt.wp) + '&st=' + encodeURIComponent(S.filt.st);
  }
  function exportXlsx() {
    xlsxBtn.disabled = true;
    API.history().then(function (hist) {
      XLSX.download(XLSX.build({ users: visible(), history: hist, version: S.version }), 'isg-onay-kayitlari.xlsx');
      toast('Excel dosyası hazırlandı');
    }).catch(function (x) { toast(x.message); }).then(function () { xlsxBtn.disabled = false; });
  }
  function groups() {
    var m = {};
    S.emps.forEach(function (u) {
      if (!u.ack) return;
      var k = norm(u.ack.workplace).toLowerCase();
      if (!m[k]) m[k] = { key: k, label: norm(u.ack.workplace), n: 0 };
      if (status(u) === 'ok') m[k].n++;
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.n - a.n; });
  }
  function visible() {
    var s = norm(S.filt.q).toLowerCase();
    return S.emps.filter(function (u) {
      if (S.filt.st && (S.filt.st === 'pending' ? status(u) === 'ok' : status(u) !== S.filt.st)) return false;
      if (S.filt.wp && (!u.ack || norm(u.ack.workplace).toLowerCase() !== S.filt.wp)) return false;
      return !s || (u.name + ' ' + u.username).toLowerCase().indexOf(s) > -1;
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'tr'); });
  }
  function drawStats() {
    var total = S.emps.length;
    var ok = S.emps.filter(function (u) { return status(u) === 'ok'; }).length;
    var old = S.emps.filter(function (u) { return status(u) === 'old'; }).length;
    function st(c, v, l) { return h('div', { class: 'stat ' + c }, h('b', {}, String(v)), h('span', {}, l)); }
    clear(stats).append(
      st('c1', total, 'Toplam çalışan'),
      st('c2', ok, 'Bugün onaylayan'),
      st('c3', total - ok, 'Bugün onaylamayan' + (old ? ' (' + old + ' kişinin onayı eski)' : '')),
      st('c4', groups().length, 'Çalışma yeri'));
  }
  function drawBars() {
    var g = groups(), max = g.reduce(function (a, x) { return Math.max(a, x.n); }, 1);
    clear(bars);
    if (!g.length) bars.append(h('div', { class: 'empty' }, 'Henüz kayıtlı onay yok.'));
    g.forEach(function (x) {
      var bar = h('button', { class: 'bar', type: 'button', 'aria-pressed': String(S.filt.wp === x.key), onclick: function () {
        S.filt.wp = S.filt.wp === x.key ? '' : x.key; wpSel.value = S.filt.wp; drawBars(); drawTable();
      } }, h('span', { class: 'nm' }, x.label), h('span', { class: 'track' }, h('i')), h('span', { class: 'n' }, String(x.n)));
      bar.querySelector('i').style.width = Math.round(x.n / max * 100) + '%';
      bars.append(bar);
    });
    var cur = S.filt.wp;
    clear(wpSel).append(h('option', { value: '' }, 'Tüm çalışma yerleri'));
    g.forEach(function (x) { wpSel.append(h('option', { value: x.key }, x.label)); });
    wpSel.value = cur;
  }
  function drawTable() {
    var v = visible(); clear(tbody);
    v.forEach(function (u) {
      var hbtn = h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { showHist(u); } }, 'Geçmiş');
      tbody.append(h('tr', {},
        h('td', {}, u.name, u.role === 'admin' ? h('span', { class: 'pill adm' }, 'Yönetici') : null, h('small', {}, u.username)),
        h('td', {}, u.ack ? u.ack.workplace : '—'),
        h('td', {}, pill(status(u))),
        h('td', { class: 'mono' }, u.ack ? fmt(u.ack.at) : '—'),
        h('td', { class: 'acts' }, hbtn)));
    });
    empty.hidden = v.length > 0;
    empty.textContent = S.emps.length > 0 ? 'Eşleşen sonuç yok.' : (S.user.isOwner ? 'Henüz çalışan yok. «Çalışanlar» sekmesinden ekleyin.' : 'Henüz çalışan yok.');
  }
  var histBox = h('div');
  function showHist(u) {
    clear(histBox).append(h('p', { class: 'sub' }, 'Geçmiş yükleniyor…'));
    API.history().then(function (all) {
      var rows = all.filter(function (x) { return x.user_id === u.id; }).slice(0, 100);
      var tb = h('tbody');
      rows.forEach(function (x) { tb.append(h('tr', {}, h('td', { class: 'mono' }, fmt(x.agreed_at)), h('td', {}, x.workplace), h('td', { class: 'mono' }, API.ruleLabel(x.version)))); });
      clear(histBox).append(h('div', { class: 'creds hist' },
        h('h3', {}, u.name + ' — onay geçmişi (' + rows.length + (rows.length === 100 ? '+' : '') + ')'),
        rows.length ? h('div', { class: 'tablebox' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Tarih'), h('th', {}, 'Çalışma Yeri'), h('th', {}, 'Sürüm'))), tb)) : h('p', {}, 'Bu çalışan henüz onay vermemiş.'),
        h('div', { class: 'acts' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { clear(histBox); } }, 'Kapat'))));
      histBox.scrollIntoView({ block: 'nearest' });
    }).catch(function (x) { clear(histBox).append(errBox(x.message)); });
  }
  function draw() { drawStats(); drawBars(); drawTable(); }
  function load() {
    return API.listEmployees().then(function (list) { S.emps = list.filter(function (u) { return !u.isOwner; }); draw(); })
      .catch(function (x) { clear(empty).append(x.message); empty.hidden = false; });
  }
  q.addEventListener('input', function () { S.filt.q = q.value; drawTable(); });
  wpSel.addEventListener('change', function () { S.filt.wp = wpSel.value; drawBars(); drawTable(); });
  stSel.addEventListener('change', function () { S.filt.st = stSel.value; drawTable(); });

  root.append(h('div', { class: 'wrap' }, stats,
    h('div', { class: 'card' }, h('h2', {}, 'Çalışma Yerine Göre Bugün Onaylayanlar'), h('p', { class: 'sub' }, 'Tabloyu filtrelemek için bir çalışma yerine tıklayın.'), bars),
    h('div', { class: 'card' }, h('h2', {}, 'Çalışanlar ve Onaylar'),
      h('p', { class: 'sub' }, 'Dışa aktarma, aşağıdaki arama ve süzgeçlere göre yapılır.'),
      h('div', { class: 'tools' }, q, wpSel, stSel, xlsxBtn, pdfBtn),
      h('div', { class: 'tablebox' }, h('table', {}, h('thead', {}, h('tr', {},
        h('th', {}, 'Çalışan'), h('th', {}, 'Çalışma Yeri'), h('th', {}, 'Durum'), h('th', {}, 'Onay Tarihi'), h('th', {}, 'İşlemler'))), tbody)),
      empty, result, histBox)));
  load();
}

/* ---------- Yeni giriş bilgileri (bir kez gösterilir) ---------- */
function credsBox(list, title) {
  var tb = h('tbody');
  list.forEach(function (c) { tb.append(h('tr', {}, h('td', {}, c.name), h('td', { class: 'mono' }, c.username), h('td', { class: 'mono' }, c.password))); });
  function asText() { return list.map(function (c) { return c.name + '\t' + c.username + '\t' + c.password; }).join('\n'); }
  function asCsv() {
    function q(s) { s = String(s); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
    return '﻿' + ['Ad Soyad,Kullanıcı Adı,Şifre'].concat(list.map(function (c) { return [c.name, c.username, c.password].map(q).join(','); })).join('\r\n');
  }
  return h('div', { class: 'creds' },
    h('h3', {}, title || 'Giriş bilgileri'),
    h('p', {}, 'Şifreler burada yalnızca bir kez gösterilir ve okunabilir biçimde saklanmaz. Şimdi kopyalayın veya indirin ve her çalışana teslim edin.'),
    h('div', { class: 'tablebox' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Ad Soyad'), h('th', {}, 'Kullanıcı adı'), h('th', {}, 'Şifre'))), tb)),
    h('div', { class: 'acts' },
      h('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        (navigator.clipboard ? navigator.clipboard.writeText(asText()) : Promise.reject()).then(function () { toast('Kopyalandı'); }, function () { toast('Kopyalanamadı, indirmeyi kullanın'); });
      } }, 'Kopyala'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        var a = h('a', { href: URL.createObjectURL(new Blob([asCsv()], { type: 'text/csv;charset=utf-8' })), download: 'giris-bilgileri.csv' });
        document.body.append(a); a.click(); a.remove();
      } }, 'CSV indir')));
}

/* ---------- Günlük rapor ---------- */
function renderDaily(root) {
  function today() { return API.dayKey(new Date().toISOString()); }
  function shift(k, n) { var d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function span(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5) + 1; }
  var from = h('input', { type: 'date', id: 'r-from', 'aria-label': 'Başlangıç' });
  var to = h('input', { type: 'date', id: 'r-to', 'aria-label': 'Bitiş' });
  from.value = to.value = today();
  var onlyMissing = h('input', { type: 'checkbox', id: 'r-miss' });
  var tbody = h('tbody'), thead = h('thead'), info = h('p', { class: 'sub' }), err = h('div');
  var emps = [], hist = [], rows = [];

  function compute() {
    var a = from.value, b = to.value;
    if (!a || !b) return;
    if (a > b) { var t = a; a = b; b = t; from.value = a; to.value = b; }
    var days = span(a, b), single = a === b;
    var byUser = {};
    hist.forEach(function (x) {
      var k = API.dayKey(x.agreed_at);
      if (k < a || k > b) return;
      var o = byUser[x.user_id] || (byUser[x.user_id] = { days: {}, last: null });
      o.days[k] = 1;
      if (!o.last || x.agreed_at > o.last.agreed_at) o.last = x;
    });
    rows = emps.map(function (u) {
      var o = byUser[u.id], n = o ? Object.keys(o.days).length : 0;
      return { u: u, n: n, last: o && o.last };
    }).filter(function (r) { return !onlyMissing.checked || (single ? r.n === 0 : r.n < days); })
      .sort(function (x, y) { return x.u.name.localeCompare(y.u.name, 'tr'); });
    var done = emps.filter(function (u) { return byUser[u.id]; }).length;
    clear(info).append(single
      ? a + ' tarihinde ' + done + ' / ' + emps.length + ' çalışan onay verdi, ' + (emps.length - done) + ' kişi vermedi.'
      : a + ' – ' + b + ' (' + days + ' gün): en az bir kez onay veren ' + done + ' / ' + emps.length + ' çalışan.');
    clear(thead).append(h('tr', {}, single
      ? [h('th', {}, 'Çalışan'), h('th', {}, 'Çalışma Yeri'), h('th', {}, 'Durum'), h('th', {}, 'Saat')]
      : [h('th', {}, 'Çalışan'), h('th', {}, 'Son Çalışma Yeri'), h('th', {}, 'Onaylanan Gün'), h('th', {}, 'Son Onay')]));
    clear(tbody);
    rows.forEach(function (r) {
      var l = r.last;
      tbody.append(h('tr', {}, h('td', {}, r.u.name, h('small', {}, r.u.username)), h('td', {}, l ? l.workplace : '—'),
        single ? h('td', {}, h('span', { class: 'pill ' + (r.n ? 'ok' : 'none') }, r.n ? 'Onayladı' : 'Onaylamadı')) : h('td', {}, r.n + ' / ' + days),
        h('td', { class: 'mono' }, l ? (single ? new Date(l.agreed_at).toLocaleTimeString('tr-TR', { timeStyle: 'short' }) : fmt(l.agreed_at)) : '—')));
    });
  }
  function csv() {
    function q(s) { s = String(s == null ? '' : s); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
    var single = from.value === to.value, days = span(from.value, to.value);
    var head = single ? ['Çalışan', 'Kullanıcı Adı', 'Çalışma Yeri', 'Durum', 'Saat'] : ['Çalışan', 'Kullanıcı Adı', 'Son Çalışma Yeri', 'Onaylanan Gün', 'Toplam Gün', 'Son Onay'];
    var lines = [head].concat(rows.map(function (r) {
      var l = r.last;
      return single
        ? [r.u.name, r.u.username, l ? l.workplace : '', r.n ? 'Onayladı' : 'Onaylamadı', l ? new Date(l.agreed_at).toLocaleTimeString('tr-TR', { timeStyle: 'short' }) : '']
        : [r.u.name, r.u.username, l ? l.workplace : '', r.n, days, l ? fmt(l.agreed_at) : ''];
    }));
    var a = h('a', { href: URL.createObjectURL(new Blob(['\uFEFF' + lines.map(function (l) { return l.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: 'gunluk-rapor-' + from.value + (single ? '' : '_' + to.value) + '.csv' });
    document.body.append(a); a.click(); a.remove();
  }
  [from, to, onlyMissing].forEach(function (el) { el.addEventListener('change', compute); });
  function setDay(k) { from.value = to.value = k; compute(); }

  root.append(h('div', { class: 'wrap' }, h('div', { class: 'card' },
    h('h2', {}, 'Günlük Rapor'),
    h('p', { class: 'sub noprint' }, 'Bir gün seçin: o gün kim onay verdi, kim vermedi. Aralık seçerseniz kişi başına onaylanan gün sayısı görünür.'),
    h('div', { class: 'tools noprint' },
      h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { setDay(shift(from.value, -1)); } }, '‹ Önceki gün'),
      from, to,
      h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { setDay(shift(from.value, 1)); } }, 'Sonraki gün ›'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { setDay(today()); } }, 'Bugün'),
      h('label', { class: 'chk', for: 'r-miss' }, onlyMissing, ' Yalnızca onay vermeyenler'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: csv }, 'Excel için CSV'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { window.print(); } }, 'Yazdır / PDF')),
    info, err,
    h('div', { class: 'tablebox' }, h('table', {}, thead, tbody)))));
  Promise.all([API.listEmployees(), API.history()]).then(function (r) {
    emps = r[0].filter(function (u) { return !u.isOwner; }); hist = r[1]; compute();
  }).catch(function (x) { err.append(errBox(x.message)); });
}

/* ---------- Çalışma yerleri (yönetici) ---------- */
/* ---------- Hatırlatma: bugün onay vermeyenlere WhatsApp / SMS ---------- */
var REMINDED = {}; // bu oturumda hatırlatma açılan kişiler
function renderRemind(root) {
  var site = location.origin + location.pathname.replace(/index\.html$/, '');
  var DEFAULT = 'Merhaba {ad}, bugünkü İSG (iş sağlığı ve güvenliği) kurallarını okuyup onaylamanız gerekiyor. Lütfen giriş yapıp onay verin: ' + site + ' — WOVATEK MÜHENDİSLİK';
  var msg = h('textarea', { id: 'rm-msg', rows: '4', 'aria-label': 'Mesaj' });
  try { msg.value = localStorage.getItem('isg-remind-msg') || DEFAULT; } catch (e) { msg.value = DEFAULT; }
  msg.addEventListener('input', function () { try { localStorage.setItem('isg-remind-msg', msg.value); } catch (e) {} });
  var wpSel = h('select', { id: 'rm-wp', 'aria-label': 'Çalışma yeri' });
  var info = h('p', { class: 'sub' }), err = h('div'), list = h('div', { class: 'rmlist' });
  var all = [];
  function text(u) { return msg.value.replace(/\{ad\}/g, u.name.split(' ')[0]); }
  function pending() {
    return all.filter(function (u) {
      if (status(u) === 'ok') return false;
      var wp = wpSel.value;
      return !wp || (u.ack && norm(u.ack.workplace).toLowerCase() === wp);
    });
  }
  function draw() {
    var rows = pending();
    var withPhone = rows.filter(function (u) { return u.phone; }).length;
    clear(info).append(rows.length ? rows.length + ' kişi bugün onay vermedi' + (rows.length - withPhone ? ' (' + (rows.length - withPhone) + ' kişinin telefonu kayıtlı değil)' : '') + '.' : 'Bugün onay vermeyen kimse yok. 👍');
    clear(list);
    rows.forEach(function (u) {
      var phone = h('input', { type: 'tel', class: 'rm-phone', inputmode: 'tel', placeholder: '05xx xxx xx xx', 'aria-label': u.name + ' telefon', value: u.phone ? '+' + u.phone : '' });
      var saveBtn = h('button', { class: 'btn sm act-edit', type: 'button' }, 'Kaydet');
      saveBtn.addEventListener('click', function () {
        saveBtn.disabled = true;
        API.setPhone(u.id, phone.value).then(function (d) { u.phone = d || ''; phone.value = d ? '+' + d : ''; toast(d ? 'Telefon kaydedildi' : 'Telefon silindi'); draw(); })
          .catch(function (x) { toast(x.message); }).then(function () { saveBtn.disabled = false; });
      });
      function open(url) { REMINDED[u.id] = true; window.open(url, '_blank', 'noopener'); draw(); }
      var wa = u.phone ? h('button', { class: 'btn sm act-wa', type: 'button', onclick: function () { open('https://wa.me/' + u.phone + '?text=' + encodeURIComponent(text(u))); } }, 'WhatsApp') : null;
      var sms = u.phone ? h('button', { class: 'btn sm act-edit', type: 'button', onclick: function () { open('sms:+' + u.phone + '?body=' + encodeURIComponent(text(u))); } }, 'SMS') : null;
      var call = u.phone ? h('a', { class: 'btn sm act-edit', href: 'tel:+' + u.phone }, 'Ara') : null;
      list.append(h('div', { class: 'rmrow' + (REMINDED[u.id] ? ' done' : '') },
        h('div', { class: 'rmname' }, h('b', {}, u.name), h('small', {}, (u.ack ? 'Son yer: ' + u.ack.workplace + ' · ' : 'Hiç onay yok · ') + (REMINDED[u.id] ? '✓ hatırlatma açıldı' : ''))),
        h('div', { class: 'rmact' }, pill(status(u)), u.tg ? h('span', { class: 'pill', title: 'Telegram bağlı' }, '✈ Telegram') : null, wa, sms, call),
        h('div', { class: 'rmphone' }, phone, saveBtn)));
    });
  }
  function drawWp() {
    var cur = wpSel.value, seen = {}, opts = [];
    all.forEach(function (u) { if (u.ack) { var k = norm(u.ack.workplace).toLowerCase(); if (!seen[k]) { seen[k] = 1; opts.push([k, norm(u.ack.workplace)]); } } });
    clear(wpSel).append(h('option', { value: '' }, 'Tüm çalışma yerleri'), opts.map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    wpSel.value = seen[cur] ? cur : '';
  }
  wpSel.addEventListener('change', draw);
  var copyBtn = h('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
    var t = msg.value.replace(/\{ad\}/g, '').replace(/Merhaba\s*,/, 'Merhaba,').replace(/\s{2,}/g, ' ');
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Mesaj kopyalandı, grup sohbetine yapıştırın'); }, function () { toast('Kopyalanamadı'); });
  } }, 'Mesajı kopyala (grup için)');
  var resetBtn = h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { msg.value = DEFAULT; msg.dispatchEvent(new Event('input')); } }, 'Varsayılan mesaj');
  var tgBtn = h('button', { class: 'btn sm', type: 'button', onclick: function () {
    var ids = pending().filter(function (u) { return u.tg; }).map(function (u) { return u.id; });
    if (!ids.length) { toast('Telegram bağlı ve onay vermemiş kimse yok'); return; }
    tgBtn.disabled = true;
    API.sendReminders(ids).then(function (r) { toast(r.sent + ' kişiye Telegram hatırlatması gönderildi' + (r.failed ? ', ' + r.failed + ' başarısız' : '')); })
      .catch(function (x) { toast(x.message); }).then(function () { tgBtn.disabled = false; });
  } }, 'Telegram ile otomatik gönder');
  root.append(h('div', { class: 'wrap' }, h('div', { class: 'card' },
    h('h2', {}, 'Hatırlatma'),
    h('p', { class: 'sub' }, 'Bugün onay vermeyenlere WhatsApp veya SMS ile hatırlatma gönderin. Düğmeye basınca mesaj hazır olarak açılır; gönderme tuşuna siz basarsınız. {ad} yerine kişinin adı yazılır.'),
    h('div', { class: 'field' }, h('label', { for: 'rm-msg' }, 'Mesaj'), msg),
    h('div', { class: 'tools noprint' }, wpSel, tgBtn, copyBtn, resetBtn),
    info, err, list)));
  API.listEmployees().then(function (l) { all = l.filter(function (u) { return !u.isOwner; }); drawWp(); draw(); })
    .catch(function (x) { err.append(errBox(x.message)); });
}

function renderPlaces(root) {
  var list = h('ul', { class: 'plist' });
  var name = h('input', { type: 'text', id: 'w-name', maxlength: '80', autocomplete: 'off', placeholder: 'Örn: Gebze GES Sahası' });
  var err = h('div');
  var addBtn = h('button', { class: 'btn', type: 'submit' }, 'Ekle');
  var kindNew = h('select', { id: 'w-kind', 'aria-label': 'Tür' }, [['saha', 'Saha / şantiye'], ['ofis', 'Ofis'], ['depo', 'Depo / ardiye']].map(function (k) { return h('option', { value: k[0] }, k[1]); }));
  function draw() {
    clear(list);
    if (!S.places.length) list.append(h('li', { class: 'empty' }, 'Henüz çalışma yeri yok. Çalışanlar adı elle yazar.'));
    S.places.forEach(function (p) {
      var del = h('button', { class: 'btn danger sm', type: 'button' }, 'Sil');
      var armed = false, t;
      del.addEventListener('click', function () {
        if (!armed) { armed = true; del.textContent = 'Silmeyi onayla'; t = setTimeout(function () { armed = false; del.textContent = 'Sil'; }, 4000); return; }
        clearTimeout(t); del.disabled = true;
        API.deleteWorkplace(p.id).then(reload).catch(function (x) { toast(x.message); del.disabled = false; });
      });
      var ks = h('select', { class: 'sm', 'aria-label': p.name + ' türü' }, [['saha', 'Saha / şantiye'], ['ofis', 'Ofis'], ['depo', 'Depo / ardiye']].map(function (k) { return h('option', { value: k[0] }, k[1]); }));
      ks.value = p.kind || 'saha';
      ks.addEventListener('change', function () { API.updateWorkplaceKind(p.id, ks.value).then(function () { p.kind = ks.value; toast('Tür güncellendi'); }).catch(function (x) { toast(x.message); ks.value = p.kind || 'saha'; }); });
      list.append(h('li', {}, h('span', {}, p.name), ks, del));
    });
  }
  function reload() { return API.listWorkplaces().then(function (l) { S.places = l; draw(); }); }
  root.append(h('div', { class: 'wrap' }, h('div', { class: 'card' },
    h('h2', {}, 'Çalışma Yerleri'),
    h('p', { class: 'sub' }, 'Buraya eklediğiniz yerler çalışanların onay ekranında liste olarak görünür. Listede olmayan yer için çalışan «Diğer» seçip adı yazar.'),
    h('form', { class: 'row', onsubmit: function (e) {
      e.preventDefault(); clear(err); addBtn.disabled = true;
      API.addWorkplace(norm(name.value), kindNew.value).then(function () { name.value = ''; return reload(); })
        .catch(function (x) { err.append(errBox(x.message)); }).then(function () { addBtn.disabled = false; });
    } }, name, kindNew, addBtn), err, list)));
  reload().catch(function (x) { err.append(errBox(x.message)); });
}

/* ---------- Çalışan ekleme ---------- */
function renderAdd(root) {
  var name = h('input', { type: 'text', id: 'a-name', maxlength: '80', autocomplete: 'off' });
  var user = h('input', { type: 'text', id: 'a-user', maxlength: '32', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  var pw = h('input', { type: 'text', id: 'a-pw', maxlength: '128', autocomplete: 'off' });
  pw.value = genPassword();
  var isAdm = h('input', { type: 'checkbox', id: 'a-adm' });
  var err1 = h('div'), res1 = h('div');
  var reloadList = function () {};
  var gen = h('button', { class: 'btn ghost sm', type: 'button', onclick: function () { pw.value = genPassword(); } }, 'Üret');
  var addBtn = h('button', { class: 'btn', type: 'submit' }, 'Çalışanı ekle');
  var single = h('form', {
    onsubmit: function (e) {
      e.preventDefault(); clear(err1); clear(res1); addBtn.disabled = true;
      var body = { name: name.value, email: API.emailFor(user.value), password: pw.value, role: isAdm.checked ? 'admin' : 'employee' };
      API.admin('create', body).then(function (d) {
        res1.append(credsBox([{ name: d.user.name, username: d.user.username, password: body.password }], 'Hesap eklendi'));
        name.value = ''; user.value = ''; pw.value = genPassword(); isAdm.checked = false; reloadList();
      }).catch(function (x) { err1.append(errBox(x.message)); }).then(function () { addBtn.disabled = false; });
    }
  }, field('a-name', 'Çalışan adı', name),
    field('a-user', 'Kullanıcı adı', user, 'Küçük harf ve rakam, örn: ahmet.y'),
    h('div', { class: 'field' }, h('label', { for: 'a-pw' }, 'Şifre'), h('div', { class: 'row' }, pw, gen),
      h('span', { class: 'hint' }, 'En az 8 karakter. Ekledikten sonra çalışana teslim edin.')),
    h('div', { class: 'agree' }, isAdm, h('label', { for: 'a-adm' }, 'Yönetici hesabı (paneli görür ve çalışan ekler)')),
    addBtn, err1, res1);

  var bulk = h('textarea', { id: 'b-text', placeholder: 'Ahmet Yılmaz, ahmet.y\nAyşe Demir, ayse.d\nMehmet Kaya, m.kaya', spellcheck: 'false' });
  var err2 = h('div'), res2 = h('div');
  var bulkBtn = h('button', { class: 'btn', type: 'button', onclick: function () {
    clear(err2); clear(res2);
    var rows = bulk.value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var i = l.lastIndexOf(','); if (i < 0) i = l.lastIndexOf('\t');
      var n = i < 0 ? l : l.slice(0, i).trim(), u = i < 0 ? '' : l.slice(i + 1).trim();
      return { name: n, email: API.emailFor(u) };
    });
    if (!rows.length) { err2.append(errBox('En az bir çalışan yazın; her çalışan ayrı satırda olmalı.')); return; }
    bulkBtn.disabled = true;
    API.admin('bulk', { employees: rows }).then(function (d) {
      if (d.created.length) { res2.append(credsBox(d.created, d.created.length + ' hesap eklendi')); bulk.value = ''; reloadList(); }
      if (d.skipped.length) {
        res2.append(errBox(d.skipped.length + ' satır eklenmedi: ' + d.skipped.map(function (s) { return 'Satır ' + s.row + ' (' + s.reason + ')'; }).join(', ')));
      }
    }).catch(function (x) { err2.append(errBox(x.message)); }).then(function () { bulkBtn.disabled = false; });
  } }, 'Hepsini ekle');

  /* Mevcut hesaplar: şifre sıfırlama ve silme burada */
  var mq = h('input', { type: 'text', id: 'm-q', placeholder: 'Ad veya kullanıcı adı ara', 'aria-label': 'Ara', autocomplete: 'off' });
  var mBody = h('tbody'), mEmpty = h('div', { class: 'empty' }), mRes = h('div'), mAll = [];
  function drawManage() {
    var q = norm(mq.value).toLowerCase(); clear(mBody);
    var list = mAll.filter(function (u) { return !q || (u.name + ' ' + u.username).toLowerCase().indexOf(q) > -1; });
    list.forEach(function (u) {
      var del = h('button', { class: 'btn danger sm', type: 'button' }, 'Sil');
      var armed = false, t;
      function disarm() { armed = false; del.textContent = 'Sil'; del.classList.remove('armed'); }
      del.addEventListener('click', function () {
        if (!armed) { armed = true; del.textContent = 'Silmeyi onayla'; del.classList.add('armed'); t = setTimeout(disarm, 4000); return; }
        clearTimeout(t); del.disabled = true;
        API.admin('delete', { id: u.id }).then(function () { toast('Hesap silindi'); return reloadList(); })
          .catch(function (x) { toast(x.message); disarm(); del.disabled = false; });
      });
      var reset = h('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        API.admin('reset', { id: u.id }).then(function (d) {
          clear(mRes).append(credsBox([{ name: u.name, username: d.username, password: d.password }], 'Yeni şifre'));
          mRes.scrollIntoView({ block: 'nearest' });
        }).catch(function (x) { toast(x.message); });
      } }, 'Yeni şifre');
      mBody.append(h('tr', {}, h('td', {}, u.name, u.role === 'admin' ? h('span', { class: 'pill adm' }, 'Yönetici') : null, h('small', {}, u.username)),
        h('td', { class: 'mono' }, fmt(u.createdAt)), h('td', { class: 'acts' }, reset, del)));
    });
    mEmpty.hidden = list.length > 0;
    mEmpty.textContent = mAll.length ? 'Eşleşen sonuç yok.' : 'Henüz çalışan hesabı yok.';
  }
  reloadList = function () {
    return API.listEmployees().then(function (l) { mAll = l.filter(function (u) { return !u.isOwner; }); drawManage(); })
      .catch(function (x) { clear(mEmpty).append(x.message); mEmpty.hidden = false; });
  };
  mq.addEventListener('input', drawManage);

  root.append(h('div', { class: 'two' },
    h('div', { class: 'card' }, h('h2', {}, 'Çalışan Ekle'), h('p', { class: 'sub' }, 'Tek bir çalışan için giriş hesabı oluşturun.'), single),
    h('div', { class: 'card' }, h('h2', {}, 'Toplu Çalışan Ekle'), h('p', { class: 'sub' }, 'Her çalışan için bir satır: Ad Soyad, kullanıcı adı. Şifreler otomatik üretilir.'),
      h('div', { class: 'field' }, h('label', { for: 'b-text' }, 'Çalışan listesi'), bulk), bulkBtn, err2, res2)),
    h('div', { class: 'card manage' }, h('h2', {}, 'Mevcut Hesaplar'),
      h('p', { class: 'sub' }, 'Yeni şifre üretin veya hesabı silin. Silinen hesabın onay kayıtları da silinir.'),
      h('div', { class: 'tools' }, mq), h('div', { class: 'tablebox' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Çalışan'), h('th', {}, 'Oluşturulma'), h('th', {}, 'İşlemler'))), mBody)), mEmpty, mRes));
  reloadList();
}

/* ---------- Başlangıç ---------- */
if (!API.configured) showConfigNeeded();
else {
  window.sbReady
    .then(function () { return API.getSession(); })
    .then(function (sess) { return sess ? loadUser() : showLogin(); })
    .catch(function (e) { showFatal(e && e.message ? e.message : 'Bilinmeyen hata'); });
}

})();
