/* 扫码签到 · 双端同页
   #screen 大屏看板 / #sign 手机签到（无 hash 时按屏宽自动选）
   数据全部走 window.CheckinStore（assets/store-checkin.js）：
     config   会议信息 + 应到名单（一条状态）
     signins  签到记录（一组 items，push 进去）
   本地模式靠 BroadcastChannel 即时同步；remote 模式轮询 1.5s。 */
(function () {
  'use strict';

  var Store = window.CheckinStore;
  var KEY_CONFIG = 'config';
  var COL = 'signins';
  var POLL_REMOTE = 1500;
  var POLL_LOCAL = 5000;
  var FEED_MAX = 9;

  var $ = function (s) { return document.querySelector(s); };

  var DEFAULT_CONFIG = {
    title: '全区安全生产工作会议',
    date: '12 月 18 日 09:00',
    place: '区政务中心 3 号楼报告厅',
    roster: [
      ['张建国', '区委办公室'], ['李海涛', '区政府办公室'], ['王丽娟', '区应急管理局'],
      ['赵志强', '区委宣传部'], ['孙晓梅', '区财政局'], ['周国庆', '区市场监管局'],
      ['吴敏', '区教育局'], ['郑海峰', '区卫生健康委'], ['马晓东', '区住建局'],
      ['陈丽', '区交通局'], ['杨帆', '区人社局'], ['黄志刚', '区生态环境局']
    ]
  };

  var state = { config: null, signins: [], pollTimer: null, busy: false };

  /* ---------------- 小工具 ---------------- */
  function pad(n, w) {
    var s = String(n);
    while (s.length < (w || 3)) s = '0' + s;
    return s;
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) { return String(s || '').replace(/\s+/g, '').trim(); }
  function hhmmss(ts) {
    var d = new Date(ts || Date.now());
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function fullTime(ts) {
    var d = new Date(ts || Date.now());
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function debounce(fn, wait) {
    var t = null;
    return function () {
      clearTimeout(t);
      t = setTimeout(fn, wait);
    };
  }

  /* ---------------- 名单解析（容错：多种分隔符 / 表头 / GBK） ---------------- */
  function splitLine(line) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (q) {
        if (c === '"') {
          if (line.charAt(i + 1) === '"') { cur += '"'; i++; } else { q = false; }
        } else cur += c;
      } else if (c === '"') { q = true; }
      else if (c === ',' || c === ';' || c === '\t' || c === '，') { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map(function (x) { return x.trim(); });
  }

  function parseRoster(text) {
    var clean = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    var rows = clean.split('\n').map(splitLine).filter(function (r) { return r.join('').trim() !== ''; });
    if (!rows.length) return [];
    // 表头行：出现「姓名 / 名字 / name」就丢掉
    if (rows[0].some(function (c) { return /^(姓名|名字|name|参会人|人员)$/i.test(c); })) rows.shift();
    var out = [];
    rows.forEach(function (r) {
      var name = (r[0] || '').trim();
      if (!name || /^(序号|编号|no\.?)$/i.test(name)) return;
      out.push([name, (r[1] || '').trim()]);
    });
    return out;
  }

  function rosterText(roster) {
    return roster.map(function (r) { return r[1] ? r[0] + ',' + r[1] : r[0]; }).join('\n');
  }

  /* ---------------- 配置读写 ---------------- */
  function configSnapshot() {
    return {
      title: $('#ckTitle').value.trim() || DEFAULT_CONFIG.title,
      date: $('#ckDate').value.trim(),
      place: $('#ckPlace').value.trim(),
      roster: parseRoster($('#ckRoster').value)
    };
  }
  function applyConfig(cfg) {
    state.config = cfg;
    $('#ckTitle').value = cfg.title || '';
    $('#ckDate').value = cfg.date || '';
    $('#ckPlace').value = cfg.place || '';
    $('#ckRoster').value = rosterText(cfg.roster || []);
    renderSignMeta();
    fillOrgSelect();
  }
  var saveConfig = debounce(function () {
    state.config = configSnapshot();
    Store.set(KEY_CONFIG, state.config);
    renderBoard();
    renderSignMeta();
    fillOrgSelect();
  }, 300);

  /* ---------------- 路由：大屏 / 签到 ---------------- */
  function currentView() {
    var h = (location.hash || '').replace(/^#/, '').toLowerCase();
    if (h === 'screen') return 'screen';
    if (h === 'sign') return 'sign';
    return window.innerWidth < 820 ? 'sign' : 'screen';   // 手机直接打开就是签到表单
  }
  function route() {
    var v = currentView();
    document.documentElement.setAttribute('data-view', v);
    $('#viewScreen').hidden = v !== 'screen';
    $('#viewSign').hidden = v !== 'sign';
    if (v === 'sign') {
      renderSignMeta();
      renderSignCount();
    } else {
      renderBoard();
    }
  }

  /* ---------------- 签到页 ---------------- */
  function orgs() {
    var seen = {}, out = [];
    (state.config && state.config.roster || []).forEach(function (r) {
      var o = (r[1] || '').trim();
      if (o && !seen[o]) { seen[o] = 1; out.push(o); }
    });
    return out;
  }
  function fillOrgSelect() {
    var sel = $('#sOrg');
    var keep = sel.value;
    var list = orgs();
    sel.innerHTML = '<option value="">请选择单位</option>' +
      list.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') +
      '<option value="__other">其他单位（现场填写）</option>';
    if (keep) sel.value = keep;
    toggleOther();
  }
  function toggleOther() {
    $('#sOrgOtherWrap').hidden = $('#sOrg').value !== '__other';
  }
  function renderSignMeta() {
    var c = state.config || DEFAULT_CONFIG;
    $('#sTitle').textContent = c.title || DEFAULT_CONFIG.title;
    $('#sMeta').textContent = [c.date, c.place].filter(Boolean).join(' · ');
    $('#ckBoardTitle').textContent = c.title || DEFAULT_CONFIG.title;
    $('#ckBoardMeta').textContent = [c.date, c.place].filter(Boolean).join(' · ');
  }
  function renderSignCount() {
    $('#sCount').textContent = state.signins.length;
  }
  function orgValue() {
    var v = $('#sOrg').value;
    if (v === '__other') return $('#sOrgOther').value.trim();
    return v;
  }

  /* 去重：同名，或同手机号（后四位）都算已签到 */
  function findDup(list, name, phone) {
    for (var i = 0; i < list.length; i++) {
      if (norm(list[i].name) === name) return list[i];
      if (phone && list[i].phone && String(list[i].phone) === phone) return list[i];
    }
    return null;
  }

  function showSignOk(rec, dup) {
    $('#sForm').hidden = true;
    $('#sOk').hidden = false;
    $('#sOkName').textContent = rec.name || '—';
    $('#sOkOrg').textContent = (dup ? '已签到过 · ' : '') + (rec.org || '未填单位');
    $('#sOkCode').textContent = rec.code || '—';
    $('#sOkTime').textContent = fullTime(rec.createdAt);
    $('#sOk').querySelector('h2').textContent = dup ? '你已经签到过了' : '签到成功';
    $('#sOk').querySelector('.ck-tick').textContent = dup ? '✓' : '✓';
  }
  function backToForm() {
    $('#sOk').hidden = true;
    $('#sForm').hidden = false;
    $('#sErr').textContent = '';
    $('#sName').value = '';
    $('#sPhone').value = '';
    $('#sOrgOther').value = '';
    $('#sOrg').value = '';
    toggleOther();
    $('#sName').focus();
  }

  function submitSign(e) {
    if (e) e.preventDefault();
    var name = norm($('#sName').value);
    var org = orgValue();
    var phone = $('#sPhone').value.replace(/\D/g, '').slice(0, 4);
    if (!name) { $('#sErr').textContent = '请填写姓名。'; $('#sName').focus(); return; }
    if (!org) { $('#sErr').textContent = '请选择或填写所在单位。'; $('#sOrg').focus(); return; }
    if (phone && phone.length < 4) { $('#sErr').textContent = '手机号后四位要么不填，要么填满四位。'; return; }
    $('#sErr').textContent = '';
    var btn = $('#sSubmit');
    btn.disabled = true;
    btn.textContent = '提交中…';

    Store.list(COL).then(function (list) {
      var dup = findDup(list, name, phone);
      if (dup) { state.signins = list; showSignOk(dup, true); return null; }
      var rec = { name: name, org: org, phone: phone, code: 'A-' + pad(list.length + 1, 3) };
      return Store.push(COL, rec).then(function (saved) {
        state.signins = list.concat([saved || rec]);
        showSignOk(saved || rec, false);
        renderBoard();
        renderSignCount();
      });
    }).catch(function (err) {
      $('#sErr').textContent = '提交失败，请重试或找工作人员登记。';
      console.error('[checkin] 签到写入失败', err);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '确认签到';
    });
  }

  /* ---------------- 大屏看板 ---------------- */
  function renderBoard() {
    var cfg = state.config || DEFAULT_CONFIG;
    var list = state.signins;
    var roster = cfg.roster || [];
    var total = roster.length || list.length;
    var inn = list.length;
    var rate = total ? Math.round((inn / total) * 100) : 0;

    $('#ckIn').innerHTML = inn + '<small>人</small>';
    $('#ckTotal').innerHTML = total + '<small>人</small>';
    $('#ckRate').innerHTML = rate + '<small>%</small>';
    $('#ckBar').style.width = Math.min(100, rate) + '%';
    $('#ckStat').textContent = '已签到 ' + inn + ' 人 · 应到 ' + total + ' 人';

    // 最新签到（新的在上）
    var latest = list.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, FEED_MAX);
    $('#ckFeed').innerHTML = latest.length
      ? latest.map(function (r) {
          return '<div class="ck-feed-row"><span class="who">' + esc(r.name) +
            '<small>' + esc(r.org || '') + '</small></span>' +
            '<span class="tm">' + esc(hhmmss(r.createdAt)) + '</span></div>';
        }).join('')
      : '<div class="ck-feed-row"><span class="who" style="color:#6E8AA3">还没有人签到</span></div>';

    // 按单位统计（签到记录归组，单位为空归到「未填单位」）
    var groups = {}, order = [];
    list.forEach(function (r) {
      var k = r.org || '未填单位';
      if (!groups[k]) { groups[k] = 0; order.push(k); }
      groups[k]++;
    });
    order.sort(function (a, b) { return groups[b] - groups[a]; });
    var max = order.length ? groups[order[0]] : 1;
    $('#ckOrgCount').textContent = order.length;
    $('#ckOrgs').innerHTML = order.length
      ? order.map(function (k) {
          var pct = Math.round((groups[k] / max) * 100);
          return '<div class="ck-org"><span class="nm">' + esc(k) + '</span>' +
            '<span class="ct">' + groups[k] + '</span>' +
            '<span class="bar"><i style="width:' + pct + '%"></i></span></div>';
        }).join('')
      : '<div class="ck-org"><span class="nm" style="color:#6E8AA3">还没有数据</span></div>';

    // 未签到：应到名单里去掉已签到
    var signed = {};
    list.forEach(function (r) { signed[norm(r.name)] = 1; });
    var wait = roster.filter(function (r) { return !signed[norm(r[0])]; });
    $('#ckWaitN').textContent = wait.length;
    $('#ckWait').innerHTML = wait.length
      ? wait.slice(0, 80).map(function (r) {
          return '<span>' + esc(r[0]) + (r[1] ? ' · ' + esc(r[1]) : '') + '</span>';
        }).join('')
      : '<span style="color:#5DB872">全员到齐</span>';
  }

  /* ---------------- 同步：订阅 + 轮询 ---------------- */
  function refresh() {
    if (state.busy) return Promise.resolve();
    state.busy = true;
    return Store.list(COL).then(function (list) {
      state.signins = list;
      if (currentView() === 'screen') renderBoard();
      renderSignCount();
    }).catch(function () {}).then(function () { state.busy = false; });
  }

  function restartPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    var ms = Store.mode() === 'remote' ? POLL_REMOTE : POLL_LOCAL;
    state.pollTimer = setInterval(refresh, ms);
  }

  function paintMode() {
    var m = Store.mode();
    var badge = $('#storeMode');
    badge.textContent = m === 'remote' ? '已连接' : '本地模式';
    badge.setAttribute('data-mode', m);
    badge.title = m === 'remote'
      ? '数据同步到 ' + (window.STUDIO_API || '/api') + '，手机与大屏可跨设备'
      : '数据只在这台浏览器里，手机与大屏需在同一浏览器（本地模式）';
    $('#ckFootMode').textContent = m === 'remote'
      ? '已连接服务端 · 每 ' + (POLL_REMOTE / 1000) + ' 秒刷新'
      : '本地模式 · 同浏览器多标签即时同步';
    $('#ckSync').textContent = m === 'remote' ? '已连接 · 自动刷新' : '本地模式 · 即时同步';
  }

  /* ---------------- 链接 ---------------- */
  function signUrl() {
    var u = location.origin + location.pathname.replace(/index\.html$/, '');
    return u + '#sign';
  }
  function paintUrl() {
    $('#ckUrl').textContent = signUrl();
    $('#ckOpenSign').setAttribute('href', '#sign');
    // 本机地址手机打不开，提示换成局域网 IP 或用部署后的域名
    var host = location.hostname;
    var local = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '';
    var warn = $('#ckUrlWarn');
    warn.hidden = !local;
    if (local) {
      warn.textContent = '当前是本机地址，手机扫不到。现场请改成局域网 IP（如 http://192.168.1.8:8000/#sign）或用部署后的域名。';
    }
  }
  function copyUrl() {
    var text = signUrl();
    var done = function () {
      var b = $('#ckCopy');
      var old = b.textContent;
      b.textContent = '已复制';
      setTimeout(function () { b.textContent = old; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  }

  /* ---------------- CSV ---------------- */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function download(name, lines) {
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportSignins() {
    if (!state.signins.length) { window.alert('还没有签到记录。'); return; }
    var list = state.signins.slice().sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    var lines = ['时间,姓名,单位,手机号后四位,编号'];
    list.forEach(function (r) {
      lines.push([fullTime(r.createdAt), r.name, r.org || '', r.phone || '', r.code || ''].map(csvCell).join(','));
    });
    download('签到名单_' + (state.config && state.config.title || '会议').replace(/[\\/:*?"<>|]/g, '') + '.csv', lines);
  }
  function exportRoster() {
    var roster = (state.config && state.config.roster) || [];
    if (!roster.length) { window.alert('应到名单是空的。'); return; }
    var signed = {};
    state.signins.forEach(function (r) { signed[norm(r.name)] = r; });
    var lines = ['序号,姓名,单位,是否签到,签到时间'];
    roster.forEach(function (r, i) {
      var hit = signed[norm(r[0])];
      lines.push([i + 1, r[0], r[1] || '', hit ? '已签到' : '未签到', hit ? fullTime(hit.createdAt) : ''].map(csvCell).join(','));
    });
    download('应到名单.csv', lines);
  }

  function importFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var buf = reader.result;
      var text = new TextDecoder('utf-8').decode(buf);
      if (text.indexOf('\uFFFD') !== -1) {
        try { text = new TextDecoder('gbk').decode(buf); } catch (e) {}
      }
      var rows = parseRoster(text);
      if (!rows.length) { window.alert('没读出名单，检查一下文件每行是不是「姓名,单位」。'); return; }
      $('#ckRoster').value = rosterText(rows);
      saveConfig();
    };
    reader.readAsArrayBuffer(file);
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    ['#ckTitle', '#ckDate', '#ckPlace', '#ckRoster'].forEach(function (s) {
      $(s).addEventListener('input', saveConfig);
    });
    $('#ckFile').addEventListener('change', function () {
      importFile(this.files && this.files[0]);
      this.value = '';
    });
    $('#ckCsv').addEventListener('click', exportSignins);
    $('#ckExportRoster').addEventListener('click', exportRoster);
    $('#ckClearIn').addEventListener('click', function () {
      if (!window.confirm('清空所有签到记录？应到名单和会议信息会保留。')) return;
      Store.clear(COL).then(function () {
        state.signins = [];
        renderBoard(); renderSignCount();
      });
    });
    $('#ckReset').addEventListener('click', function () {
      if (!window.confirm('恢复默认会议信息和示例名单，并清空签到记录？')) return;
      Store.clear(COL);
      state.signins = [];
      applyConfig(JSON.parse(JSON.stringify(DEFAULT_CONFIG)));
      Store.set(KEY_CONFIG, state.config);
      renderBoard(); renderSignCount();
    });

    $('#sOrg').addEventListener('change', toggleOther);
    $('#sForm').addEventListener('submit', submitSign);
    $('#sAgain').addEventListener('click', backToForm);

    $('#ckCopy').addEventListener('click', copyUrl);
    $('#ckFull').addEventListener('click', function () {
      var el = document.documentElement;
      if (document.fullscreenElement) { document.exitFullscreen(); }
      else if (el.requestFullscreen) { el.requestFullscreen().catch(function () {}); }
    });

    window.addEventListener('hashchange', route);
    window.addEventListener('resize', debounce(route, 200));
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    bind();
    paintUrl();
    Store.subscribe(function () { refresh(); });
    Store.onMode(function () { paintMode(); restartPolling(); });
    Promise.all([Store.get(KEY_CONFIG), Store.list(COL)]).then(function (res) {
      var cfg = res[0];
      if (!cfg || !cfg.title) cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
      if (!Array.isArray(cfg.roster)) cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
      applyConfig(cfg);
      state.signins = res[1] || [];
      paintMode();
      restartPolling();
      route();
      renderBoard();
      renderSignCount();
      if (currentView() === 'sign') $('#sName').focus();
    });
  }

  boot();
})();
