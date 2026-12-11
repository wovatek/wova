/* WOVATEK MÜHENDİSLİK — Depo Stok Takip sekmesi.
   app.js "Stok" sekmesinde StokUI.render(kök, { user, toast }) çağırır.
   Veri: window.API.stock* (data.js) → supabase/stok.sql tabloları ve fonksiyonları.
   Herkes giriş/çıkış yapar; ürün ekleme, düzenleme ve sayım düzeltmesi yalnızca yöneticidedir. */
(function () {
'use strict';

/* ---------- Yardımcılar (app.js ile aynı yaklaşım) ---------- */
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
function low(s) { return norm(s).toLocaleLowerCase('tr-TR'); }
function num(v) { var s = String(v == null ? '' : v).trim().replace(/\s/g, ''); if (!s) return NaN; if (s.indexOf(',') > -1) s = s.replace(/\./g, '').replace(',', '.'); return Number(s); }
function fmtN(n) { return (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 }); }
function fmt(iso) { try { return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return iso || ''; } }
function errBox(msg) { return h('div', { class: 'err', role: 'alert' }, msg); }
function field(id, label, input, hint) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}
var KIND = { in: 'Giriş', out: 'Çıkış', adj: 'Sayım' };
var UNITS = ['adet', 'metre', 'kg', 'litre', 'kutu', 'paket', 'set', 'top', 'çift', 'rulo'];
function catCls(c) { var s = 0; c = String(c || ''); for (var i = 0; i < c.length; i++) s = (s * 31 + c.charCodeAt(i)) % 997; return 'cat cat-' + (s % 8); }
function isCrit(p) { return p.min_level != null && p.stock <= p.min_level; }
function today() { return window.API.dayKey(new Date().toISOString()); }

