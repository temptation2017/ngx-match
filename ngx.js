"use strict";

(function (root) {
  function tokenize(input) {
    const tokens = [];
    let i = 0;
    let line = 1;
    const n = input.length;
    while (i < n) {
      const c = input[i];
      if (c === "\n") { line++; i++; continue; }
      if (c === " " || c === "\t" || c === "\r") { i++; continue; }
      if (c === "#") { while (i < n && input[i] !== "\n") i++; continue; }
      if (c === ";") { tokens.push({ kind: "semi", line }); i++; continue; }
      if (c === "{") { tokens.push({ kind: "lbrace", line }); i++; continue; }
      if (c === "}") { tokens.push({ kind: "rbrace", line }); i++; continue; }
      if (c === '"' || c === "'") {
        const quote = c;
        i++;
        let value = "";
        while (i < n) {
          const ch = input[i];
          if (ch === "\n") line++;
          if (ch === "\\" && i + 1 < n) { value += input[i + 1]; i += 2; continue; }
          if (ch === quote) { i++; break; }
          value += ch;
          i++;
        }
        tokens.push({ kind: "word", value, quoted: true, line });
        continue;
      }
      const start = i;
      const startLine = line;
      while (i < n) {
        const ch = input[i];
        if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "#" || ch === ";" || ch === "{" || ch === "}") break;
        i++;
      }
      tokens.push({ kind: "word", value: input.slice(start, i), line: startLine });
    }
    return tokens;
  }

  function parse(input) {
    const text = String(input || "").replace(/^\uFEFF/, "");
    const tokens = tokenize(text);
    let pos = 0;
    const errors = [];
    function peek() { return tokens[pos] || null; }
    function take() { return tokens[pos++] || null; }
    function parseBody(stopAtRbrace) {
      const children = [];
      while (pos < tokens.length) {
        const t = peek();
        if (!t) break;
        if (t.kind === "rbrace") {
          if (stopAtRbrace) { take(); return children; }
          errors.push({ line: t.line, message: "多余的 }" });
          take();
          continue;
        }
        if (t.kind !== "word") {
          errors.push({ line: t.line, message: "此处预期指令名" });
          take();
          continue;
        }
        const nameTok = take();
        const args = [];
        while (pos < tokens.length) {
          const n = peek();
          if (!n) break;
          if (n.kind === "word") { args.push(n.value); take(); continue; }
          if (n.kind === "semi") {
            take();
            children.push({ type: "directive", name: nameTok.value, args, line: nameTok.line });
            break;
          }
          if (n.kind === "lbrace") {
            take();
            children.push({ type: "block", name: nameTok.value, args, children: parseBody(true), line: nameTok.line });
            break;
          }
          if (n.kind === "rbrace") {
            errors.push({ line: n.line, message: nameTok.value + " 缺少分号或 {" });
            children.push({ type: "directive", name: nameTok.value, args, line: nameTok.line });
            break;
          }
          take();
        }
      }
      if (stopAtRbrace) {
        errors.push({ line: tokens.length ? tokens[tokens.length - 1].line : 1, message: "缺少 }" });
      }
      return children;
    }
    return { type: "root", children: parseBody(false), errors };
  }

  function walkBlocks(nodes, names, out) {
    for (const n of nodes || []) {
      if (n.type === "block") {
        if (names.indexOf(n.name) !== -1) out.push(n);
        walkBlocks(n.children, names, out);
      }
    }
  }

  function directivesOf(node, name) {
    const found = [];
    for (const c of (node && node.children) || []) {
      if (c.type === "directive" && (!name || c.name === name)) found.push(c);
    }
    return found;
  }

  function firstArgs(node, name) {
    const d = directivesOf(node, name)[0];
    return d ? d.args.slice() : null;
  }

  function childBlocks(node, name) {
    return ((node && node.children) || []).filter(function (c) {
      return c.type === "block" && (!name || c.name === name);
    });
  }

  function parseListen(args) {
    const info = { raw: args.slice(), addr: "*", port: null, ssl: false, defaultServer: false, http2: false };
    for (const a of args) {
      const low = a.toLowerCase();
      if (low === "ssl") { info.ssl = true; continue; }
      if (low === "default_server" || low === "default") { info.defaultServer = true; continue; }
      if (low === "http2") { info.http2 = true; continue; }
      if (/^(quic|reuseport|deferred|bind|ipv6only|so_keepalive|proxy_protocol|fastopen|accept_filter|setfib|backlog)/i.test(low)) continue;
      if (/^\d+$/.test(a)) { info.port = Number(a); continue; }
      if (a.indexOf("unix:") === 0) { info.addr = a; info.port = null; continue; }
      const m6 = a.match(/^\[([^\]]+)\]:(\d+)$/);
      if (m6) { info.addr = m6[1]; info.port = Number(m6[2]); continue; }
      const m4 = a.match(/^(.+):(\d+)$/);
      if (m4 && a.indexOf("://") === -1) { info.addr = m4[1]; info.port = Number(m4[2]); continue; }
    }
    if (info.port == null) info.port = info.ssl ? 443 : 80;
    if (info.port === 443) info.ssl = true;
    return info;
  }

  function parseServerNames(args) {
    const names = [];
    for (const a of args || []) {
      if (a === "") { names.push({ kind: "empty", value: "" }); continue; }
      if (a.charAt(0) === "~") {
        let pat = a.slice(1);
        let flags = "";
        if (pat.charAt(0) === "*") { flags = "i"; pat = pat.slice(1); }
        names.push({ kind: "regex", value: a, pattern: pat, flags });
        continue;
      }
      if (a.charAt(0) === "*" && a.charAt(1) === ".") {
        names.push({ kind: "wildcardStart", value: a, suffix: a.slice(1).toLowerCase() });
        continue;
      }
      if (a.charAt(a.length - 1) === "*" && a.length > 1 && a.charAt(a.length - 2) === ".") {
        names.push({ kind: "wildcardEnd", value: a, prefix: a.slice(0, -1).toLowerCase() });
        continue;
      }
      names.push({ kind: "exact", value: a, lower: a.toLowerCase() });
    }
    return names;
  }

  function parseLocationArgs(args) {
    if (!args || !args.length) return { modifier: "", path: "/", kind: "prefix", named: false };
    let modifier = "";
    let path;
    const first = args[0];
    if (first === "=" || first === "^~" || first === "~" || first === "~*" || first === "@") {
      modifier = first;
      path = args.slice(1).join(" ") || "/";
    } else if (first.charAt(0) === "@") {
      modifier = "@";
      path = first;
    } else if (first.charAt(0) === "=" && first.length > 1) {
      modifier = "=";
      path = first.slice(1);
    } else if (first.indexOf("^~") === 0 && first.length > 2) {
      modifier = "^~";
      path = first.slice(2);
    } else {
      path = args.join(" ");
    }
    const named = modifier === "@" || (path && path.charAt(0) === "@");
    let kind = "prefix";
    if (named) kind = "named";
    else if (modifier === "=") kind = "exact";
    else if (modifier === "^~") kind = "prefix_skip_regex";
    else if (modifier === "~") kind = "regex";
    else if (modifier === "~*") kind = "regex_i";
    return { modifier, path, kind, named };
  }

  function normalizeLocation(block, index) {
    const spec = parseLocationArgs(block.args);
    const ifs = childBlocks(block, "if");
    return {
      index, line: block.line, spec,
      root: firstArgs(block, "root"),
      alias: firstArgs(block, "alias"),
      indexFiles: firstArgs(block, "index"),
      returnDir: firstArgs(block, "return"),
      rewrite: directivesOf(block, "rewrite").map(function (d) { return d.args.join(" "); }),
      tryFiles: firstArgs(block, "try_files"),
      proxyPass: firstArgs(block, "proxy_pass"),
      fastcgiPass: firstArgs(block, "fastcgi_pass"),
      uwsgiPass: firstArgs(block, "uwsgi_pass"),
      addHeader: directivesOf(block, "add_header").map(function (d) { return d.args.join(" "); }),
      expires: firstArgs(block, "expires"),
      ifCount: ifs.length,
      nested: childBlocks(block, "location").length,
      block: block,
    };
  }

  function normalizeServer(block, httpNode) {
    const listenDirs = directivesOf(block, "listen");
    const listens = listenDirs.length ? listenDirs.map(function (d) { return parseListen(d.args); }) : [parseListen(["80"])];
    const nameArgs = [];
    directivesOf(block, "server_name").forEach(function (d) {
      d.args.forEach(function (a) { nameArgs.push(a); });
    });
    const serverNames = nameArgs.length ? parseServerNames(nameArgs) : parseServerNames([""]);
    const locations = childBlocks(block, "location").map(function (loc, idx) { return normalizeLocation(loc, idx); });
    return {
      line: block.line, listens, serverNames, serverNameRaw: nameArgs.slice(),
      root: firstArgs(block, "root"),
      alias: firstArgs(block, "alias"),
      index: firstArgs(block, "index"),
      returnDir: firstArgs(block, "return"),
      errorPage: directivesOf(block, "error_page").map(function (d) { return d.args.join(" "); }),
      addHeader: directivesOf(block, "add_header").map(function (d) { return d.args.join(" "); }),
      resolver: firstArgs(block, "resolver") || (httpNode ? firstArgs(httpNode, "resolver") : null),
      rewrite: directivesOf(block, "rewrite").map(function (d) { return d.args.join(" "); }),
      tryFiles: firstArgs(block, "try_files"),
      proxyPass: firstArgs(block, "proxy_pass"),
      ifCount: childBlocks(block, "if").length,
      locations: locations,
      block: block,
    };
  }

  function collectContext(ast) {
    const httpBlocks = [];
    walkBlocks(ast.children, ["http"], httpBlocks);
    const servers = [];
    const includes = [];
    const upstreams = [];
    function harvest(scope, httpNode) {
      for (const c of scope.children || []) {
        if (c.type === "directive" && c.name === "include") includes.push(c);
        if (c.type === "block" && c.name === "upstream") {
          upstreams.push({
            name: (c.args && c.args[0]) || "",
            servers: directivesOf(c, "server").map(function (d) { return d.args.join(" "); }),
            line: c.line,
          });
        }
        if (c.type === "block" && c.name === "server") servers.push(normalizeServer(c, httpNode));
      }
    }
    if (httpBlocks.length) httpBlocks.forEach(function (h) { harvest(h, h); });
    else harvest(ast, null);
    return { servers: servers, includes: includes, upstreams: upstreams, errors: ast.errors || [] };
  }

  function defaultPort(scheme) {
    return String(scheme).toLowerCase() === "https" ? 443 : 80;
  }

  function normalizeRequest(req) {
    const scheme = String((req && req.scheme) || "http").toLowerCase() === "https" ? "https" : "http";
    let host = String((req && req.host) || "").trim().toLowerCase();
    if (host.indexOf(":") !== -1 && host.charAt(0) !== "[") {
      const parts = host.split(":");
      if (parts.length === 2 && /^\d+$/.test(parts[1])) host = parts[0];
    }
    let port = req && req.port !== "" && req.port != null ? Number(req.port) : defaultPort(scheme);
    if (!Number.isFinite(port) || port <= 0) port = defaultPort(scheme);
    let path = String((req && req.path) || "/");
    if (!path || path.charAt(0) !== "/") path = "/" + path;
    const q = path.indexOf("?");
    if (q !== -1) path = path.slice(0, q);
    return { scheme: scheme, host: host, port: port, path: path, ssl: scheme === "https" };
  }

  function listenMatches(listen, req) {
    if (listen.addr && listen.addr.indexOf("unix:") === 0) return false;
    if (listen.port !== req.port) return false;
    if (req.ssl && !listen.ssl && listen.port !== 443) return false;
    if (!req.ssl && listen.ssl && listen.port === 443) return false;
    return true;
  }

  function compileRegex(pattern, flags) {
    try { return { ok: true, re: new RegExp(pattern, flags || "") }; }
    catch (err) { return { ok: false, error: String(err.message || err) }; }
  }

  function displayName(n) {
    if (!n) return "";
    return n.value === "" ? '""' : n.value;
  }

  function matchServerName(server, host) {
    const names = server.serverNames;
    if (!host) {
      const empty = names.find(function (n) { return n.kind === "empty"; });
      if (empty) return { matched: true, how: "空 server_name（无 Host）", name: empty };
      return { matched: false };
    }
    for (const n of names) {
      if (n.kind === "exact" && n.lower === host) {
        return { matched: true, how: "精确 server_name", name: n, score: 4000 + n.lower.length };
      }
    }
    let bestStart = null;
    for (const n of names) {
      if (n.kind === "wildcardStart") {
        if (host.length > n.suffix.length && host.slice(host.length - n.suffix.length) === n.suffix) {
          if (!bestStart || n.suffix.length > bestStart.name.suffix.length) {
            bestStart = { matched: true, how: "左侧通配 server_name", name: n, score: 3000 + n.suffix.length };
          }
        }
      }
    }
    if (bestStart) return bestStart;
    let bestEnd = null;
    for (const n of names) {
      if (n.kind === "wildcardEnd") {
        if (host.length > n.prefix.length && host.slice(0, n.prefix.length) === n.prefix) {
          if (!bestEnd || n.prefix.length > bestEnd.name.prefix.length) {
            bestEnd = { matched: true, how: "右侧通配 server_name", name: n, score: 2000 + n.prefix.length };
          }
        }
      }
    }
    if (bestEnd) return bestEnd;
    for (const n of names) {
      if (n.kind === "regex") {
        const compiled = compileRegex(n.pattern, n.flags);
        if (!compiled.ok) continue;
        if (compiled.re.test(host)) return { matched: true, how: "正则 server_name", name: n, score: 1000 };
      }
    }
    return { matched: false };
  }

  function selectServer(servers, req) {
    const trace = [];
    const candidates = [];
    servers.forEach(function (s) {
      const matchingListens = s.listens.filter(function (l) { return listenMatches(l, req); });
      if (!matchingListens.length) {
        trace.push({ level: "skip", text: "server@" + s.line + " 的 listen 与 " + req.scheme + " :" + req.port + " 不匹配" });
        return;
      }
      candidates.push({ server: s, listens: matchingListens });
    });
    if (!candidates.length) {
      return { server: null, listen: null, how: "没有监听该协议/端口的 server", fallback: false, trace: trace };
    }
    let exact = null, wildStart = null, wildEnd = null, regex = null;
    for (const c of candidates) {
      const m = matchServerName(c.server, req.host);
      c.nameMatch = m;
      if (!m.matched) continue;
      if (m.how.indexOf("精确") === 0 && !exact) exact = c;
      else if (m.how.indexOf("左侧") === 0) {
        if (!wildStart || m.score > wildStart.nameMatch.score) wildStart = c;
      } else if (m.how.indexOf("右侧") === 0) {
        if (!wildEnd || m.score > wildEnd.nameMatch.score) wildEnd = c;
      } else if (m.how.indexOf("正则") === 0 && !regex) regex = c;
      else if (m.how.indexOf("空") === 0 && !exact) exact = c;
    }
    const named = exact || wildStart || wildEnd || regex;
    if (named) {
      trace.push({
        level: "hit",
        text: "Host " + (req.host || "(空)") + " 命中 server@" + named.server.line + "（" + named.nameMatch.how + "：" + displayName(named.nameMatch.name) + "）",
      });
      return { server: named.server, listen: named.listens[0], how: named.nameMatch.how, name: named.nameMatch.name, fallback: false, trace: trace };
    }
    let def = null;
    for (const c of candidates) {
      if (c.listens.some(function (l) { return l.defaultServer; })) { def = c; break; }
    }
    const chosen = def || candidates[0];
    const why = def ? "default_server" : "该 listen 上的第一个 server（未写 default_server）";
    trace.push({
      level: "fallback",
      text: "Host " + (req.host || "(空)") + " 没有命中任何 server_name，回退到 server@" + chosen.server.line + "（" + why + "）",
    });
    return { server: chosen.server, listen: chosen.listens[0], how: why, fallback: true, trace: trace };
  }

  function locationLabel(loc) {
    const m = loc.spec.modifier;
    const p = loc.spec.path;
    if (loc.spec.named) return p.charAt(0) === "@" ? p : "@" + p;
    return (m ? m + " " : "") + p;
  }

  function prefixMatches(prefix, path) {
    return path === prefix || path.indexOf(prefix) === 0;
  }

  function matchLocation(locations, path) {
    const trace = [];
    const regular = (locations || []).filter(function (l) { return !l.spec.named; });
    let exact = null;
    for (const loc of regular) {
      if (loc.spec.kind === "exact" && loc.spec.path === path) { exact = loc; break; }
    }
    if (exact) {
      trace.push({ level: "hit", text: "精确匹配 location " + locationLabel(exact) + " @行" + exact.line });
      return { location: exact, how: "精确匹配 =", trace: trace };
    }
    let longest = null;
    for (const loc of regular) {
      if (loc.spec.kind !== "prefix" && loc.spec.kind !== "prefix_skip_regex") continue;
      if (prefixMatches(loc.spec.path, path)) {
        if (!longest || loc.spec.path.length > longest.spec.path.length) longest = loc;
      }
    }
    if (longest) {
      trace.push({ level: "info", text: "最长前缀是 " + locationLabel(longest) + "（@" + longest.line + "）" });
      if (longest.spec.kind === "prefix_skip_regex") {
        trace.push({ level: "hit", text: "^~ 前缀胜出，不再检查正则 location" });
        return { location: longest, how: "^~ 前缀（跳过正则）", trace: trace };
      }
    } else {
      trace.push({ level: "info", text: "没有前缀 location 匹配 " + path });
    }
    const regexes = regular.filter(function (l) { return l.spec.kind === "regex" || l.spec.kind === "regex_i"; });
    for (const loc of regexes) {
      const flags = loc.spec.kind === "regex_i" ? "i" : "";
      const compiled = compileRegex(loc.spec.path, flags);
      if (!compiled.ok) {
        trace.push({ level: "warn", text: "正则 location " + locationLabel(loc) + " 无法用 JS 编译：" + compiled.error });
        continue;
      }
      compiled.re.lastIndex = 0;
      if (compiled.re.test(path)) {
        trace.push({ level: "hit", text: "正则 location " + locationLabel(loc) + "（@" + loc.line + "）按出现顺序率先命中" });
        return { location: loc, how: loc.spec.kind === "regex_i" ? "正则 ~*" : "正则 ~", trace: trace };
      }
      trace.push({ level: "skip", text: "正则 " + locationLabel(loc) + " 未命中" });
    }
    if (longest) {
      trace.push({ level: "hit", text: "没有正则命中，使用最长前缀 " + locationLabel(longest) });
      return { location: longest, how: "最长前缀", trace: trace };
    }
    trace.push({ level: "miss", text: "该 server 内没有可匹配的 location" });
    return { location: null, how: "无匹配 location", trace: trace };
  }

  function splitProxyPass(args) {
    if (!args || !args.length) return null;
    const raw = args.join(" ");
    const m = raw.match(/^(https?:\/\/)([^/]+)(\/.*)?$/i);
    if (!m) return { raw: raw, scheme: null, host: raw, uri: null, hasUri: false, hasVar: /$/.test(raw) };
    return { raw: raw, scheme: m[1], host: m[2], uri: m[3] != null ? m[3] : null, hasUri: m[3] != null, hasVar: /$/.test(raw) };
  }

  function resolveProxy(location, path, parsed) {
    if (!parsed) return null;
    if (!parsed.hasUri) {
      return { upstream: parsed.raw.replace(/\/$/, "") + path, note: "proxy_pass 未写 URI，原样转发请求路径" };
    }
    if (location.spec.kind === "regex" || location.spec.kind === "regex_i") {
      return { upstream: parsed.raw, note: "正则 location 里若 proxy_pass 带 URI，通常要用捕获组拼接；这里只显示字面量" };
    }
    const prefix = location.spec.path;
    if (!prefixMatches(prefix, path)) return { upstream: parsed.raw, note: "路径与 location 前缀不一致，未做替换" };
    const rest = path.slice(prefix.length);
    let upstream = parsed.scheme + parsed.host + parsed.uri + rest;
    if (parsed.uri.endsWith("/") && rest.startsWith("/")) upstream = parsed.scheme + parsed.host + parsed.uri + rest.slice(1);
    return { upstream: upstream, note: "用 proxy_pass 的 URI 替换 location 前缀 " + prefix };
  }

  function resolveAliasOrRoot(server, location, path) {
    const alias = location.alias || null;
    const root = location.root || server.root || null;
    if (alias && alias.length) {
      const destBase = alias.join(" ");
      if (location.spec.kind === "regex" || location.spec.kind === "regex_i") {
        return { kind: "alias", file: destBase, note: "正则 location 的 alias 通常要带捕获组（如 /data/$1），这里只显示配置值" };
      }
      const prefix = location.spec.path;
      const rest = prefixMatches(prefix, path) ? path.slice(prefix.length) : path;
      let file = destBase + rest;
      if (destBase.endsWith("/") && rest.startsWith("/")) file = destBase + rest.slice(1);
      return { kind: "alias", file: file, note: "alias 用自身路径替换 location 前缀，不会再拼前缀" };
    }
    if (root && root.length) {
      const base = root.join(" ").replace(/\/$/, "");
      return { kind: "root", file: base + path, note: "root 会把完整 URI 拼在后面" };
    }
    return null;
  }

  function slashBoundaryGotcha(prefix, path) {
    if (!prefix || prefix === "/") return null;
    if (prefix.endsWith("/")) return null;
    if (path === prefix || path.indexOf(prefix + "/") === 0) return null;
    if (path.indexOf(prefix) === 0) {
      return "前缀 " + prefix + " 会按字符串前缀匹配，因此也会命中 " + path + "（并不按路径段切开）";
    }
    return null;
  }

  function proxySlashGotcha(location, parsed) {
    if (!parsed || !parsed.hasUri) return null;
    if (location.spec.kind !== "prefix" && location.spec.kind !== "prefix_skip_regex") return null;
    const locSlash = location.spec.path.endsWith("/");
    const uriSlash = parsed.uri.endsWith("/");
    if (locSlash !== uriSlash) {
      return "location " + location.spec.path + " 与 proxy_pass URI " + parsed.uri + " 的尾斜杠不一致，替换后路径容易多一段或少一段";
    }
    return null;
  }

  function formatListen(l) {
    const addr = l.addr && l.addr !== "*" ? l.addr + ":" : "";
    return addr + l.port + (l.ssl ? " ssl" : "") + (l.http2 ? " http2" : "") + (l.defaultServer ? " default_server" : "");
  }

  function gatherWarnings(ctx, req, selectedServer, selectedLocation, proxyParsed) {
    const warnings = [];
    if (ctx.includes.length) {
      warnings.push({ level: "info", text: "配置里有 " + ctx.includes.length + " 条 include，本工具不会读取被包含的文件，只分析你贴进来的文本" });
    }
    if (ctx.errors && ctx.errors.length) {
      ctx.errors.forEach(function (e) { warnings.push({ level: "bad", text: "解析 @" + e.line + "：" + e.message }); });
    }
    const listenKeys = {};
    ctx.servers.forEach(function (s) {
      if (s.ifCount) {
        warnings.push({ level: "warn", text: "server@" + s.line + " 含有 " + s.ifCount + " 个 if，本工具不会按 if 条件改写请求" });
      }
      s.locations.forEach(function (loc) {
        if (loc.ifCount) {
          warnings.push({ level: "warn", text: "location " + locationLabel(loc) + " @" + loc.line + " 含有 if，匹配结果不含 if 内部的 rewrite/return" });
        }
        if (loc.nested) {
          warnings.push({ level: "info", text: "location " + locationLabel(loc) + " 还有嵌套 location，本版本未实现嵌套匹配" });
        }
        if ((loc.spec.kind === "regex" || loc.spec.kind === "regex_i") && loc.proxyPass && splitProxyPass(loc.proxyPass).hasUri && !/$\d/.test(loc.proxyPass.join(" "))) {
          warnings.push({ level: "warn", text: "正则 location " + locationLabel(loc) + " 的 proxy_pass 带了 URI，但没有 $1 这类捕获组，真实 nginx 可能直接拒绝该配置" });
        }
        if ((loc.spec.kind === "regex" || loc.spec.kind === "regex_i") && loc.alias && !/$\d/.test(loc.alias.join(" "))) {
          warnings.push({ level: "warn", text: "正则 location " + locationLabel(loc) + " 使用 alias 时通常要写捕获组，否则目标路径可能不对" });
        }
      });
      s.listens.forEach(function (l) {
        const key = l.port + ":" + (l.ssl ? "ssl" : "plain");
        listenKeys[key] = listenKeys[key] || { count: 0, defaults: 0 };
        listenKeys[key].count++;
        if (l.defaultServer) listenKeys[key].defaults++;
      });
    });
    Object.keys(listenKeys).forEach(function (key) {
      const g = listenKeys[key];
      if (g.count > 1 && g.defaults === 0) {
        warnings.push({ level: "info", text: "有多个 server 监听 " + key.replace(":", " ") + "，但都没写 default_server；Host 都不匹配时会落到配置里的第一个" });
      }
    });
    if (selectedLocation && selectedServer) {
      const gotcha = slashBoundaryGotcha(selectedLocation.spec.path, req.path);
      if (gotcha) warnings.push({ level: "warn", text: gotcha });
      if (proxyParsed) {
        const slash = proxySlashGotcha(selectedLocation, proxyParsed);
        if (slash) warnings.push({ level: "warn", text: slash });
        if (proxyParsed.hasVar && !selectedServer.resolver) {
          warnings.push({ level: "warn", text: "proxy_pass 使用了变量，但没看到 resolver；真实 nginx 解析上游主机名时通常需要 resolver" });
        }
      }
      if (selectedLocation.addHeader.length && selectedServer.addHeader.length) {
        warnings.push({ level: "warn", text: "location 里写了 add_header 之后，server 层的 add_header 不会继承下来（这是常见踩坑）" });
      }
    }
    return warnings;
  }

  function effective(server, location) {
    if (!server) return null;
    const loc = location || { root: null, alias: null, indexFiles: null, returnDir: null, rewrite: [], tryFiles: null, proxyPass: null, fastcgiPass: null, addHeader: [], expires: null };
    return {
      root: loc.root || server.root,
      alias: loc.alias || null,
      index: loc.indexFiles || server.index,
      rewrite: [].concat(server.rewrite || [], loc.rewrite || []),
      tryFiles: loc.tryFiles || (!location ? server.tryFiles : null),
      proxyPass: loc.proxyPass || (!location ? server.proxyPass : null),
      fastcgiPass: loc.fastcgiPass || null,
      addHeader: loc.addHeader.length ? loc.addHeader : server.addHeader,
      expires: loc.expires,
    };
  }

  function analyze(configText, request) {
    const ast = parse(configText);
    const ctx = collectContext(ast);
    const req = normalizeRequest(request || {});
    const sel = selectServer(ctx.servers, req);
    const locMatch = sel.server ? matchLocation(sel.server.locations, req.path) : { location: null, how: "", trace: [] };
    const eff = sel.server ? effective(sel.server, locMatch.location) : null;
    const proxyParsed = eff && eff.proxyPass ? splitProxyPass(eff.proxyPass) : null;
    const resolvedProxy = locMatch.location && proxyParsed ? resolveProxy(locMatch.location, req.path, proxyParsed) : null;
    const resolvedFile = sel.server && locMatch.location ? resolveAliasOrRoot(sel.server, locMatch.location, req.path) : null;
    const warnings = gatherWarnings(ctx, req, sel.server, locMatch.location, proxyParsed);
    if (sel.server && sel.server.returnDir) {
      warnings.unshift({
        level: "info",
        text: "该 server 在 server 层写了 return " + sel.server.returnDir.join(" ") + "。真实 nginx 会在 rewrite 阶段就返回，后面的 location 可能根本走不到",
      });
    }
    const locReturn = locMatch.location && locMatch.location.returnDir ? locMatch.location.returnDir.join(" ") : "";
    return {
      errors: ctx.errors,
      request: req,
      servers: ctx.servers.map(function (s) {
        return {
          line: s.line,
          listens: s.listens.map(formatListen),
          serverNames: s.serverNameRaw,
          locationCount: s.locations.length,
          locations: s.locations.map(function (l) {
            return { line: l.line, label: locationLabel(l), kind: l.spec.kind };
          }),
        };
      }),
      upstreams: ctx.upstreams,
      selected: sel.server ? {
        serverLine: sel.server.line,
        listens: sel.server.listens.map(formatListen),
        listen: sel.listen ? formatListen(sel.listen) : "",
        serverNames: sel.server.serverNameRaw,
        how: sel.how,
        fallback: sel.fallback,
        location: locMatch.location ? { line: locMatch.location.line, label: locationLabel(locMatch.location), kind: locMatch.location.spec.kind, how: locMatch.how } : null,
      } : null,
      miss: sel.server ? null : sel.how,
      trace: [].concat(sel.trace, locMatch.trace),
      effective: eff ? {
        root: eff.root ? eff.root.join(" ") : "",
        alias: eff.alias ? eff.alias.join(" ") : "",
        index: eff.index ? eff.index.join(" ") : "",
        returnDir: locReturn,
        serverReturn: sel.server && sel.server.returnDir ? sel.server.returnDir.join(" ") : "",
        rewrite: eff.rewrite,
        tryFiles: eff.tryFiles ? eff.tryFiles.join(" ") : "",
        proxyPass: eff.proxyPass ? eff.proxyPass.join(" ") : "",
        fastcgiPass: eff.fastcgiPass ? eff.fastcgiPass.join(" ") : "",
        addHeader: eff.addHeader,
        expires: eff.expires ? eff.expires.join(" ") : "",
      } : null,
      resolved: { proxy: resolvedProxy, file: resolvedFile },
      warnings: warnings,
    };
  }

  function requestUrl(r) {
    const showPort = r.port && r.port !== defaultPort(r.scheme);
    return r.scheme + "://" + (r.host || "") + (showPort ? ":" + r.port : "") + r.path;
  }

  function toMarkdown(result) {
    const lines = ["# ngx-match 结果"];
    const r = result.request;
    lines.push("- 请求：`" + requestUrl(r) + "`");
    if (result.miss) lines.push("- 结论：" + result.miss);
    else if (result.selected) {
      const s = result.selected;
      lines.push("- 命中 server：@" + s.serverLine + "  listen " + s.listen + "  server_name " + (s.serverNames.join(" ") || "(默认)") + "（" + s.how + "）");
      if (s.location) lines.push("- 命中 location：`" + s.location.label + "` @" + s.location.line + "（" + s.location.how + "）");
      else lines.push("- 没有可匹配的 location");
    }
    if (result.effective) {
      const e = result.effective;
      if (e.proxyPass) lines.push("- proxy_pass：`" + e.proxyPass + "`");
      if (result.resolved.proxy && result.resolved.proxy.upstream) lines.push("- 预计上游 URI：`" + result.resolved.proxy.upstream + "`");
      if (e.alias) lines.push("- alias：`" + e.alias + "`");
      if (e.root) lines.push("- root：`" + e.root + "`");
      if (result.resolved.file && result.resolved.file.file) lines.push("- 预计文件路径：`" + result.resolved.file.file + "`");
      if (e.returnDir) lines.push("- return：`" + e.returnDir + "`");
      if (e.serverReturn) lines.push("- server 层 return：`" + e.serverReturn + "`");
      if (e.tryFiles) lines.push("- try_files：`" + e.tryFiles + "`");
      if (e.rewrite && e.rewrite.length) lines.push("- rewrite：" + e.rewrite.map(function (x) { return "`" + x + "`"; }).join("；"));
    }
    if (result.warnings && result.warnings.length) {
      lines.push("", "## 提示");
      result.warnings.forEach(function (w) { lines.push("- " + w.text); });
    }
    return lines.join("\n") + "\n";
  }

  const api = { tokenize: tokenize, parse: parse, analyze: analyze, normalizeRequest: normalizeRequest, toMarkdown: toMarkdown, locationLabel: locationLabel, parseLocationArgs: parseLocationArgs, parseListen: parseListen, parseServerNames: parseServerNames, requestUrl: requestUrl };
  root.NgxMatch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
