/* Смартик — движок страницы теста (Telegram Mini App).
   Режимы: внутри Telegram (результаты уходят на сервер) и демо (?demo=1 или открыто в обычном браузере). */
(function () {
  'use strict';
  var CFG = window.SMARTIK_CONFIG || {};
  var tg = window.Telegram && window.Telegram.WebApp;
  var params = new URLSearchParams(location.search);
  var DEMO = params.get('demo') === '1' || !tg || !tg.initData;
  var SOFT_MS = (CFG.SOFT_TIMER_SEC || 180) * 1000;
  var app = document.getElementById('app');

  var S = { grade: Number(params.get('g')) || 4, bank: null, name: '', attemptId: '', done: {}, blocks: [], cur: null };

  /* ---------- помощники для проверки ---------- */
  var H = {
    n: function (v) {
      if (v && typeof v === 'object' && !Array.isArray(v)) v = v.v;
      if (v === undefined || v === null) return NaN;
      var s = String(v).replace(/\s/g, '').replace(',', '.');
      if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
      return Number(s);
    },
    t: function (v) { return String(v || '').toLowerCase().replace(/ё/g, 'е').replace(/[\s.,!?;:«»"]/g, ''); },
    r: function (step, goal, ok, note) { return { step: step, goal: goal, res: ok ? 'ok' : 'wrong', note: note || '' }; },
    oneDigitOff: function (a, b) {
      var x = String(a), y = String(b);
      if (x.length !== y.length) return false;
      var d = 0;
      for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) d++;
      return d === 1;
    },
    segments: function (word, cuts) {
      var c = (cuts || []).slice().sort(function (a, b) { return a - b; });
      var out = [], prev = 0;
      c.forEach(function (p) { out.push(word.slice(prev, p)); prev = p; });
      out.push(word.slice(prev));
      return out;
    }
  };

  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function strip(html) { var d = document.createElement('div'); d.innerHTML = html; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
  var LET = ['А', 'Б', 'В', 'Г', 'Д', 'Е'];

  /* ---------- хранение прогресса ---------- */
  function key(k) { return 'smartik_' + (S.attemptId || 'demo') + '_' + k; }
  function save(k, v) { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch (e) { } }
  function load(k) { try { return JSON.parse(localStorage.getItem(key(k))); } catch (e) { return null; } }
  function drop(k) { try { localStorage.removeItem(key(k)); } catch (e) { } }

  /* ---------- связь с сервером ---------- */
  function api(action, data) {
    var body = Object.assign({ action: action, initData: tg ? tg.initData : '' }, data || {});
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }

  /* ---------- запуск ---------- */
  function start() {
    if (tg) {
      try { tg.ready(); tg.expand(); if (tg.disableVerticalSwipes) tg.disableVerticalSwipes(); } catch (e) { }
    }
    if (DEMO) {
      S.bank = window.SMARTIK_BANKS[S.grade];
      if (!S.bank) return fatal('Для ' + S.grade + ' класса диагностика пока не готова.');
      S.name = 'Гость (демо)';
      S.attemptId = 'demo' + S.grade;
      S.blocks = S.bank.blocks.map(function (b) { return b.id; });
      S.done = load('done') || {};
      return home();
    }
    api('state').then(function (st) {
      if (!st.ok) return fatal(st.message || 'Не получилось загрузить диагностику.');
      S.name = st.name; S.grade = st.grade; S.attemptId = st.attemptId;
      S.bank = window.SMARTIK_BANKS[S.grade];
      if (!S.bank) return fatal('Для ' + S.grade + ' класса диагностика пока не готова. ' + (CFG.TEACHER || '') + ' свяжется с вами.');
      S.blocks = st.blocks;
      S.done = {};
      (st.done || []).forEach(function (b) { S.done[b] = true; });
      var pending = load('pending');
      if (pending && !S.done[pending.block.id]) return sendBlock(pending);
      if (st.status === 'done') return finish();
      home();
    }).catch(function () { fatal('Нет связи с сервером. Проверь интернет и открой Смартика ещё раз.'); });
  }

  function fatal(msg) {
    app.innerHTML = '<div class="center"><div class="owl big">🦉</div><div class="card">' + esc(msg) + '</div></div>';
  }

  function blockById(id) { return S.bank.blocks.filter(function (b) { return b.id === id; })[0]; }

  /* ---------- главный экран ---------- */
  function home() {
    if (tg && tg.disableClosingConfirmation) try { tg.disableClosingConfirmation(); } catch (e) { }
    var left = S.blocks.filter(function (id) { return !S.done[id]; });
    if (!left.length) return finish();
    var first = Object.keys(S.done).length === 0;
    var h = '<div class="bubble"><div class="owl">🦉</div><div class="say">' +
      (first ? 'Привет, <b>' + esc(S.name.split(' ')[0]) + '</b>! Я Смартик. Давай посмотрим, что ты уже знаешь. Это не контрольная — оценок не будет.<br><br>Выбери, с чего начнём:' :
        'Отлично! Выбери следующий предмет. Можно сделать перерыв и вернуться позже — я всё запомню.') + '</div></div>';
    S.blocks.forEach(function (id) {
      var b = blockById(id);
      if (!b) return;
      var done = !!S.done[id];
      var inProg = !done && load('cur_' + id);
      h += '<button class="block-card' + (done ? ' done' : '') + '" data-b="' + id + '"' + (done ? ' disabled' : '') + '>' +
        '<span class="ic">' + b.icon + '</span><span><div class="nm">' + b.title + '</div><div class="muted">около ' + b.minutes + ' минут</div></span>' +
        '<span class="st">' + (done ? '✅ готово' : inProg ? 'продолжить' : '') + '</span></button>';
    });
    if (!first) h += '<p class="muted" style="text-align:center">Чтобы сделать перерыв, просто закрой окно. Потом снова нажми «Начать диагностику» в чате.</p>';
    app.innerHTML = h;
    app.querySelectorAll('[data-b]').forEach(function (el) {
      el.onclick = function () { openBlock(el.getAttribute('data-b')); };
    });
    if (DEMO) app.insertAdjacentHTML('beforeend', '<button class="btn ghost small" id="reset">Демо: начать заново</button>');
    var rs = document.getElementById('reset');
    if (rs) rs.onclick = function () { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('smartik_demo') === 0) localStorage.removeItem(k); }); location.reload(); };
  }

  /* ---------- блок ---------- */
  function openBlock(id) {
    var b = blockById(id);
    var saved = load('cur_' + id);
    if (saved) { S.cur = saved; return showStep(); }
    app.innerHTML = '<div class="center"><div style="font-size:60px">' + b.icon + '</div><h1>' + b.title + '</h1>' +
      '<div class="card">' + b.intro + '<p class="muted">Около ' + b.minutes + ' минут. Если задание трудное — ничего страшного, делай как думаешь.</p></div></div>' +
      '<div class="bottom"><button class="btn" id="go">Начать</button></div>';
    document.getElementById('go').onclick = function () {
      S.cur = {
        block: id, phase: 'main', queue: b.tasks.map(function (t) { return t.id; }), qi: 0, si: {},
        answers: {}, taskMs: {}, stepMs: {}, skipped: [], softShown: {}, startedAt: new Date().toISOString(),
        order: Object.keys(S.done).length + 1, clar: [], ci: 0, csi: 0, clarAns: {}
      };
      save('cur_' + id, S.cur);
      showStep();
    };
  }

  function curBlock() { return blockById(S.cur.block); }
  function taskById(id) { return curBlock().tasks.filter(function (t) { return t.id === id; })[0]; }

  var stepT0 = 0, softTimer = null;

  function currentUnit() {
    var c = S.cur;
    if (c.phase === 'main') {
      var t = taskById(c.queue[c.qi]);
      var si = c.si[t.id] || 0;
      return { task: t, step: t.steps[si], si: si, ans: (c.answers[t.id] = c.answers[t.id] || {}), main: true };
    }
    var g = c.clar[c.ci];
    var ct = curBlock().clarify[g];
    var a = (c.clarAns[g] = c.clarAns[g] || {});
    return { task: ct, step: ct.steps[c.csi], si: c.csi, ans: a, main: false, goal: g };
  }

  function showStep() {
    var c = S.cur, b = curBlock();
    if (tg && tg.enableClosingConfirmation) try { tg.enableClosingConfirmation(); } catch (e) { }
    if (c.phase === 'main' && c.qi >= c.queue.length) return afterMain();
    if (c.phase === 'clarify' && c.ci >= c.clar.length) return finishBlock();
    var u = currentUnit();
    var total = c.phase === 'main' ? b.tasks.length : c.clar.length;
    var doneN = c.phase === 'main' ? countDoneTasks() : c.ci;
    var h = '<div class="top"><span style="font-size:24px">' + b.icon + '</span><span class="title">' + b.title +
      (c.phase === 'clarify' ? ' · ещё немного' : '') + '</span><span class="muted">' + (doneN + 1) + ' из ' + total + '</span></div>' +
      '<div class="progress"><div style="width:' + Math.round(100 * doneN / total) + '%"></div></div>';
    if (u.main) {
      h += '<h2>' + esc(u.task.title) + (u.task.steps.length > 1 ? ' <span class="muted">· шаг ' + (u.si + 1) + ' из ' + u.task.steps.length + '</span>' : '') + '</h2>';
    } else if (c.ci === 0 && u.si === 0) {
      h += '<div class="bubble"><div class="owl">🦉</div><div class="say">Ещё несколько коротких заданий!</div></div>';
    }
    h += contextHtml(u);
    h += '<div class="prompt">' + u.step.prompt + '</div>';
    if (u.step.audio || (u.task.audio && u.si === 0)) h += '<button class="audio" data-audio="' + esc(u.step.audio || u.task.audio) + '">🔊</button>';
    h += '<div id="inp"></div><div id="soft"></div>';
    h += '<div class="bottom"><button class="btn" id="next">Дальше</button></div>';
    app.innerHTML = h;
    window.scrollTo(0, 0);
    renderInput(u);
    bindContext(u);
    app.querySelectorAll('[data-audio]').forEach(function (el) { el.onclick = function () { new Audio(el.getAttribute('data-audio')).play(); }; });
    document.getElementById('next').onclick = function () { next(u); };
    stepT0 = Date.now();
    clearInterval(softTimer);
    if (u.main) softTimer = setInterval(function () { checkSoft(u); }, 5000);
  }

  function countDoneTasks() {
    var c = S.cur, n = 0;
    curBlock().tasks.forEach(function (t) { if ((c.si[t.id] || 0) >= t.steps.length) n++; });
    return n;
  }

  function addTime(u) {
    var dt = Date.now() - stepT0;
    if (u.main) {
      S.cur.taskMs[u.task.id] = (S.cur.taskMs[u.task.id] || 0) + dt;
      var k = u.task.id + '/' + u.step.id;
      S.cur.stepMs[k] = (S.cur.stepMs[k] || 0) + dt;
    }
    stepT0 = Date.now();
  }

  function checkSoft(u) {
    var c = S.cur;
    var spent = (c.taskMs[u.task.id] || 0) + (Date.now() - stepT0);
    if (spent < SOFT_MS || c.softShown[u.task.id + (c.skipped.indexOf(u.task.id) >= 0 ? '2' : '1')]) return;
    var second = c.skipped.indexOf(u.task.id) >= 0;
    if (second && spent < SOFT_MS * 2) return;
    c.softShown[u.task.id + (second ? '2' : '1')] = true;
    var el = document.getElementById('soft');
    if (!el) return;
    el.innerHTML = '<div class="soft">🦉 ' + (second ? 'Если не получается — можно перейти дальше без ответа.' : 'Задание трудное? Можно пропустить его и вернуться в конце.') +
      '<button class="btn small" id="skip">' + (second ? 'Дальше без ответа' : 'Пропустить и вернуться позже') + '</button></div>';
    document.getElementById('skip').onclick = function () {
      addTime(u);
      if (second) { c.si[u.task.id] = u.task.steps.length; c.qi++; }
      else { c.skipped.push(u.task.id); c.queue.splice(c.qi, 1); c.queue.push(u.task.id); }
      save('cur_' + c.block, c);
      showStep();
    };
  }

  function next(u) {
    var c = S.cur;
    var v = u.ans[u.step.id];
    if (isEmpty(v) && !u._asked) {
      return ask('Ты не ответил(а). Перейти дальше?', function (yes) { if (yes) { u._asked = true; next(u); } });
    }
    addTime(u);
    if (u.main) {
      c.si[u.task.id] = u.si + 1;
      if (c.si[u.task.id] >= u.task.steps.length) c.qi++;
    } else {
      c.csi++;
      if (c.csi >= u.task.steps.length) { c.ci++; c.csi = 0; }
    }
    save('cur_' + c.block, c);
    showStep();
  }

  function ask(msg, cb) {
    if (tg && !DEMO && tg.showConfirm) { try { return tg.showConfirm(msg, cb); } catch (e) { } }
    cb(window.confirm(msg));
  }

  function isEmpty(v) {
    if (v === undefined || v === null || v === '') return true;
    if (Array.isArray(v)) return !v.some(function (x) { return x !== undefined && x !== null && x !== '' && x !== -1; });
    if (typeof v === 'object') {
      if ('v' in v) return v.v === '' || v.v === undefined;
      if ('cuts' in v) return false;
      return Object.keys(v).length === 0;
    }
    return false;
  }

  /* ---------- текст задания ---------- */
  function contextHtml(u) {
    var h = '';
    var texts = u.task.texts || [];
    if (texts.length) {
      var picking = u.step.type === 'pick' && u.step.text;
      var gapping = u.step.type === 'gaps';
      if (!picking && !gapping) {
        var collapse = (texts.length > 1 || texts[0] !== 'ru') && !(u.task.read || u.si === 0);
        h += '<div class="ctx' + (collapse ? ' collapsed' : '') + '" id="ctx"><div class="body">' +
          texts.map(function (t) { return renderText(t, {}); }).join('') + '</div>' +
          (collapse ? '<button class="toggle" id="tgl">Показать текст целиком ▾</button>' : '') + '</div>';
      }
    }
    if (u.task.html) h += '<div class="ctx">' + u.task.html + '</div>';
    return h;
  }

  function bindContext() {
    var t = document.getElementById('tgl');
    if (t) t.onclick = function () { document.getElementById('ctx').classList.remove('collapsed'); t.remove(); };
  }

  function blockAns(taskId) { return (S.cur && S.cur.answers[taskId]) || {}; }

  // opts: {gaps: {active, values}, pick: {sentences, mode, selected}}
  function renderText(id, opts) {
    var T = S.bank.texts[id];
    var gapVals = (opts.gaps && opts.gaps.values) || blockAns('Р1')['1.1'] || {};
    var endIdx = blockAns('Р2')['2.2'];
    var endSign = endIdx === undefined ? ' ⬚' : ['.', '?', '!'][endIdx];
    var si = 0;
    var h = T.title ? '<div class="ttl">' + T.title + '</div>' : '';
    T.paras.forEach(function (para) {
      h += T.poem ? '<div class="stanza poem">' : '<p>';
      para.forEach(function (sent) {
        si++;
        var sid = id + ':' + si;
        var sentPick = opts.pick && opts.pick.mode === 'sentence';
        var wordPick = opts.pick && opts.pick.mode !== 'sentence' && (!opts.pick.sentences || opts.pick.sentences.indexOf(sid) >= 0);
        var words = sent.split(' ').map(function (w, wi) {
          var html = esc(w).replace(/\{(\d)\}/g, function (m, n) {
            var v = gapVals[n];
            if (opts.gaps) {
              var cls = 'gap' + (opts.gaps.active === Number(n) ? ' active' : '') + (v ? ' filled' : '');
              return '<span class="' + cls + '" data-gap="' + n + '">' + (v ? (v === '—' ? '∅' : v) : '&nbsp;') + '</span>';
            }
            if (!v) return '..';
            return v === '—' ? '' : v;
          }).replace('{e}', endSign);
          if (wordPick) {
            var tid = sid + ':' + wi;
            var on = opts.pick.selected.indexOf(tid) >= 0;
            return '<span class="w pickable' + (on ? ' picked' : '') + '" data-tok="' + tid + '">' + html + '</span>';
          }
          return html;
        }).join(' ');
        if (T.numbered) words = '<span class="snum">(' + si + ')</span> ' + words;
        if (sentPick) {
          var on2 = opts.pick.selected.indexOf(sid) >= 0;
          words = '<span class="sent pickable' + (on2 ? ' picked' : '') + '" data-tok="' + sid + '">' + words + '</span>';
        }
        h += T.poem ? '<p>' + words + '</p>' : words + ' ';
      });
      h += T.poem ? '</div>' : '</p>';
    });
    if (T.notes) h += '<div class="notes">' + T.notes + '</div>';
    return h;
  }

  /* ---------- поля ответа ---------- */
  function renderInput(u) {
    var box = document.getElementById('inp');
    var st = u.step, A = u.ans, id = st.id;
    var set = function (v) { A[id] = v; save('cur_' + S.cur.block, S.cur); };
    var h = '';
    switch (st.type) {
      case 'number': {
        var v = A[id] || { v: '' };
        h = '<div class="field">' + (st.label ? '<label>' + st.label + '</label>' : '') +
          '<input class="num" inputmode="numeric" id="f0" value="' + esc(v.v) + '" autocomplete="off">' + (st.suffix ? '<span>' + st.suffix + '</span>' : '') + '</div>';
        if (st.units) h += '<div class="chips" id="units">' + st.units.map(function (un) { return '<button class="chip' + (v.unit === un ? ' sel' : '') + '" data-u="' + un + '">' + un + '</button>'; }).join('') + '</div>';
        if (st.extra) h += '<div class="extra"><div class="muted">' + st.extra.title + '</div>' + st.extra.fields.map(function (f, i) {
          return '<div class="field"><label>' + f + '</label><input class="num" inputmode="numeric" data-x="' + i + '" value="' + esc((v.extra || [])[i] || '') + '"></div>';
        }).join('') + '</div>';
        box.innerHTML = h;
        var upd = function () {
          var o = { v: document.getElementById('f0').value.trim() };
          var su = box.querySelector('#units .sel');
          if (st.units) o.unit = su ? su.getAttribute('data-u') : '';
          if (st.extra) o.extra = Array.prototype.map.call(box.querySelectorAll('[data-x]'), function (x) { return x.value.trim(); });
          set(o);
        };
        box.querySelectorAll('input').forEach(function (i) { i.oninput = upd; });
        box.querySelectorAll('[data-u]').forEach(function (b) {
          b.onclick = function () { box.querySelectorAll('[data-u]').forEach(function (x) { x.classList.remove('sel'); }); b.classList.add('sel'); upd(); };
        });
        break;
      }
      case 'fields': {
        var vals = A[id] || [];
        h = '<div class="' + (st.compact ? 'grid-fields' : '') + '">' + st.fields.map(function (f, i) {
          return '<div class="field">' + (f.label ? '<label>' + f.label + '</label>' : '') + '<input class="num" inputmode="numeric" data-i="' + i + '" value="' + esc(vals[i] || '') + '" autocomplete="off">' + (f.suffix ? '<span>' + f.suffix + '</span>' : '') + '</div>';
        }).join('') + '</div>';
        box.innerHTML = h;
        box.querySelectorAll('input').forEach(function (inp) {
          inp.oninput = function () { set(Array.prototype.map.call(box.querySelectorAll('input'), function (x) { return x.value.trim(); })); };
        });
        break;
      }
      case 'text': {
        box.innerHTML = '<input class="txt" id="f0" autocomplete="off" autocapitalize="off" value="' + esc(A[id] || '') + '">';
        document.getElementById('f0').oninput = function (e) { set(e.target.value.trim()); };
        break;
      }
      case 'open': {
        box.innerHTML = '<textarea id="f0" placeholder="Напиши здесь…">' + esc(A[id] || '') + '</textarea>';
        document.getElementById('f0').oninput = function (e) { set(e.target.value); };
        break;
      }
      case 'choice': {
        var cv = A[id];
        h = '<div class="' + (st.big ? 'opts-big' : '') + '">' + st.options.map(function (o, i) {
          return '<button class="opt' + (cv === i ? ' sel' : '') + '" data-i="' + i + '">' + (st.letters ? '<span class="let">' + LET[i] + '</span>' : '') + '<span>' + o + '</span></button>';
        }).join('') + '</div>';
        box.innerHTML = h;
        box.querySelectorAll('[data-i]').forEach(function (b) {
          b.onclick = function () { set(Number(b.getAttribute('data-i'))); renderInput(u); };
        });
        break;
      }
      case 'multi': {
        var mv = A[id] || [];
        h = '<p class="muted">Выбрано ' + mv.length + ' из ' + st.pick + '</p>' + st.options.map(function (o, i) {
          return '<button class="opt' + (mv.indexOf(i) >= 0 ? ' sel' : '') + '" data-i="' + i + '"><span>' + o + '</span></button>';
        }).join('');
        box.innerHTML = h;
        box.querySelectorAll('[data-i]').forEach(function (b) {
          b.onclick = function () {
            var i = Number(b.getAttribute('data-i'));
            var arr = (A[id] || []).slice();
            var k = arr.indexOf(i);
            if (k >= 0) arr.splice(k, 1); else { if (arr.length >= st.pick) arr.shift(); arr.push(i); }
            set(arr); renderInput(u);
          };
        });
        break;
      }
      case 'order': {
        var ov = A[id] || [];
        if (st.expr) {
          h = '<div class="ctx"><div class="expr">' + st.expr.map(function (t) {
            if (typeof t === 'string') return esc(t);
            var n = ov.indexOf(t.i);
            return '<button class="op' + (n >= 0 ? ' on' : '') + '" data-i="' + t.i + '"><span class="n">' + (n >= 0 ? n + 1 : '') + '</span>' + esc(t.t) + '</button>';
          }).join('') + '</div></div>';
        } else {
          h = st.items.map(function (it, i) {
            var n = ov.indexOf(i);
            return '<button class="opt' + (n >= 0 ? ' sel' : '') + '" data-i="' + i + '"><span class="badge' + (n >= 0 ? '' : ' empty') + '">' + (n >= 0 ? n + 1 : '') + '</span><span>' + esc(it) + '</span></button>';
          }).join('');
        }
        h += '<button class="btn ghost small" id="clr">Начать заново</button>';
        box.innerHTML = h;
        box.querySelectorAll('[data-i]').forEach(function (b) {
          b.onclick = function () {
            var i = Number(b.getAttribute('data-i'));
            var arr = (A[id] || []).slice();
            var k = arr.indexOf(i);
            if (k >= 0) arr.splice(k, 1); else arr.push(i);
            set(arr); renderInput(u);
          };
        });
        document.getElementById('clr').onclick = function () { set([]); renderInput(u); };
        break;
      }
      case 'bins': {
        var bv = A[id] || st.items.map(function () { return -1; });
        var sel = u._sel === undefined ? -1 : u._sel;
        var chip = function (i) { return '<button class="chip' + (sel === i ? ' picked' : '') + '" data-c="' + i + '">' + esc(st.items[i]) + '</button>'; };
        h = '<div class="pool" data-bin="-1">' + st.items.map(function (_, i) { return bv[i] === -1 || bv[i] === undefined || bv[i] === null ? chip(i) : ''; }).join('') +
          (st.optional ? '' : '') + '</div>';
        h += '<div class="bins' + (st.bins.length <= 4 ? ' wide' : '') + '">' + st.bins.map(function (bn, j) {
          return '<div class="bin' + (sel >= 0 ? ' target' : '') + '" data-bin="' + j + '"><div class="bn">' + esc(bn) + '</div>' +
            st.items.map(function (_, i) { return bv[i] === j ? chip(i) : ''; }).join('') + '</div>';
        }).join('') + '</div>';
        if (sel >= 0) h += '<p class="hint" style="text-align:center">Теперь нажми на ' + (st.optional ? 'строку или на поле с карточками' : 'столбик') + '</p>';
        box.innerHTML = h;
        box.querySelectorAll('[data-c]').forEach(function (c) {
          c.onclick = function (e) { e.stopPropagation(); var i = Number(c.getAttribute('data-c')); u._sel = sel === i ? -1 : i; renderInput(u); };
        });
        box.querySelectorAll('[data-bin]').forEach(function (bn) {
          bn.onclick = function () {
            if (sel < 0) return;
            var arr = (A[id] || st.items.map(function () { return -1; })).slice();
            arr[sel] = Number(bn.getAttribute('data-bin'));
            u._sel = -1; set(arr); renderInput(u);
          };
        });
        break;
      }
      case 'rows': {
        var rv = A[id] || [];
        h = st.rows.map(function (r, ri) {
          return '<div class="row"><div class="lbl">' + esc(r.label) + '</div><div class="chips">' + r.options.map(function (o, oi) {
            return '<button class="chip' + (rv[ri] === oi ? ' sel' : '') + '" data-r="' + ri + '" data-o="' + oi + '">' + esc(o) + '</button>';
          }).join('') + '</div></div>';
        }).join('');
        box.innerHTML = h;
        box.querySelectorAll('[data-r]').forEach(function (b) {
          b.onclick = function () {
            var arr = (A[id] || []).slice();
            arr[Number(b.getAttribute('data-r'))] = Number(b.getAttribute('data-o'));
            set(arr); renderInput(u);
          };
        });
        break;
      }
      case 'pick': {
        var pv = A[id] || [];
        var toggle = function (tok) {
          var arr = (A[id] || []).slice();
          var k = arr.indexOf(tok);
          if (k >= 0) arr.splice(k, 1); else { if (st.max === 1) arr = []; arr.push(tok); }
          set(arr); renderInput(u);
        };
        if (st.tokens) {
          box.innerHTML = '<div class="ctx"><div class="chips" style="justify-content:center">' + st.tokens.map(function (t, i) {
            return '<button class="chip' + (pv.indexOf(i) >= 0 ? ' picked' : '') + '" data-t="' + i + '" style="font-size:20px">' + esc(t) + '</button>';
          }).join('') + '</div></div>';
          box.querySelectorAll('[data-t]').forEach(function (b) { b.onclick = function () { toggle(Number(b.getAttribute('data-t'))); }; });
        } else {
          var srcs = Array.isArray(st.text) ? st.text : [st.text];
          box.innerHTML = '<div class="ctx">' + srcs.map(function (t) {
            return renderText(t, { pick: { sentences: st.sentences, mode: st.mode || 'word', selected: pv } });
          }).join('') + '</div>' + (st.max === 1 ? '' : '<p class="hint">Нажми ещё раз, чтобы снять выбор.</p>');
          box.querySelectorAll('[data-tok]').forEach(function (b) { b.onclick = function () { toggle(b.getAttribute('data-tok')); }; });
        }
        break;
      }
      case 'gaps': {
        var gv = A[id] || {};
        var gaps = S.bank.gaps;
        var nums = Object.keys(gaps).map(Number);
        if (u._gap === undefined) u._gap = nums.filter(function (n) { return !gv[n]; })[0] || nums[0];
        var act = u._gap;
        h = '<div class="ctx">' + renderText(st.text, { gaps: { active: act, values: gv } }) + '</div>';
        h += '<div class="gap-picker"><div class="muted">Пропуск ' + act + ' из ' + nums.length + '</div><div class="opts-big">' +
          gaps[act].opts.map(function (o) { return '<button class="opt' + (gv[act] === o ? ' sel' : '') + '" data-o="' + o + '">' + o + '</button>'; }).join('') + '</div></div>';
        box.innerHTML = h;
        box.querySelectorAll('[data-gap]').forEach(function (g) { g.onclick = function () { u._gap = Number(g.getAttribute('data-gap')); renderInput(u); }; });
        box.querySelectorAll('[data-o]').forEach(function (b) {
          b.onclick = function () {
            var o = Object.assign({}, A[id] || {});
            o[act] = b.getAttribute('data-o');
            set(o);
            var nextGap = nums.filter(function (n) { return !o[n]; })[0];
            u._gap = nextGap || act;
            renderInput(u);
          };
        });
        break;
      }
      case 'morph': {
        var mv2 = A[id] || { cuts: [], labels: [] };
        var w = st.word;
        h = '<div class="morph">';
        for (var i = 0; i < w.length; i++) {
          if (i > 0) h += '<button class="cut' + (mv2.cuts.indexOf(i) >= 0 ? ' on' : '') + '" data-cut="' + i + '"></button>';
          h += '<span class="l">' + w[i] + '</span>';
        }
        h += '</div><div class="segs">' + H.segments(w, mv2.cuts).map(function (sg, si) {
          return '<div class="seg"><div class="s">' + sg + '</div><select data-s="' + si + '"><option value="">что это?</option>' +
            st.parts.map(function (p) { return '<option' + (mv2.labels[si] === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select></div>';
        }).join('') + '</div>';
        box.innerHTML = h;
        box.querySelectorAll('[data-cut]').forEach(function (c) {
          c.onclick = function () {
            var p = Number(c.getAttribute('data-cut'));
            var o = { cuts: mv2.cuts.slice(), labels: [] };
            var k = o.cuts.indexOf(p);
            if (k >= 0) o.cuts.splice(k, 1); else o.cuts.push(p);
            o.cuts.sort(function (a, b) { return a - b; });
            set(o); renderInput(u);
          };
        });
        box.querySelectorAll('[data-s]').forEach(function (s) {
          s.onchange = function () {
            var curM = A[id] || mv2;
            var o = { cuts: curM.cuts.slice(), labels: curM.labels.slice() };
            o.labels[Number(s.getAttribute('data-s'))] = s.value;
            set(o);
          };
        });
        break;
      }
    }
  }

  /* ---------- формат ответа для педагога ---------- */
  function fmt(st, v) {
    if (isEmpty(v)) return '— (нет ответа)';
    switch (st.type) {
      case 'number': return v.v + (v.unit ? ' ' + v.unit : st.suffix ? ' ' + st.suffix : '') + (v.extra && v.extra.some(Boolean) ? ' [действия: ' + v.extra.map(function (x) { return x || '—'; }).join(', ') + ']' : '');
      case 'fields': return st.fields.map(function (f, i) { return (f.label ? f.label + ' ' : '') + (v[i] || '—'); }).join('; ');
      case 'choice': return (st.letters ? LET[v] + '. ' : '') + strip(st.options[v]);
      case 'multi': return v.map(function (i) { return strip(st.options[i]); }).join(', ');
      case 'order': return v.map(function (i) { return st.items[i]; }).join(' → ');
      case 'bins': return st.items.map(function (it, i) { return it + ' → ' + (v[i] >= 0 ? st.bins[v[i]] : 'не использовано'); }).join('; ');
      case 'rows': return st.rows.map(function (r, i) { return r.label + ': ' + (v[i] !== undefined && v[i] !== null ? r.options[v[i]] : '—'); }).join('; ');
      case 'gaps': return Object.keys(S.bank.gaps).map(function (n) { return n + '-' + (v[n] || '?'); }).join(', ');
      case 'pick':
        if (st.tokens) return v.map(function (i) { return st.tokens[i]; }).join(', ');
        return v.map(tokenText).join(', ');
      case 'morph': return H.segments(st.word, v.cuts).map(function (s, i) { return s + '(' + (v.labels[i] || '?') + ')'; }).join(' | ');
      default: return String(v);
    }
  }

  function tokenText(tid) {
    var p = tid.split(':');
    var T = S.bank.texts[p[0]];
    var all = [];
    T.paras.forEach(function (para) { para.forEach(function (s) { all.push(s); }); });
    var sent = (all[Number(p[1]) - 1] || '').replace(/\{\d\}/g, '..').replace('{e}', '');
    if (p.length === 2) return '«' + sent + '»';
    return (sent.split(' ')[Number(p[2])] || '').replace(/[.,!?:;«»]/g, '');
  }

  /* ---------- подсчёт результатов ---------- */
  function scoreMain() {
    var c = S.cur, b = curBlock();
    var rows = [];
    b.tasks.forEach(function (t) {
      var a = c.answers[t.id] || {};
      var rs = t.score(a, H, c.answers) || [];
      rs.forEach(function (r) {
        var stepIds = stepsFor(t, String(r.step));
        var st = stepIds[0];
        var ansTxt = r.shown || stepIds.map(function (s) { return (stepIds.length > 1 ? s.id + ': ' : '') + fmt(s, a[s.id]); }).join(' / ');
        var sec = Math.round(stepIds.reduce(function (sum, s) { return sum + (c.stepMs[t.id + '/' + s.id] || 0); }, 0) / 1000);
        rows.push({ task: t.id, step: String(r.step), goal: r.goal, res: r.res, note: r.note || '', q: strip(st.prompt), ans: ansTxt, sec: sec, criteria: st.criteria || '' });
      });
    });
    return rows;
  }

  // «1.5» → [шаг 1.5]; «4.1–4.2» → [4.1, 4.2]; «6.1–6.3» → [6.1, 6.2, 6.3]; «1.1 (1, 3, 4)» → [1.1]
  function stepsFor(t, s) {
    var idx = function (id) { for (var i = 0; i < t.steps.length; i++) if (t.steps[i].id === id) return i; return -1; };
    var m = s.match(/^(\S+?)–(\S+)/);
    if (m && idx(m[1]) >= 0 && idx(m[2]) >= 0) return t.steps.slice(idx(m[1]), idx(m[2]) + 1);
    var k = idx(s.split(' ')[0]);
    return [t.steps[k >= 0 ? k : 0]];
  }

  function goalDefs() {
    return curBlock().goals.map(function (g) { return { code: g[0], tup: g[1], teacher: g[2], parent: g[3], tip: g[4], mode: g[5] || '' }; });
  }

  function afterMain() {
    var c = S.cur;
    var rows = scoreMain();
    var clar = [];
    goalDefs().forEach(function (g) {
      var rs = rows.filter(function (r) { return r.goal === g.code; });
      var auto = rs.filter(function (r) { return r.res !== 'open'; });
      var open = rs.some(function (r) { return r.res === 'open'; });
      var wrong = auto.some(function (r) { return r.res === 'wrong'; });
      if ((wrong || (open && g.mode === 'clarify')) && curBlock().clarify[g.code]) clar.push(g.code);
    });
    c.phase = 'clarify'; c.clar = clar; c.ci = 0; c.csi = 0;
    save('cur_' + c.block, c);
    showStep();
  }

  function stat(wrong, partial, clarOk) { if (!wrong) return partial ? 'partial' : 'ok'; return clarOk ? 'partial' : 'fail'; }

  function finishBlock() {
    clearInterval(softTimer);
    var c = S.cur, b = curBlock();
    var rows = scoreMain();
    var clarRows = [];
    var goals = goalDefs().map(function (g) {
      var rs = rows.filter(function (r) { return r.goal === g.code; });
      var auto = rs.filter(function (r) { return r.res !== 'open'; });
      var openRow = rs.filter(function (r) { return r.res === 'open'; })[0];
      var wrong = auto.some(function (r) { return r.res === 'wrong'; });
      var partial = auto.some(function (r) { return r.res === 'partial'; });
      var clarified = c.clar.indexOf(g.code) >= 0;
      var clarOk = null;
      if (clarified) {
        var ct = b.clarify[g.code];
        var ca = c.clarAns[g.code] || {};
        clarOk = !!ct.check(ca, H);
        clarRows.push({ goal: g.code, q: ct.steps.map(function (s) { return strip(s.prompt); }).join(' / '), ans: ct.steps.map(function (s) { return fmt(s, ca[s.id]); }).join(' / '), ok: clarOk });
      }
      var o = { code: g.code, tup: g.tup, teacher: g.teacher, parent: g.parent, tip: g.tip, clarified: clarified, clarOk: clarOk };
      if (!openRow) o.status = stat(wrong, partial, clarOk);
      else {
        o.status = 'pending';
        o.openStep = openRow.task + ' ' + openRow.step;
        o.ifAcc = stat(wrong, partial, clarOk);
        if (g.mode === 'clarify') o.ifRej = wrong ? 'fail' : (clarOk ? 'partial' : 'fail');
        else o.ifRej = wrong ? (clarOk ? 'partial' : 'fail') : 'partial';
      }
      return o;
    });
    var taskSec = {};
    Object.keys(c.taskMs).forEach(function (k) { taskSec[k] = Math.round(c.taskMs[k] / 1000); });
    var totalSec = Object.keys(taskSec).reduce(function (s, k) { return s + taskSec[k]; }, 0);
    var payload = {
      block: {
        id: b.id, title: b.title, order: c.order, startedAt: c.startedAt, finishedAt: new Date().toISOString(), sec: totalSec, taskSec: taskSec,
        goals: goals,
        steps: rows.map(function (r) { var x = Object.assign({}, r); delete x.criteria; return x; }),
        open: rows.filter(function (r) { return r.res === 'open'; }).map(function (r) {
          return { task: r.task, step: r.step, goal: r.goal, q: r.q, ans: r.ans, criteria: r.criteria };
        }),
        clarify: clarRows, skipped: c.skipped, bankVersion: S.bank.version
      }
    };
    save('pending', payload);
    sendBlock(payload);
  }

  function sendBlock(payload) {
    var id = payload.block.id;
    app.innerHTML = '<div class="center"><div class="owl big">🦉</div><p>Сохраняю ответы…</p></div>';
    var done = function (resp) {
      S.done[id] = true;
      drop('pending'); drop('cur_' + id);
      if (DEMO) save('done', S.done);
      if (DEMO) return demoResult(payload, resp);
      blockDone(payload);
    };
    if (DEMO) {
      var store = load('results') || {};
      store[id] = payload.block; save('results', store);
      return done({ ok: true });
    }
    api('saveBlock', { attemptId: S.attemptId, block: payload.block }).then(function (r) {
      if (!r.ok) throw new Error(r.message || 'save');
      done(r);
    }).catch(function () {
      app.innerHTML = '<div class="center"><div class="owl big">🦉</div><div class="card err">Не получилось сохранить ответы. Проверь интернет и нажми «Попробовать ещё раз». Ответы не потеряются.</div></div>' +
        '<div class="bottom"><button class="btn" id="retry">Попробовать ещё раз</button></div>';
      document.getElementById('retry').onclick = function () { sendBlock(payload); };
    });
  }

  function blockDone(payload) {
    var left = S.blocks.filter(function (x) { return !S.done[x]; });
    if (!left.length) return finish();
    app.innerHTML = '<div class="center"><div style="font-size:64px">🎉</div><h1>' + esc(payload.block.title) + ' — готово!</h1>' +
      '<div class="card">Молодец! Можно сразу продолжить или отдохнуть и вернуться позже.</div></div>' +
      '<div class="bottom"><button class="btn" id="cont">Выбрать следующий предмет</button></div>';
    document.getElementById('cont').onclick = home;
  }

  function finish() {
    if (tg && tg.disableClosingConfirmation) try { tg.disableClosingConfirmation(); } catch (e) { }
    app.innerHTML = '<div class="center"><div style="font-size:72px">🏆</div><h1>Диагностика завершена!</h1>' +
      '<div class="card">Спасибо! Ты отлично поработал(а). Результаты получит ' + esc(CFG.TEACHER || 'педагог') + ', а потом их пришлют родителям.</div></div>' +
      (tg && !DEMO ? '<div class="bottom"><button class="btn" id="cls">Закрыть</button></div>' : '');
    var cl = document.getElementById('cls');
    if (cl) cl.onclick = function () { tg.close(); };
    if (DEMO) {
      var store = load('results') || {};
      Object.keys(store).forEach(function (k) { app.insertAdjacentHTML('beforeend', resultTable(store[k])); });
      app.insertAdjacentHTML('beforeend', '<button class="btn ghost small" id="reset2">Демо: начать заново</button>');
      document.getElementById('reset2').onclick = function () { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('smartik_demo') === 0) localStorage.removeItem(k); }); location.reload(); };
    }
  }

  /* ---------- демо: показать отчёт педагога ---------- */
  var SN = { ok: 'освоено', partial: 'частично', fail: 'не освоено', pending: 'ждёт проверки' };
  function resultTable(bl) {
    var h = '<div class="card"><h2>' + esc(bl.title) + ' · ' + Math.round(bl.sec / 60) + ' мин</h2><table class="res"><tr><th>Цель</th><th>Итог</th></tr>';
    bl.goals.forEach(function (g) {
      h += '<tr><td><b>' + g.code + '</b> ' + esc(g.teacher) + (g.clarified ? '<br><span class="muted">уточняющее: ' + (g.clarOk ? 'верно' : 'неверно') + '</span>' : '') + '</td><td class="s-' + g.status + '">' + SN[g.status] +
        (g.status === 'pending' ? '<br><span class="muted">засчитать → ' + SN[g.ifAcc] + '; нет → ' + SN[g.ifRej] + '</span>' : '') + '</td></tr>';
    });
    h += '</table><details><summary class="muted">Все ответы</summary><table class="res"><tr><th>Шаг</th><th>Ответ</th><th></th></tr>';
    bl.steps.forEach(function (r) {
      h += '<tr><td>' + r.task + ' ' + esc(r.step) + ' <span class="muted">' + r.goal + '</span></td><td>' + esc(r.ans) + (r.note ? '<br><span class="muted">' + esc(r.note) + '</span>' : '') + '</td><td class="s-' + (r.res === 'wrong' ? 'fail' : r.res === 'open' ? 'pending' : r.res) + '">' + ({ ok: '✓', wrong: '✗', partial: '½', open: '?' })[r.res] + '</td></tr>';
    });
    return h + '</table></details></div>';
  }

  function demoResult(payload) {
    app.innerHTML = '<div class="bubble"><div class="owl">🦉</div><div class="say">Демо-режим: так результат блока увидит педагог.</div></div>' + resultTable(payload.block) +
      '<div class="bottom"><button class="btn" id="cont">Дальше</button></div>';
    document.getElementById('cont').onclick = home;
  }

  window.addEventListener('error', function (e) { console.error(e.message); });
  start();
})();
