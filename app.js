"use strict";

(function () {
  const ngx = window.NgxMatch;
  const input = document.getElementById("input");
  const scheme = document.getElementById("scheme");
  const host = document.getElementById("host");
  const port = document.getElementById("port");
  const path = document.getElementById("path");
  const errorBox = document.getElementById("error");
  const status = document.getElementById("status");
  const summary = document.getElementById("summary");
  const detail = document.getElementById("detail");
  const trace = document.getElementById("trace");
  const mapEl = document.getElementById("map");
  const warns = document.getElementById("warns");
  const drop = document.getElementById("drop");

  function req() {
    return {
      scheme: scheme.value,
      host: host.value.trim(),
      port: port.value.trim(),
      path: path.value.trim() || "/",
    };
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pill(kind, label, value) {
    return '<span class="pill ' + kind + '">' + escapeHtml(label) + (value != null && value !== "" ? " <b>" + escapeHtml(value) + "</b>" : "") + "</span>";
  }

  function showError(msg) {
    if (!msg) { errorBox.hidden = true; errorBox.textContent = ""; return; }
    errorBox.hidden = false;
    errorBox.textContent = msg;
  }

  function render() {
    const text = input.value;
    showError("");
    if (!String(text).trim()) {
      status.textContent = "在左侧粘贴 nginx 配置，并填写一条请求。";
      summary.innerHTML = "";
      detail.innerHTML = "";
      trace.innerHTML = "";
      mapEl.innerHTML = "";
      warns.innerHTML = "";
      return;
    }
    let result;
    try { result = ngx.analyze(text, req()); }
    catch (err) {
      showError("分析失败：" + (err && err.message ? err.message : String(err)));
      return;
    }
    window._lastResult = result;
    const r = result.request;
    const url = ngx.requestUrl(r);
    if (result.miss) {
      status.innerHTML = '<span class="verdict bad">未命中</span> 没有 server 监听 <code>' + escapeHtml(url) + "</code>";
    } else if (result.selected && result.selected.fallback) {
      status.innerHTML = '<span class="verdict warn">回退命中</span> <code>' + escapeHtml(url) + "</code>";
    } else {
      status.innerHTML = '<span class="verdict ok">已命中</span> <code>' + escapeHtml(url) + "</code>";
    }

    const pills = [];
    if (result.selected) {
      pills.push(pill("ok", "server @" + result.selected.serverLine, result.selected.how));
      pills.push(pill("", "listen", result.selected.listen));
      pills.push(pill("", "server_name", (result.selected.serverNames.join(" ") || "(默认)")));
      if (result.selected.location) {
        pills.push(pill("ok", "location", result.selected.location.label + " · " + result.selected.location.how));
      } else {
        pills.push(pill("warn", "location", "无"));
      }
    } else {
      pills.push(pill("bad", "结论", result.miss || "未命中"));
    }
    if (result.upstreams && result.upstreams.length) {
      pills.push(pill("", "upstream", result.upstreams.map(function (u) { return u.name; }).join(", ")));
    }
    summary.innerHTML = pills.join("");

    const blocks = [];
    const e = result.effective;
    if (e) {
      if (e.proxyPass) {
        blocks.push("<h2>反代</h2><p><code>" + escapeHtml(e.proxyPass) + "</code></p>");
        if (result.resolved.proxy) {
          blocks.push("<p>预计上游 URI：<code>" + escapeHtml(result.resolved.proxy.upstream) + "</code></p>");
          if (result.resolved.proxy.note) blocks.push('<p class="note">' + escapeHtml(result.resolved.proxy.note) + "</p>");
        }
      }
      if (e.fastcgiPass) blocks.push("<h2>fastcgi_pass</h2><p><code>" + escapeHtml(e.fastcgiPass) + "</code></p>");
      if (result.resolved.file) {
        blocks.push("<h2>文件路径（" + escapeHtml(result.resolved.file.kind) + "）</h2>");
        blocks.push("<p><code>" + escapeHtml(result.resolved.file.file) + "</code></p>");
        if (result.resolved.file.note) blocks.push('<p class="note">' + escapeHtml(result.resolved.file.note) + "</p>");
      } else {
        if (e.root) blocks.push("<p>root：<code>" + escapeHtml(e.root) + "</code></p>");
        if (e.alias) blocks.push("<p>alias：<code>" + escapeHtml(e.alias) + "</code></p>");
      }
      if (e.returnDir) blocks.push("<h2>location return</h2><p><code>" + escapeHtml(e.returnDir) + "</code></p>");
      if (e.serverReturn) blocks.push("<h2>server return</h2><p><code>" + escapeHtml(e.serverReturn) + "</code></p>");
      if (e.tryFiles) blocks.push("<p>try_files：<code>" + escapeHtml(e.tryFiles) + "</code></p>");
      if (e.rewrite && e.rewrite.length) {
        blocks.push("<h2>rewrite</h2><ul>" + e.rewrite.map(function (x) { return "<li><code>" + escapeHtml(x) + "</code></li>"; }).join("") + "</ul>");
      }
      if (e.index) blocks.push("<p>index：<code>" + escapeHtml(e.index) + "</code></p>");
      if (e.expires) blocks.push("<p>expires：<code>" + escapeHtml(e.expires) + "</code></p>");
      if (e.addHeader && e.addHeader.length) {
        blocks.push("<h2>add_header</h2><ul>" + e.addHeader.map(function (x) { return "<li><code>" + escapeHtml(x) + "</code></li>"; }).join("") + "</ul>");
      }
    }
    detail.innerHTML = blocks.join("") || "<p class=\"note\">没有可展示的有效指令。</p>";

    if (result.trace && result.trace.length) {
      trace.innerHTML = "<h2>匹配过程</h2><ol>" + result.trace.map(function (t) {
        return '<li class="' + escapeHtml(t.level) + '">' + escapeHtml(t.text) + "</li>";
      }).join("") + "</ol>";
    } else trace.innerHTML = "";

    if (result.servers && result.servers.length) {
      const selLine = result.selected ? result.selected.serverLine : null;
      const selLoc = result.selected && result.selected.location ? result.selected.location.line : null;
      mapEl.innerHTML = "<h2>配置地图</h2>" + result.servers.map(function (s) {
        const on = s.line === selLine ? " on" : "";
        const locs = s.locations.map(function (l) {
          const hit = l.line === selLoc && s.line === selLine ? " hit" : "";
          return '<li class="loc' + hit + '"><code>' + escapeHtml(l.label) + "</code> <span class=\"muted\">@" + l.line + " · " + escapeHtml(l.kind) + "</span></li>";
        }).join("");
        return '<div class="srv' + on + '"><h3>server @' + s.line + "</h3><p>listen " + escapeHtml(s.listens.join(", ")) + "<br>server_name " + escapeHtml(s.serverNames.join(" ") || "(默认)") + "</p><ul>" + (locs || "<li class=\"muted\">（无 location）</li>") + "</ul></div>";
      }).join("");
    } else mapEl.innerHTML = "";

    if (result.warnings && result.warnings.length) {
      warns.innerHTML = "<h2>提示</h2><ul>" + result.warnings.map(function (w) {
        return '<li class="' + escapeHtml(w.level) + '">' + escapeHtml(w.text) + "</li>";
      }).join("") + "</ul>";
    } else warns.innerHTML = "";
  }

  function loadSample(id) {
    const pack = window.NGX_SAMPLES;
    input.value = pack.shop;
    const item = pack.requests.filter(function (x) { return x.id === id; })[0] || pack.requests[0];
    scheme.value = item.scheme;
    host.value = item.host;
    port.value = item.port;
    path.value = item.path;
    render();
  }

  document.getElementById("samples").addEventListener("click", function (ev) {
    const btn = ev.target.closest("button[data-sample]");
    if (!btn) return;
    loadSample(btn.getAttribute("data-sample"));
  });

  ["input", "scheme", "host", "port", "path"].forEach(function (id) {
    document.getElementById(id).addEventListener("input", render);
    document.getElementById(id).addEventListener("change", render);
  });

  document.getElementById("copy-md").addEventListener("click", function () {
    if (!window._lastResult) return;
    const md = ngx.toMarkdown(window._lastResult);
    function ok() {
      const btn = document.getElementById("copy-md");
      const old = btn.textContent;
      btn.textContent = "已复制";
      setTimeout(function () { btn.textContent = old; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(md).then(ok).catch(function () {
        const ta = document.createElement("textarea");
        ta.value = md;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        ok();
      });
    }
  });

  document.getElementById("file").addEventListener("change", function (ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = function () { input.value = String(reader.result || ""); render(); };
    reader.readAsText(f);
  });

  ["dragenter", "dragover"].forEach(function (name) {
    drop.addEventListener(name, function (ev) { ev.preventDefault(); drop.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach(function (name) {
    drop.addEventListener(name, function (ev) { ev.preventDefault(); drop.classList.remove("over"); });
  });
  drop.addEventListener("drop", function (ev) {
    const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = function () { input.value = String(reader.result || ""); render(); };
    reader.readAsText(f);
  });

  loadSample("api-proxy");
})();
