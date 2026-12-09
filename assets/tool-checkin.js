/* 小系统 · 扫码签到演示 */
(function(){
  "use strict";

  var ROSTER = [
    ["张建国","区委办公室"],["李海涛","区应急管理局"],["王丽娟","区应急管理局"],
    ["陈志强","区公安分局"],["赵明远","区消防救援大队"],["刘洋","区市场监管局"],
    ["孙晓红","区住建局"],["周文斌","城东街道办事处"],["吴秀兰","城西街道办事处"],
    ["郑国庆","区交通运输局"],["马文军","区卫健委"],["高秀英","区教育局"],
    ["林海峰","区生态环境分局"],["徐丽","区民政局"],["黄志刚","区财政局"],
    ["何晓东","区自然资源分局"],["宋佳","区文旅局"],["韩立新","区水务局"],
    ["傅明","区农业农村局"],["曹颖","区人社局"],["董建国","区城管局"],
    ["袁海","区司法局"],["谢文","城南街道办事处"],["冯丽华","区总工会"]
  ].map(function(p){ return {name: p[0], org: p[1]}; });

  var KEY = "studio_checkin_v1";
  var $ = function(id){ return document.getElementById(id); };
  var signed = [];

  function load(){
    try {
      var raw = localStorage.getItem(KEY);
      signed = raw ? JSON.parse(raw) : [];
    } catch(e){ signed = []; }
    if (!Array.isArray(signed)) signed = [];
  }
  function save(){
    try { localStorage.setItem(KEY, JSON.stringify(signed)); } catch(e){}
  }

  function now(){ var d = new Date(); return d; }
  function hhmm(d){ return String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0"); }
  function codeOf(i){ return "A-" + String(i + 1).padStart(3,"0"); }
  function zoneOf(i){ return ["A 区","B 区","C 区"][i % 3]; }
  function esc(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c];
    });
  }

  function findSigned(name){
    for (var i = 0; i < signed.length; i++) if (signed[i].name === name) return signed[i];
    return null;
  }

  function rosterNames(){
    return ROSTER.map(function(p){ return p.name; });
  }

  /* 伪二维码：确定性图案，仅作排版演示 */
  function fakeQR(seed){
    var n = 21, cell = 100 / n, h = 2166136261;
    for (var i = 0; i < seed.length; i++){ h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    function rnd(){ h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; }
    var out = ['<rect width="100" height="100" fill="#fff"/>'], x, y;
    function finder(ox, oy){
      out.push('<rect x="' + ox * cell + '" y="' + oy * cell + '" width="' + 7 * cell + '" height="' + 7 * cell + '" fill="#04121c"/>');
      out.push('<rect x="' + (ox + 1) * cell + '" y="' + (oy + 1) * cell + '" width="' + 5 * cell + '" height="' + 5 * cell + '" fill="#fff"/>');
      out.push('<rect x="' + (ox + 2) * cell + '" y="' + (oy + 2) * cell + '" width="' + 3 * cell + '" height="' + 3 * cell + '" fill="#04121c"/>');
    }
    for (y = 0; y < n; y++){
      for (x = 0; x < n; x++){
        if ((x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9)) continue;
        if (rnd() > .52) out.push('<rect x="' + (x*cell).toFixed(2) + '" y="' + (y*cell).toFixed(2) + '" width="' + cell.toFixed(2) + '" height="' + cell.toFixed(2) + '" fill="#04121c"/>');
      }
    }
    finder(0,0); finder(n-7,0); finder(0,n-7);
    $("ckQr").innerHTML = out.join("");
  }

  function totalCount(){
    var extras = signed.filter(function(s){ return rosterNames().indexOf(s.name) === -1; });
    return ROSTER.length + extras.length;
  }

  function renderScreen(){
    var total = totalCount();
    var n = signed.length;
    var rate = total ? Math.round(n / total * 100) : 0;
    $("ckIn").innerHTML = n + '<small>人</small>';
    $("ckTotal").innerHTML = total + '<small>人</small>';
    $("ckRate").innerHTML = rate + '<small>%</small>';
    $("ckBar").style.width = rate + "%";

    var recent = signed.slice().reverse().slice(0, 9);
    $("ckFeed").innerHTML = recent.length
      ? recent.map(function(s){
          var idx = signed.indexOf(s);
          return '<div class="ck-feed-row"><span class="who">' + esc(s.name) + '<em>' + esc(s.org) + '</em></span>' +
                 '<span class="tm">' + codeOf(idx) + ' ' + esc(s.time) + '</span></div>';
        }).join("")
      : '<div class="ck-feed-row"><span class="who" style="color:#6E8AA3">还没有人签到，左边签一个试试</span><span class="tm">—</span></div>';

    var wait = ROSTER.filter(function(p){ return !findSigned(p.name); });
    $("ckWaitN").textContent = wait.length;
    $("ckWait").innerHTML = wait.length
      ? wait.map(function(p){ return "<span>" + esc(p.name) + " · " + esc(p.org) + "</span>"; }).join("")
      : '<span style="color:#3DDC97">全部到齐</span>';
  }

  function showOk(entry, idx){
    $("ckForm").hidden = true;
    $("ckOk").hidden = false;
    $("ckOkName").textContent = entry.name;
    $("ckOkOrg").textContent = entry.org;
    $("ckOkCode").textContent = "编号 " + codeOf(idx);
    $("ckOkTime").textContent = "签到时间 " + entry.time;
    $("ckOkZone").textContent = zoneOf(idx);
    $("ckErr").textContent = "";
  }

  function submit(){
    var name = $("ckName").value.trim().replace(/\s+/g, "");
    var org = $("ckOrg").value;
    var err = "";
    if (!name) err = "请填写姓名";
    else if (name.length > 12) err = "姓名太长，请只填姓名";
    if (err){ $("ckErr").textContent = err; return; }

    var exist = findSigned(name);
    if (exist){
      $("ckErr").textContent = "「" + name + "」已经签到过（" + codeOf(signed.indexOf(exist)) + "），不能重复签到。";
      return;
    }

    var rosterHit = null;
    for (var i = 0; i < ROSTER.length; i++) if (ROSTER[i].name === name){ rosterHit = ROSTER[i]; break; }
    var entry = { name: name, org: rosterHit ? rosterHit.org : (org || "临时参会"), time: hhmm(now()), ts: Date.now() };
    signed.push(entry);
    save();
    renderScreen();
    showOk(entry, signed.length - 1);
  }

  function simulate(){
    var wait = ROSTER.filter(function(p){ return !findSigned(p.name); });
    if (!wait.length) return;
    var pool = wait.slice();
    var take = Math.min(5, pool.length);
    for (var k = 0; k < take; k++){
      var j = Math.floor(Math.random() * pool.length);
      var p = pool.splice(j, 1)[0];
      signed.push({ name: p.name, org: p.org, time: hhmm(now()), ts: Date.now() });
    }
    save();
    renderScreen();
  }

  function exportCsv(){
    var lines = [
      ["全区安全生产工作会议 · 签到名单"],
      ["会议时间", "2026-12-18 09:00"],
      ["会议地点", "区政务中心 3 号楼报告厅"],
      ["应到", String(totalCount())],
      ["已签到", String(signed.length)],
      [],
      ["编号", "姓名", "单位", "签到时间", "领取区域"]
    ];
    signed.forEach(function(s, i){ lines.push([codeOf(i), s.name, s.org, s.time, zoneOf(i)]); });
    var absent = ROSTER.filter(function(p){ return !findSigned(p.name); });
    if (absent.length){
      lines.push([], ["未签到名单"]);
      absent.forEach(function(p){ lines.push(["", p.name, p.org, "未签到", ""]); });
    }
    var csv = lines.map(function(row){
      return row.map(function(c){
        var s = String(c == null ? "" : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
    var blob = new Blob(["\ufeff" + csv], {type: "text/csv;charset=utf-8"});
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "签到名单_安全生产工作会议.csv";
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1200);
  }

  function tick(){
    var d = now();
    $("ckClock").textContent = String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0");
  }

  /* 单位下拉 */
  var orgs = [];
  ROSTER.forEach(function(p){ if (orgs.indexOf(p.org) === -1) orgs.push(p.org); });
  $("ckOrg").innerHTML = orgs.map(function(o){ return '<option value="' + esc(o) + '">' + esc(o) + "</option>"; }).join("");

  $("ckSubmit").addEventListener("click", submit);
  $("ckName").addEventListener("keydown", function(e){ if (e.key === "Enter") submit(); });
  $("ckAgain").addEventListener("click", function(){
    $("ckOk").hidden = true;
    $("ckForm").hidden = false;
    $("ckName").value = "";
    $("ckPhone").value = "";
    $("ckErr").textContent = "";
    $("ckName").focus();
  });
  $("ckSim").addEventListener("click", simulate);
  $("ckCsv").addEventListener("click", exportCsv);
  $("ckReset").addEventListener("click", function(){
    signed = [];
    save();
    renderScreen();
    $("ckOk").hidden = true;
    $("ckForm").hidden = false;
    $("ckName").value = "";
    $("ckPhone").value = "";
    $("ckErr").textContent = "";
  });

  load();
  fakeQR("studio-checkin-demo");
  renderScreen();
  tick();
  setInterval(tick, 20000);
})();
