/* Veri katmanı: Supabase ile tüm konuşma burada yapılır. Arayüz yalnızca window.API'yi kullanır. */
(function () {
  'use strict';
  var C = window.APP_CONFIG || {};
  var configured = !!(C.supabaseUrl && C.supabaseKey && C.loginDomain &&
    !/PROJE-KODU|ANAHTAR|sirketiniz\.com/i.test(C.supabaseUrl + ' ' + C.supabaseKey + ' ' + C.loginDomain));
  var sb = null;

  function client() {
    return window.sbReady.then(function (lib) {
      if (!sb) sb = lib.createClient(C.supabaseUrl, C.supabaseKey, {
        auth: {
          persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
          // Sekmeler arası kilit (Navigator LockManager) bazı tarayıcılarda "immediately failed" ile takılıyor; kilitsiz çalıştır.
          lock: function (name, acquireTimeout, fn) { return fn(); }
        }
      });
      return sb;
    });
  }
  function emailFor(username) {
    var u = String(username || '').trim().toLowerCase();
    return u.indexOf('@') > -1 ? u : u + '@' + String(C.loginDomain).trim().toLowerCase();
  }
  function friendly(e, fallback) {
    var m = String((e && e.message) || '').toLowerCase();
    if (/failed to fetch|networkerror|load failed/.test(m)) return new Error('Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.');
    if (/invalid login credentials/.test(m)) return new Error('Kullanıcı adı veya şifre hatalı');
    if (/email not confirmed/.test(m)) return new Error('Hesap henüz doğrulanmamış. Yöneticiye başvurun.');
    if (/rate limit|too many/.test(m)) return new Error('Çok fazla deneme. Biraz bekleyip tekrar deneyin.');
    if (/jwt|not authenticated|oturum/.test(m)) return new Error('Oturum süresi doldu, yeniden giriş yapın.');
    if (/çalışma yeri adı gerekli/.test(m)) return new Error('Çalışma yeri adını yazın');
    return new Error(fallback || 'Bir hata oluştu, tekrar deneyin');
  }
  function fetchAll(make) { // PostgREST sayfa sınırı (1000) için sayfalama
    var size = 1000, out = [];
    function page(from) {
      return make().range(from, from + size - 1).then(function (r) {
        if (r.error) throw r.error;
        out = out.concat(r.data || []);
        return r.data && r.data.length === size ? page(from + size) : out;
      });
    }
    return page(0);
  }
  function toUser(p, a) {
    return {
      id: p.id, name: p.name, username: p.username, role: p.role, createdAt: p.created_at, phone: p.phone || '', tg: !!p.tg_chat_id,
      ack: a ? { workplace: a.workplace, version: a.version, at: a.agreed_at } : null
    };
  }

  /* Stok: veritabanının Türkçe hata mesajlarını olduğu gibi göster; tablo yoksa kurulum adımını söyle. */
  function stockErr(e, fallback) {
    var code = e && e.code, m = String((e && e.message) || '');
    if (code === '42P01' || code === 'PGRST202' || code === 'PGRST205' || /stock_(products|moves|move|add_product)/.test(m) && /not find|does not exist|schema cache/i.test(m))
      return new Error('Stok tabloları kurulmamış. supabase/stok.sql dosyasını Supabase SQL Editor\'de çalıştırın.');
    if (code === '22023' || code === '42501' || code === 'P0001' || code === '28000') return new Error(m || fallback);
    return friendly(e, fallback);
  }
  function numFix(r) { // numeric sütunlar metin olarak gelebilir
    ['stock', 'min_level', 'qty', 'stock_before', 'stock_after'].forEach(function (k) { if (r[k] != null) r[k] = Number(r[k]); });
    return r;
  }

  var TZ = C.timeZone || 'Europe/Istanbul';
  function dayKey(iso) { // YYYY-MM-DD, şirket saat dilimine göre
    try { return new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ }); } catch (e) { return String(iso).slice(0, 10); }
  }
  /* Onay yalnızca verildiği gün ve güncel kural sürümü için geçerlidir. */
  function ackStatus(u, ver) {
    if (!u.ack) return 'none';
    return (String(u.ack.version).split('|')[0] === ver && dayKey(u.ack.at) === dayKey(new Date().toISOString())) ? 'ok' : 'old';
  }

  /* Onay sürümü "tarih|tür" biçimindedir (örn. 2026-12-01|ofis). */
  var KIND_TR = { saha: 'Saha', ofis: 'Ofis', depo: 'Depo' };
  function ruleLabel(v) {
    var p = String(v == null ? '' : v).split('|');
    return 'v' + p[0] + (p[1] ? ' · ' + (KIND_TR[p[1]] || p[1]) : '');
  }

  window.API = {
    ruleLabel: ruleLabel,
    KIND_TR: KIND_TR,
    configured: configured,
    ackStatus: ackStatus,
    dayKey: dayKey,
    emailFor: emailFor,

    getSession: function () {
      return client().then(function (c) { return c.auth.getSession(); }).then(function (r) { return r.data && r.data.session; });
    },
    login: function (username, password) {
      return client().then(function (c) { return c.auth.signInWithPassword({ email: emailFor(username), password: password }); })
        .then(function (r) { if (r.error) throw friendly(r.error); return r.data.session; });
    },
    logout: function () {
      return client().then(function (c) { return c.auth.signOut(); }).catch(function () {});
    },
    me: function () { // oturumdaki kullanıcının profili ve son onayı
      return client().then(function (c) {
        return c.auth.getSession().then(function (s) {
          var uid = s.data && s.data.session && s.data.session.user.id;
          if (!uid) return null;
          return Promise.all([
            c.from('profiles').select('id,name,username,role,created_at').eq('id', uid).maybeSingle(),
            c.from('latest_ack').select('workplace,version,agreed_at').eq('user_id', uid).maybeSingle()
          ]).then(function (r) {
            if (r[0].error) throw friendly(r[0].error, 'Profil okunamadı. supabase/schema.sql çalıştırıldı mı?');
            if (!r[0].data) return null;
            var user = toUser(r[0].data, r[1].data);
            if (user.role !== 'admin') return user;
            return c.from('profiles').select('id,created_at').eq('role', 'admin').then(function (a) {
              var list = (a.data || []).slice().sort(function (x, y) {
                return String(x.created_at).localeCompare(String(y.created_at)) || String(x.id).localeCompare(String(y.id));
              });
              user.isOwner = !!list.length && list[0].id === user.id; // hesap sahibi: ilk yönetici
              return user;
            });
          });
        });
      });
    },
    acknowledge: function (workplace, version) {
      return client().then(function (c) { return c.rpc('acknowledge', { p_workplace: workplace, p_version: version }); })
        .then(function (r) { if (r.error) throw friendly(r.error, 'Onay kaydedilemedi, tekrar deneyin'); });
    },
    changePassword: function (username, current, next) {
      return client().then(function (c) {
        return c.auth.signInWithPassword({ email: emailFor(username), password: current }).then(function (r) {
          if (r.error) throw new Error('Mevcut şifre hatalı');
          if (String(next || '').length < 8) throw new Error('Yeni şifre en az 8 karakter olmalı');
          return c.auth.updateUser({ password: next });
        }).then(function (r) { if (r.error) throw friendly(r.error, 'Şifre değiştirilemedi'); });
      });
    },

    listWorkplaces: function () {
      return client().then(function (c) {
        return c.from('workplaces').select('id,name,kind').order('name').then(function (r) {
          if (r.error && r.error.code === '42703') return c.from('workplaces').select('id,name').order('name'); // kind sütunu henüz yok
          return r;
        });
      }).then(function (r) { if (r.error) throw r.error; return (r.data || []).map(function (p) { p.kind = p.kind || 'saha'; return p; }); });
    },
    updateWorkplaceKind: function (id, kind) {
      return client().then(function (c) { return c.from('workplaces').update({ kind: kind }).eq('id', id); })
        .then(function (r) { if (r.error) throw friendly(r.error, 'Tür değiştirilemedi. supabase/workplaces.sql dosyasını çalıştırın.'); });
    },
    addWorkplace: function (name, kind) {
      return client().then(function (c) { return c.from('workplaces').insert({ name: name, kind: kind || 'saha' }); }).then(function (r) {
        if (r.error) {
          if (r.error.code === '23505') throw new Error('Bu çalışma yeri zaten listede');
          if (r.error.code === '23514') throw new Error('Ad 2-80 karakter olmalı');
          if (r.error.code === '42P01') throw new Error('workplaces tablosu yok. supabase/workplaces.sql dosyasını çalıştırın.');
          throw friendly(r.error, 'Çalışma yeri eklenemedi');
        }
      });
    },
    deleteWorkplace: function (id) {
      return client().then(function (c) { return c.from('workplaces').delete().eq('id', id); })
        .then(function (r) { if (r.error) throw friendly(r.error, 'Çalışma yeri silinemedi'); });
    },

    /* ----- depo stok takip (supabase/stok.sql) ----- */
    stockProducts: function () {
      return client().then(function (c) {
        return fetchAll(function () { return c.from('stock_products').select('id,name,category,department,unit,stock,min_level,active,sort').order('sort').order('id'); });
      }).then(function (l) { return l.map(numFix); }).catch(function (e) { throw stockErr(e, 'Stok listesi okunamadı'); });
    },
    stockMoves: function (limit) { // limit verilmezse tüm hareketler (Excel için)
      return client().then(function (c) {
        function q() { return c.from('stock_moves').select('id,product_id,product_name,category,unit,kind,qty,stock_before,stock_after,party,note,user_name,created_at').order('created_at', { ascending: false }).order('id', { ascending: false }); }
        return limit ? q().limit(limit).then(function (r) { if (r.error) throw r.error; return r.data || []; }) : fetchAll(q);
      }).then(function (l) { return l.map(numFix); }).catch(function (e) { throw stockErr(e, 'Stok hareketleri okunamadı'); });
    },
    stockMove: function (productId, kind, qty, party, note) {
      return client().then(function (c) { return c.rpc('stock_move', { p_product: productId, p_kind: kind, p_qty: qty, p_party: party || '', p_note: note || '' }); })
        .then(function (r) { if (r.error) throw stockErr(r.error, 'Hareket kaydedilemedi'); return Number(r.data); });
    },
    stockAddProduct: function (p) {
      return client().then(function (c) { return c.rpc('stock_add_product', { p_name: p.name, p_category: p.category, p_department: p.department, p_unit: p.unit, p_min: p.min, p_opening: p.opening }); })
        .then(function (r) { if (r.error) throw stockErr(r.error, 'Ürün eklenemedi'); return r.data; });
    },
    stockUpdateProduct: function (id, fields) {
      return client().then(function (c) { return c.from('stock_products').update(fields).eq('id', id).select('id'); })
        .then(function (r) {
          if (r.error) throw stockErr(r.error, 'Ürün güncellenemedi');
          if (!r.data || !r.data.length) throw new Error('Bu işlem için yönetici yetkisi gerekli');
        });
    },

    /* ----- yönetici ----- */
    tgStatus: function () {
      return client().then(function (c) { return c.rpc('tg_status'); }).then(function (r) {
        if (r.error) { if (r.error.code === 'PGRST202' || r.error.code === '42883') return null; throw friendly(r.error, 'Telegram durumu okunamadı'); }
        return !!r.data;
      });
    },
    tgCode: function () {
      return client().then(function (c) { return c.rpc('tg_link_code'); }).then(function (r) {
        if (r.error) throw friendly(r.error, 'Kod üretilemedi. supabase/telegram.sql çalıştırıldı mı?');
        return r.data;
      });
    },
    tgUnlink: function () {
      return client().then(function (c) { return c.rpc('tg_unlink'); }).then(function (r) { if (r.error) throw friendly(r.error, 'Bağlantı kaldırılamadı'); });
    },
    sendReminders: function (ids) {
      return client().then(function (c) { return c.functions.invoke('send-reminders', { body: { ids: ids || null } }); }).then(function (r) {
        if (!r.error) return r.data;
        var ctx = r.error.context;
        if (ctx && typeof ctx.json === 'function') return ctx.json().then(function (j) { throw new Error((j && j.error) || 'Gönderilemedi'); }, function () { throw new Error('Gönderilemedi. send-reminders işlevi kurulu mu?'); });
        throw new Error('Gönderilemedi. send-reminders işlevi kurulu mu?');
      });
    },
    setPhone: function (id, phone) {
      return client().then(function (c) { return c.rpc('admin_set_phone', { p_user: id, p_phone: phone || '' }); }).then(function (r) {
        if (r.error) {
          if (r.error.code === 'PGRST202' || r.error.code === '42883') throw new Error('Telefon özelliği kurulmamış. supabase/phones.sql dosyasını SQL Editor\'de çalıştırın.');
          throw new Error(r.error.message || 'Telefon kaydedilemedi');
        }
        return r.data;
      });
    },
    listEmployees: function () {
      return client().then(function (c) {
        return Promise.all([
          fetchAll(function () { return c.from('profiles').select('id,name,username,role,created_at,phone,tg_chat_id').order('name'); })
            .catch(function (e) { // telegram.sql / phones.sql henüz çalıştırılmadıysa eksik sütunsuz oku
              if (!(e && (e.code === '42703' || /phone|tg_chat_id/.test(String(e.message || ''))))) throw e;
              return fetchAll(function () { return c.from('profiles').select('id,name,username,role,created_at,phone').order('name'); })
                .catch(function (e2) {
                  if (e2 && (e2.code === '42703' || /phone/.test(String(e2.message || '')))) return fetchAll(function () { return c.from('profiles').select('id,name,username,role,created_at').order('name'); });
                  throw e2;
                });
            }),
          fetchAll(function () { return c.from('latest_ack').select('user_id,workplace,version,agreed_at').order('user_id'); })
        ]);
      }).then(function (r) {
        var byUser = {}; r[1].forEach(function (a) { byUser[a.user_id] = a; });
        var owner = r[0].filter(function (p) { return p.role === 'admin'; }).sort(function (x, y) {
          return String(x.created_at).localeCompare(String(y.created_at)) || String(x.id).localeCompare(String(y.id));
        })[0];
        return r[0].map(function (p) { var u = toUser(p, byUser[p.id]); u.isOwner = !!owner && owner.id === p.id; return u; });
      }).catch(function (e) { throw friendly(e, 'Liste okunamadı'); });
    },
    history: function () {
      return client().then(function (c) {
        return fetchAll(function () { return c.from('acknowledgements').select('id,user_id,workplace,version,agreed_at').order('agreed_at', { ascending: false }).order('id', { ascending: false }); });
      }).catch(function (e) { throw friendly(e, 'Onay geçmişi okunamadı'); });
    },
    admin: function (action, payload) {
      var body = Object.assign({ action: action }, payload || {});
      var timer, limit = new Promise(function (_, rej) {
        timer = setTimeout(function () { rej(new Error('Sunucudan yanıt gelmedi (30 sn). Supabase → Edge Functions → işlevin kodunu ve Logs bölümünü kontrol edin.')); }, 30000);
      });
      var call = client().then(function (c) { return c.functions.invoke('admin-users', { body: body }); });
      return Promise.race([call, limit]).then(function (r) { clearTimeout(timer); return r; }, function (e) { clearTimeout(timer); throw e; }).then(function (r) {
        if (!r.error) return r.data;
        var ctx = r.error.context;
        if (ctx && typeof ctx.json === 'function') {
          return ctx.json().then(function (j) {
            if (j && j.error) throw new Error(j.error);
            var m = String((j && (j.message || j.msg)) || '');
            if (/jwt/i.test(m)) throw new Error('Supabase isteği reddetti (' + m + '). admin-users işlevinde «Verify JWT» seçeneğini kapatın.');
            if (/not.?found/i.test(m) || (j && j.code === 'NOT_FOUND')) throw new Error('admin-users işlevi bulunamadı. Adı tam olarak admin-users olmalı ve yayımlanmış olmalı.');
            throw new Error('İşlem başarısız' + (m ? ' (' + m + ')' : ' (HTTP ' + ctx.status + ')'));
          }, function () { throw new Error('İşlem başarısız (HTTP ' + ctx.status + ')'); });
        }
        if (/not found|404/i.test(String(r.error.message))) throw new Error('admin-users fonksiyonu bulunamadı. README 5. adımı uygulayın.');
        throw friendly(r.error, 'İşlem başarısız');
      });
    }
  };
})();