/* ---------- Sekme ---------- */
function render(root, ctx) {
  var me = ctx.user, isAdmin = me.role === 'admin', toast = ctx.toast || function () {};
  var P = [], M = [], F = { q: '', cat: '', crit: false, mq: '', kind: '' };

  var stats = h('div', { class: 'stats' });
  var loadErr = h('div');

  /* --- Hareket formu --- */
  var kind = 'out';
  var bOut = h('button', { type: 'button', class: 'seg-out', 'aria-pressed': 'true' }, '− Çıkış');
  var bIn = h('button', { type: 'button', class: 'seg-in', 'aria-pressed': 'false' }, '+ Giriş');
  var pSearch = h('input', { type: 'search', id: 's-psearch', placeholder: 'Ürün ara (ör. teflon)', autocomplete: 'off' });
  var pSel = h('select', { id: 's-prod' });
  var pInfo = h('span', { class: 'hint' });
  var qty = h('input', { type: 'text', id: 's-qty', inputmode: 'decimal', autocomplete: 'off', placeholder: '0' });
  var party = h('input', { type: 'text', id: 's-party', maxlength: '120', autocomplete: 'off' });
  var partyLbl = h('label', { for: 's-party' });
  var note = h('input', { type: 'text', id: 's-note', maxlength: '200', autocomplete: 'off', placeholder: 'İsteğe bağlı' });
  var mvErr = h('div');
  var mvBtn = h('button', { class: 'btn', type: 'submit' });
  var formCard;

  function setKind(k) {
    kind = k;
    bOut.setAttribute('aria-pressed', String(k === 'out')); bIn.setAttribute('aria-pressed', String(k === 'in'));
    partyLbl.textContent = k === 'out' ? 'Kime / hangi iş' : 'Nereden (tedarikçi, fatura)';
    party.placeholder = k === 'out' ? 'Ör. Ahmet – Konya GES temizliği' : 'Ör. X Hırdavat, fatura 1234 (isteğe bağlı)';
    mvBtn.textContent = k === 'out' ? 'Çıkışı kaydet' : 'Girişi kaydet';
    mvBtn.className = 'btn ' + (k === 'out' ? 'b-out' : 'b-in');
  }
  bOut.addEventListener('click', function () { setKind('out'); });
  bIn.addEventListener('click', function () { setKind('in'); });

  function active() { return P.filter(function (p) { return p.active; }); }
  function byId(id) { for (var i = 0; i < P.length; i++) if (String(P[i].id) === String(id)) return P[i]; return null; }
  function drawSelect() {
    var q = low(pSearch.value), cur = pSel.value;
    var list = active().filter(function (p) { return !q || low(p.name + ' ' + p.category).indexOf(q) > -1; });
    clear(pSel).append(h('option', { value: '' }, list.length ? 'Ürün seçin (' + list.length + ')' : 'Eşleşen ürün yok'));
    var groups = {}, order = [];
    list.forEach(function (p) { if (!groups[p.category]) { groups[p.category] = []; order.push(p.category); } groups[p.category].push(p); });
    order.forEach(function (c) {
      pSel.append(h('optgroup', { label: c }, groups[c].map(function (p) {
        return h('option', { value: String(p.id) }, p.name + ' — ' + fmtN(p.stock) + ' ' + p.unit);
      })));
    });
    if (list.some(function (p) { return String(p.id) === cur; })) pSel.value = cur;
    else if (list.length === 1) pSel.value = String(list[0].id);
    drawInfo();
  }
  function drawInfo() {
    var p = byId(pSel.value);
    pInfo.textContent = p ? 'Stokta: ' + fmtN(p.stock) + ' ' + p.unit + (isCrit(p) ? ' · kritik seviyede' : '') : '';
  }
  pSearch.addEventListener('input', drawSelect);
  pSel.addEventListener('change', drawInfo);

  var mvForm = h('form', { onsubmit: function (e) {
    e.preventDefault(); clear(mvErr);
    var p = byId(pSel.value), q = num(qty.value);
    if (!p) return mvErr.append(errBox('Önce bir ürün seçin.'));
    if (!(q > 0)) return mvErr.append(errBox('Miktar sıfırdan büyük olmalı.'));
    if (kind === 'out' && norm(party.value).length < 2) return mvErr.append(errBox('Çıkışta «kime / hangi iş» bilgisi gerekli.'));
    if (kind === 'out' && q > p.stock) return mvErr.append(errBox('Stokta yalnızca ' + fmtN(p.stock) + ' ' + p.unit + ' var.'));
    mvBtn.disabled = true;
    API.stockMove(p.id, kind, q, norm(party.value), norm(note.value)).then(function (n) {
      toast(p.name + ': ' + (kind === 'out' ? '−' : '+') + fmtN(q) + ' ' + p.unit + ' → stok ' + fmtN(n));
      qty.value = ''; note.value = ''; if (kind === 'in') party.value = '';
      return load();
    }).catch(function (x) { mvErr.append(errBox(x.message)); }).then(function () { mvBtn.disabled = false; });
  } },
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Hareket türü' }, bOut, bIn),
    h('div', { class: 'row' }, field('s-psearch', 'Ürün ara', pSearch), h('div', { class: 'field' }, h('label', { for: 's-prod' }, 'Ürün'), pSel, pInfo)),
    h('div', { class: 'row' }, field('s-qty', 'Miktar', qty), h('div', { class: 'field' }, partyLbl, party)),
    field('s-note', 'Açıklama', note), mvBtn, mvErr);
  formCard = h('div', { class: 'card' }, h('h2', {}, 'Stok Hareketi'),
    h('p', { class: 'sub' }, 'Depodan alınan veya depoya gelen malzemeyi kaydedin. Kaydı kimin girdiği otomatik yazılır.'), mvForm);
  setKind('out');

  function quick(p, k) {
    setKind(k); pSearch.value = ''; drawSelect(); pSel.value = String(p.id); drawInfo();
    formCard.scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(function () { qty.focus(); }, 300);
  }

  /* --- Stok listesi --- */
  var sq = h('input', { type: 'search', id: 's-q', placeholder: 'Ürün, kategori, departman ara', 'aria-label': 'Ara', autocomplete: 'off' });
  var sCat = h('select', { id: 's-cat', 'aria-label': 'Kategori' });
  var sCrit = h('input', { type: 'checkbox', id: 's-crit' });
  var xBtn = h('button', { class: 'btn ghost sm', type: 'button' }, 'Excel (.xlsx)');
  var newBtn = isAdmin ? h('button', { class: 'btn sm', type: 'button', onclick: function () { openEdit(null); } }, '+ Ürün ekle') : null;
  var sBody = h('tbody'), sEmpty = h('div', { class: 'empty' });
  var editBox = h('div');

  function visible() {
    var q = low(F.q);
    return active().filter(function (p) {
      if (F.cat && p.category !== F.cat) return false;
      if (F.crit && !isCrit(p)) return false;
      return !q || low(p.name + ' ' + p.category + ' ' + p.department).indexOf(q) > -1;
    });
  }
  function drawCats() {
    var cats = [];
    active().forEach(function (p) { if (cats.indexOf(p.category) < 0) cats.push(p.category); });
    clear(sCat).append(h('option', { value: '' }, 'Tüm kategoriler'), cats.map(function (c) { return h('option', { value: c }, c); }));
    sCat.value = cats.indexOf(F.cat) > -1 ? F.cat : (F.cat = '');
    return cats;
  }
  function drawStock() {
    var v = visible(); clear(sBody);
    var counts = {}; v.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });
    var lastCat = null, n = 0;
    v.forEach(function (p) {
      if (p.category !== lastCat) {
        lastCat = p.category; n = 0;
        sBody.append(h('tr', { class: 'catrow' }, h('td', { colspan: '4' }, h('span', { class: catCls(p.category) }, p.category), h('em', {}, counts[p.category] + ' ürün'))));
      }
      n++;
      var crit = isCrit(p), none = Number(p.stock) <= 0;
      sBody.append(h('tr', { class: (crit ? 'crit ' : '') + (n % 2 ? 'odd' : 'even') },
        h('td', { class: 'pname' }, p.name, p.department ? h('small', {}, p.department) : null),
        h('td', { class: 'num' }, h('span', { class: 'qty ' + (none ? 'zero' : crit ? 'low' : 'good') }, fmtN(p.stock)), ' ', h('span', { class: 'u' }, p.unit)),
        h('td', { class: 'num mono' }, p.min_level == null ? '—' : fmtN(p.min_level)),
        h('td', { class: 'acts' },
          h('button', { class: 'btn sm act-out', type: 'button', onclick: function () { quick(p, 'out'); } }, '− Çıkış'),
          h('button', { class: 'btn sm act-in', type: 'button', onclick: function () { quick(p, 'in'); } }, '+ Giriş'),
          isAdmin ? h('button', { class: 'btn sm act-edit', type: 'button', onclick: function () { openEdit(p); } }, 'Düzenle') : null)));
    });
    sEmpty.hidden = v.length > 0;
    sEmpty.textContent = P.length ? 'Eşleşen ürün yok.' : (isAdmin ? 'Henüz ürün yok. «+ Ürün ekle» ile başlayın.' : 'Henüz ürün yok.');
  }
  sq.addEventListener('input', function () { F.q = sq.value; drawStock(); });
  sCat.addEventListener('change', function () { F.cat = sCat.value; drawStock(); });
  sCrit.addEventListener('change', function () { F.crit = sCrit.checked; drawStock(); });
  xBtn.addEventListener('click', function () {
    xBtn.disabled = true;
    API.stockMoves().then(function (all) {
      var rows1 = active().map(function (p) { return [p.name, p.category, p.department, p.unit, p.stock, p.min_level == null ? '' : p.min_level, isCrit(p) ? 'Kritik' : '']; });
      var rows2 = all.map(function (m) { return [fmt(m.created_at), m.product_name, m.category, KIND[m.kind], m.qty, m.unit, m.stock_before, m.stock_after, m.party, m.note, m.user_name]; });
      XLSX.download(XLSX.tables([
        { name: 'Stok Listesi', title: 'Depo Stok Listesi', header: ['Ürün', 'Kategori', 'Departman', 'Birim', 'Stok', 'Kritik Seviye', 'Durum'], rows: rows1, widths: [34, 18, 12, 10, 10, 14, 10] },
        { name: 'Hareketler', title: 'Stok Hareketleri', header: ['Tarih', 'Ürün', 'Kategori', 'Hareket', 'Miktar', 'Birim', 'Önceki Stok', 'Sonraki Stok', 'Kime / Nereden', 'Açıklama', 'Giren'], rows: rows2, widths: [20, 30, 16, 10, 10, 8, 12, 12, 30, 30, 20] }
      ]), 'stok-' + today() + '.xlsx');
      toast('Excel dosyası hazırlandı');
    }).catch(function (x) { toast(x.message); }).then(function () { xBtn.disabled = false; });
  });

  /* --- Ürün ekle / düzenle (yönetici) --- */
  function openEdit(p) {
    var cats = []; active().forEach(function (x) { if (cats.indexOf(x.category) < 0) cats.push(x.category); });
    var dl = h('datalist', { id: 'e-cats' }, cats.map(function (c) { return h('option', { value: c }); }));
    var ul = h('datalist', { id: 'e-units' }, UNITS.map(function (u) { return h('option', { value: u }); }));
    var name = h('input', { type: 'text', id: 'e-name', maxlength: '80', value: p ? p.name : '' });
    var cat = h('input', { type: 'text', id: 'e-cat', maxlength: '40', list: 'e-cats', value: p ? p.category : (F.cat || '') });
    var dep = h('input', { type: 'text', id: 'e-dep', maxlength: '40', value: p ? p.department : 'GES' });
    var unit = h('input', { type: 'text', id: 'e-unit', maxlength: '20', list: 'e-units', value: p ? p.unit : 'adet' });
    var min = h('input', { type: 'text', id: 'e-min', inputmode: 'decimal', value: p && p.min_level != null ? String(p.min_level).replace('.', ',') : '' });
    var st = h('input', { type: 'text', id: 'e-st', inputmode: 'decimal', value: p ? String(p.stock).replace('.', ',') : '' });
    var err = h('div');
    var save = h('button', { class: 'btn', type: 'submit' }, p ? 'Kaydet' : 'Ürünü ekle');
    var del = p ? h('button', { class: 'btn danger sm', type: 'button' }, 'Listeden kaldır') : null;
    if (del) {
      var armed = false, t;
      del.addEventListener('click', function () {
        if (!armed) { armed = true; del.textContent = 'Kaldırmayı onayla'; del.classList.add('armed'); t = setTimeout(function () { armed = false; del.textContent = 'Listeden kaldır'; del.classList.remove('armed'); }, 4000); return; }
        clearTimeout(t); del.disabled = true;
        API.stockUpdateProduct(p.id, { active: false }).then(function () { toast('Ürün listeden kaldırıldı, geçmişi korunuyor'); clear(editBox); return load(); })
          .catch(function (x) { err.append(errBox(x.message)); del.disabled = false; });
      });
    }
    var form = h('form', { onsubmit: function (e) {
      e.preventDefault(); clear(err);
      var f = { name: norm(name.value), category: norm(cat.value), department: norm(dep.value), unit: norm(unit.value) };
      var mn = norm(min.value) === '' ? null : num(min.value), sv = norm(st.value) === '' ? 0 : num(st.value);
      if (!f.name || !f.category || !f.unit) return err.append(errBox('Ad, kategori ve birim gerekli.'));
      if (mn != null && !(mn >= 0)) return err.append(errBox('Kritik seviye geçerli bir sayı olmalı.'));
      if (!(sv >= 0)) return err.append(errBox('Stok geçerli bir sayı olmalı.'));
      save.disabled = true;
      var job = p
        ? API.stockUpdateProduct(p.id, { name: f.name, category: f.category, department: f.department, unit: f.unit, min_level: mn })
            .then(function () { if (Math.abs(sv - p.stock) > 1e-9) return API.stockMove(p.id, 'adj', sv, '', 'Sayım düzeltmesi'); })
        : API.stockAddProduct({ name: f.name, category: f.category, department: f.department, unit: f.unit, min: mn, opening: sv });
      job.then(function () { toast(p ? 'Ürün güncellendi' : 'Ürün eklendi'); clear(editBox); return load(); })
        .catch(function (x) { err.append(errBox(x.message)); }).then(function () { save.disabled = false; });
    } },
      field('e-name', 'Ürün adı', name),
      h('div', { class: 'row' }, field('e-cat', 'Kategori', cat), field('e-dep', 'Departman', dep)),
      h('div', { class: 'row' }, field('e-unit', 'Birim', unit), field('e-min', 'Kritik seviye', min, 'Stok bu sayıya inince kırmızı görünür. Boş bırakılabilir.')),
      field('e-st', p ? 'Sayılan stok' : 'Açılış stoğu', st, p ? 'Sistemde ' + fmtN(p.stock) + ' ' + p.unit + '. Farklı bir sayı yazarsanız sayım düzeltmesi olarak kaydedilir.' : 'Depodaki mevcut miktar. Giriş hareketi olarak kaydedilir.'),
      h('div', { class: 'acts' }, save, h('button', { class: 'btn ghost', type: 'button', onclick: function () { clear(editBox); } }, 'Vazgeç'), del), err, dl, ul);
    var hist = p ? M.filter(function (m) { return m.product_id === p.id; }).slice(0, 10) : [];
    clear(editBox).append(h('div', { class: 'creds edit' }, h('h3', {}, p ? p.name + ' — düzenle' : 'Yeni ürün'), form,
      p ? h('div', { class: 'mini-hist' }, h('b', {}, 'Son hareketler'), hist.length ? h('ul', {}, hist.map(function (m) {
        return h('li', {}, h('span', { class: 'mono' }, fmt(m.created_at)), ' ', h('span', { class: 'k-' + m.kind }, (m.kind === 'in' ? '+' : m.kind === 'out' ? '−' : '=') + fmtN(Math.abs(m.qty))), ' ', m.party || m.note || '', h('small', {}, m.user_name));
      })) : h('p', { class: 'hint' }, 'Hareket yok.')) : null));
    editBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    name.focus();
  }

  /* --- Son hareketler --- */
  var mq = h('input', { type: 'search', id: 'm-q', placeholder: 'Ürün, kişi, iş ara', 'aria-label': 'Hareketlerde ara', autocomplete: 'off' });
  var mKind = h('select', { id: 'm-kind', 'aria-label': 'Hareket türü' }, h('option', { value: '' }, 'Tüm hareketler'), h('option', { value: 'out' }, 'Çıkışlar'), h('option', { value: 'in' }, 'Girişler'), h('option', { value: 'adj' }, 'Sayım düzeltmeleri'));
  var mBody = h('tbody'), mEmpty = h('div', { class: 'empty' }), mNote = h('p', { class: 'hint-line' });
  function drawMoves() {
    var q = low(F.mq);
    var v = M.filter(function (m) { return (!F.kind || m.kind === F.kind) && (!q || low(m.product_name + ' ' + m.party + ' ' + m.note + ' ' + m.user_name).indexOf(q) > -1); });
    clear(mBody);
    v.forEach(function (m) {
      mBody.append(h('tr', { class: 'mv-' + m.kind },
        h('td', { class: 'mono' }, fmt(m.created_at)),
        h('td', { class: 'pname' }, m.product_name, h('small', {}, h('span', { class: catCls(m.category) }, m.category))),
        h('td', {}, h('span', { class: 'pill k-' + m.kind }, KIND[m.kind])),
        h('td', { class: 'num' }, h('b', { class: 'k-' + m.kind }, (m.kind === 'in' ? '+' : m.kind === 'out' ? '−' : (m.qty > 0 ? '+' : '−')) + fmtN(Math.abs(m.qty))), ' ', h('span', { class: 'u' }, m.unit)),
        h('td', { class: 'wrapcell' }, m.party || '—', m.note ? h('small', {}, m.note) : null),
        h('td', {}, m.user_name || '—')));
    });
    mEmpty.hidden = v.length > 0;
    mEmpty.textContent = M.length ? 'Eşleşen hareket yok.' : 'Henüz hareket yok.';
    mNote.textContent = M.length >= 300 ? 'Son 300 hareket gösteriliyor. Tamamı Excel dosyasında.' : '';
  }
  mq.addEventListener('input', function () { F.mq = mq.value; drawMoves(); });
  mKind.addEventListener('change', function () { F.kind = mKind.value; drawMoves(); });

  /* --- Özet --- */
  function drawStats() {
    var a = active(), t = today();
    var todays = M.filter(function (m) { return window.API.dayKey(m.created_at) === t; });
    function st(c, v, l) { return h('div', { class: 'stat ' + c }, h('b', {}, String(v)), h('span', {}, l)); }
    var crit = a.filter(isCrit).length;
    clear(stats).append(
      st('c1', a.length, 'Ürün çeşidi'),
      st(crit ? 'c3' : 'c2', crit, 'Kritik stokta'),
      st('c4', todays.filter(function (m) { return m.kind === 'out'; }).length, 'Bugünkü çıkış'),
      st('c2', todays.filter(function (m) { return m.kind === 'in'; }).length, 'Bugünkü giriş'));
  }

  function load() {
    clear(loadErr);
    return Promise.all([API.stockProducts(), API.stockMoves(300)]).then(function (r) {
      P = r[0]; M = r[1];
      drawStats(); drawCats(); drawSelect(); drawStock(); drawMoves();
    }).catch(function (x) { loadErr.append(errBox(x.message)); });
  }

  root.append(h('div', { class: 'wrap stok' }, loadErr, stats, formCard,
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Stok Listesi'), h('p', { class: 'sub' }, isAdmin ? 'Ürün bilgisini, kritik seviyeyi ve sayım farkını «Düzenle» ile girin.' : 'Satırdaki düğmelerle hızlıca giriş veya çıkış yapın.')), newBtn),
      editBox,
      h('div', { class: 'tools' }, sq, sCat, h('label', { class: 'chk', for: 's-crit' }, sCrit, ' Yalnızca kritik'), xBtn),
      h('div', { class: 'tablebox' }, h('table', { class: 'stock colored' }, h('thead', {}, h('tr', {}, h('th', {}, 'Ürün'), h('th', { class: 'num' }, 'Stok'), h('th', { class: 'num' }, 'Kritik'), h('th', {}, 'İşlemler'))), sBody)), sEmpty),
    h('div', { class: 'card' }, h('h2', {}, 'Son Hareketler'), h('p', { class: 'sub' }, 'Her giriş, çıkış ve sayım düzeltmesi kimin yaptığıyla birlikte kayıtlıdır; silinemez.'),
      h('div', { class: 'tools' }, mq, mKind, h('button', { class: 'btn ghost sm', type: 'button', onclick: load }, 'Yenile')),
      h('div', { class: 'tablebox' }, h('table', { class: 'colored moves' }, h('thead', {}, h('tr', {}, h('th', {}, 'Tarih'), h('th', {}, 'Ürün'), h('th', {}, 'Hareket'), h('th', { class: 'num' }, 'Miktar'), h('th', {}, 'Kime / Nereden'), h('th', {}, 'Giren'))), mBody)), mEmpty, mNote)));
  load();
}

window.StokUI = { render: render };
})();
