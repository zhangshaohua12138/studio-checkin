/* 数据层适配器 · 扫码签到
 * ------------------------------------------------------------
 * 业务代码只调 window.CheckinStore，不要直接碰 localStorage。
 *
 * 两套实现，同一套 Promise 接口：
 *   local  —— localStorage，前缀 studio-checkin-，多标签用 BroadcastChannel 即时同步
 *   remote —— REST，基址 window.STUDIO_API || '/api'
 *             GET    /checkin/items?collection=<col>     -> {items:[...]}
 *             POST   /checkin/items                      body {collection, item} -> {item}
 *             DELETE /checkin/items/<id>?collection=<col>
 *             GET    /checkin/state?key=<key>            -> {value}
 *             PUT    /checkin/state                      body {key, value}
 *   remote 任意请求失败 -> 自动回退 local（本次会话保持 local），
 *   同时把数据镜像写进 localStorage，避免断网丢数据。
 *
 * 开关：window.STUDIO_STORE_MODE = 'local' | 'remote'（默认 local）
 * 接口：get / set / list / push / remove / clear —— 全部返回 Promise
 *       mode() / onMode(fn) / subscribe(fn)，界面用来显示「本地模式 / 已连接」
 * ------------------------------------------------------------ */
(function (global) {
  'use strict';

  var TOOL = 'checkin';
  var PREFIX = 'studio-checkin-';
  var API = String(global.STUDIO_API || '/api').replace(/\/+$/, '');
  var wanted = String(global.STUDIO_STORE_MODE || 'local').toLowerCase() === 'remote' ? 'remote' : 'local';
  var active = wanted;
  var modeFns = [];
  var dataFns = [];
  var bc = null;

  try {
    if ('BroadcastChannel' in global) bc = new BroadcastChannel('studio-checkin');
  } catch (e) { bc = null; }

  /* ---------- 基础 ---------- */
  function uid() {
    return 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function clone(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }
  function key(k) { return PREFIX + k; }

  function emit(fnList, arg) {
    fnList.forEach(function (fn) { try { fn(arg); } catch (e) {} });
  }
  function setMode(m) {
    if (active === m) return;
    active = m;
    emit(modeFns, m);
  }
  function notify(col) {
    emit(dataFns, col);
    if (bc) { try { bc.postMessage({ col: col, at: Date.now() }); } catch (e) {} }
  }

  /* ---------- local 实现 ---------- */
  function lsRaw(k) {
    try { return localStorage.getItem(key(k)); } catch (e) { return null; }
  }
  function lsRead(k, dflt) {
    var raw = lsRaw(k);
    if (raw == null) return dflt;
    try { return JSON.parse(raw); } catch (e) { return dflt; }
  }
  function lsWrite(k, v) {
    try { localStorage.setItem(key(k), JSON.stringify(v)); } catch (e) {}
  }
  function localList(col) {
    var v = lsRead('items:' + col, []);
    return Array.isArray(v) ? v : [];
  }
  function localPush(col, item) {
    var arr = localList(col);
    arr.push(item);
    lsWrite('items:' + col, arr);
  }

  /* ---------- remote 实现 ---------- */
  function api(path, opt) {
    opt = opt || {};
    var init = { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json' } };
    if (opt.body != null) init.body = JSON.stringify(opt.body);
    return fetch(API + '/' + TOOL + path, init).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      if (res.status === 204) return null;
      return res.json().catch(function () { return null; });
    });
  }

  /* 远程失败 -> 落回本地，并记一条 warn 方便排查 */
  function fallback(err) {
    if (active === 'remote') {
      console.warn('[CheckinStore] 远程接口不可用，已切换到本地模式：', err && err.message);
      setMode('local');
    }
  }
  function run(remoteFn, localFn) {
    if (active !== 'remote') return Promise.resolve().then(localFn);
    return remoteFn().catch(function (err) { fallback(err); return localFn(); });
  }

  /* ---------- 对外接口 ---------- */
  function get(k) {
    return run(function () {
      return api('/state?key=' + encodeURIComponent(k)).then(function (data) {
        var v = data && data.value != null ? data.value : null;
        if (v != null) lsWrite(k, v);       // 顺手镜像，断网还能用
        return v;
      });
    }, function () { return lsRead(k, null); });
  }

  function set(k, v) {
    lsWrite(k, v);                          // 本地永远保持一份
    return run(function () {
      return api('/state', { method: 'PUT', body: { key: k, value: v } }).then(function () { return v; });
    }, function () { return v; });
  }

  function list(col) {
    return run(function () {
      return api('/items?collection=' + encodeURIComponent(col)).then(function (data) {
        var items = (data && data.items) || [];
        lsWrite('items:' + col, items);
        return items.slice();
      });
    }, function () {
      var arr = localList(col);
      arr.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      return arr.slice();
    });
  }

  function push(col, item) {
    var rec = clone(item) || {};
    if (!rec.id) rec.id = uid();
    if (!rec.createdAt) rec.createdAt = Date.now();
    return run(function () {
      return api('/items', { method: 'POST', body: { collection: col, item: rec } }).then(function (data) {
        var saved = (data && data.item) || rec;
        localPush(col, saved);
        notify(col);
        return saved;
      });
    }, function () {
      localPush(col, rec);
      notify(col);
      return rec;
    });
  }

  function remove(col, id) {
    return run(function () {
      return api('/items/' + encodeURIComponent(id) + '?collection=' + encodeURIComponent(col)).then(function () {
        lsWrite('items:' + col, localList(col).filter(function (x) { return x.id !== id; }));
        notify(col);
        return true;
      });
    }, function () {
      lsWrite('items:' + col, localList(col).filter(function (x) { return x.id !== id; }));
      notify(col);
      return true;
    });
  }

  function clear(col) {
    return run(function () {
      return api('/items?collection=' + encodeURIComponent(col), { method: 'DELETE' }).then(function () {
        lsWrite('items:' + col, []);
        notify(col);
        return true;
      });
    }, function () {
      lsWrite('items:' + col, []);
      notify(col);
      return true;
    });
  }

  /* 订阅：local 模式下 BroadcastChannel 与本地改动都会触发；远程模式请业务侧轮询 */
  function subscribe(fn) {
    if (typeof fn === 'function') dataFns.push(fn);
    return function () {
      var i = dataFns.indexOf(fn);
      if (i >= 0) dataFns.splice(i, 1);
    };
  }

  if (bc) {
    bc.onmessage = function () { emit(dataFns, null); };
  }

  var Store = {
    tool: TOOL,
    get: get,
    set: set,
    list: list,
    push: push,
    remove: remove,
    clear: clear,
    subscribe: subscribe,
    mode: function () { return active; },
    wanted: wanted,
    onMode: function (fn) {
      if (typeof fn === 'function') { modeFns.push(fn); fn(active); }
    },
    /* 业务侧手动切模式：Store.use('remote') */
    use: function (m) {
      wanted = m === 'remote' ? 'remote' : 'local';
      setMode(wanted);
      return active;
    }
  };

  global.CheckinStore = Store;
})(window);
