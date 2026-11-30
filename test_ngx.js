"use strict";
const assert = require("assert");
const ngx = require("./ngx.js");

const SAMPLE = "# 虚构示例：northwind 商店，仅供演示，不是真实站点\nhttp {\n  upstream api_nodes {\n    server 10.0.0.11:8080;\n    server 10.0.0.12:8080;\n  }\n\n  server {\n    listen 80 default_server;\n    server_name _;\n    return 444;\n  }\n\n  server {\n    listen 80;\n    server_name www.northwind.example northwind.example;\n    root /var/www/store;\n    add_header X-Frame-Options SAMEORIGIN;\n\n    location / {\n      try_files $uri $uri/ /index.html;\n    }\n\n    location /img {\n      alias /var/www/images/;\n    }\n\n    location ^~ /static/ {\n      root /var/www;\n      add_header Cache-Control \"public, max-age=86400\";\n      expires 1d;\n    }\n\n    location ~* \\.(jpg|jpeg|png|gif)$ {\n      root /var/www/store;\n      expires 7d;\n    }\n  }\n\n  server {\n    listen 80;\n    listen 443 ssl;\n    server_name api.northwind.example;\n    location = /health {\n      return 200 \"ok\";\n    }\n    location /api/ {\n      proxy_pass http://api_nodes/;\n      proxy_set_header Host $host;\n      proxy_set_header X-Real-IP $remote_addr;\n    }\n    location /api/internal/ {\n      return 403;\n    }\n    location /old {\n      rewrite ^/old/(.*)$ /api/$1 permanent;\n    }\n  }\n\n  server {\n    listen 80;\n    server_name *.media.northwind.example;\n    location / {\n      root /var/www/cdn;\n    }\n  }\n}\n";

function pick(config, req) {
  return ngx.analyze(config, req);
}

// parse
{
  const ast = ngx.parse(SAMPLE);
  assert.strictEqual(ast.errors.length, 0, JSON.stringify(ast.errors));
  const r = pick(SAMPLE, { scheme: "http", host: "api.northwind.example", path: "/health" });
  assert.strictEqual(r.servers.length, 4);
}

// exact location
{
  const r = pick(SAMPLE, { scheme: "http", host: "api.northwind.example", path: "/health" });
  assert.ok(r.selected);
  assert.strictEqual(r.selected.location.label, "= /health");
  assert.strictEqual(r.selected.location.how, "精确匹配 =");
  assert.strictEqual(r.effective.returnDir, '200 ok');
}

// longest prefix: /api/internal/ beats /api/
{
  const r = pick(SAMPLE, { scheme: "http", host: "api.northwind.example", path: "/api/internal/users" });
  assert.strictEqual(r.selected.location.label, "/api/internal/");
  assert.strictEqual(r.effective.returnDir, "403");
}

// proxy_pass URI rewrite
{
  const r = pick(SAMPLE, { scheme: "http", host: "api.northwind.example", path: "/api/v1/items" });
  assert.strictEqual(r.selected.location.label, "/api/");
  assert.strictEqual(r.effective.proxyPass, "http://api_nodes/");
  assert.strictEqual(r.resolved.proxy.upstream, "http://api_nodes/v1/items");
}

// https port 443 uses ssl listen
{
  const r = pick(SAMPLE, { scheme: "https", host: "api.northwind.example", path: "/api/v1" });
  assert.ok(r.selected.listen.indexOf("443") !== -1);
  assert.strictEqual(r.resolved.proxy.upstream, "http://api_nodes/v1");
}

// unknown host falls back to default_server
{
  const r = pick(SAMPLE, { scheme: "http", host: "unknown.example", path: "/" });
  assert.strictEqual(r.selected.how, "default_server");
  assert.ok(r.selected.serverNames.indexOf("_") !== -1);
  assert.ok(r.effective.serverReturn.indexOf("444") !== -1);
}

// exact server_name wins over default
{
  const r = pick(SAMPLE, { scheme: "http", host: "www.northwind.example", path: "/" });
  assert.strictEqual(r.selected.how, "精确 server_name");
  assert.strictEqual(r.selected.location.label, "/");
  assert.ok(r.effective.tryFiles.indexOf("$uri") !== -1);
}

// left wildcard
{
  const r = pick(SAMPLE, { scheme: "http", host: "img.media.northwind.example", path: "/a.png" });
  assert.strictEqual(r.selected.how, "左侧通配 server_name");
  assert.strictEqual(r.resolved.file.file, "/var/www/cdn/a.png");
}

// ^~ skips regex: /static/logo.png stays in /static/
{
  const r = pick(SAMPLE, { scheme: "http", host: "www.northwind.example", path: "/static/logo.png" });
  assert.strictEqual(r.selected.location.label, "^~ /static/");
  assert.strictEqual(r.selected.location.how, "^~ 前缀（跳过正则）");
  assert.strictEqual(r.resolved.file.kind, "root");
  assert.strictEqual(r.resolved.file.file, "/var/www/static/logo.png");
}

// regex wins over prefix / for images
{
  const r = pick(SAMPLE, { scheme: "http", host: "www.northwind.example", path: "/hero.PNG" });
  assert.strictEqual(r.selected.location.label, "~* \\.(jpg|jpeg|png|gif)$");
  assert.ok(r.selected.location.how.indexOf("正则") === 0);
}

// prefix /img also matches /imgbackup (string prefix gotcha)
{
  const r = pick(SAMPLE, { scheme: "http", host: "www.northwind.example", path: "/imgbackup/x" });
  assert.strictEqual(r.selected.location.label, "/img");
  assert.ok(r.warnings.some(function (w) { return /字符串前缀/.test(w.text); }));
  assert.strictEqual(r.resolved.file.kind, "alias");
  assert.strictEqual(r.resolved.file.file, "/var/www/images/backup/x");
}

// add_header inheritance warning on /static/
{
  const r = pick(SAMPLE, { scheme: "http", host: "www.northwind.example", path: "/static/app.js" });
  assert.ok(r.warnings.some(function (w) { return /add_header/.test(w.text); }));
}

// https://www hits the only server listening on 443 (api), because Host fallback is per-listen
{
  const r = pick(SAMPLE, { scheme: "https", host: "www.northwind.example", path: "/" });
  assert.strictEqual(r.miss, null);
  assert.ok(r.selected.fallback);
  assert.ok(r.selected.serverNames.indexOf("api.northwind.example") !== -1);
}

// nothing listens on 8080
{
  const r = pick(SAMPLE, { scheme: "http", host: "www.northwind.example", port: 8080, path: "/" });
  assert.strictEqual(r.miss, "没有监听该协议/端口的 server");
}

// comments and quotes
{
  const conf = "server { listen 80; server_name 'quoted.example'; location / { return 200 \"hi\"; } }";
  const r = pick(conf, { scheme: "http", host: "quoted.example", path: "/" });
  assert.strictEqual(r.selected.how, "精确 server_name");
  assert.strictEqual(r.effective.returnDir, '200 hi');
}

// include is not followed
{
  const conf = "include /etc/nginx/conf.d/*.conf;\nserver { listen 8080; server_name a.example; location / { return 204; } }";
  const r = pick(conf, { scheme: "http", host: "a.example", port: 8080, path: "/" });
  assert.strictEqual(r.effective.returnDir, "204");
  assert.ok(r.warnings.some(function (w) { return /include/.test(w.text); }));
}

// proxy_pass without URI keeps full path
{
  const conf = "server { listen 80; server_name api.example; location /api/ { proxy_pass http://10.0.0.9:8080; } }";
  const r = pick(conf, { scheme: "http", host: "api.example", path: "/api/v1" });
  assert.strictEqual(r.resolved.proxy.upstream, "http://10.0.0.9:8080/api/v1");
}

// proxy slash mismatch warning
{
  const conf = "server { listen 80; server_name api.example; location /api/ { proxy_pass http://10.0.0.9:8080/v2; } }";
  const r = pick(conf, { scheme: "http", host: "api.example", path: "/api/users" });
  assert.ok(r.warnings.some(function (w) { return /尾斜杠不一致/.test(w.text); }));
  assert.strictEqual(r.resolved.proxy.upstream, "http://10.0.0.9:8080/v2users");
}

// markdown summary
{
  const r = pick(SAMPLE, { scheme: "http", host: "api.northwind.example", path: "/api/v1" });
  const md = ngx.toMarkdown(r);
  assert.ok(md.indexOf("/api/") !== -1);
  assert.ok(md.indexOf("http://api_nodes/v1") !== -1);
}

console.log("ok", 16);
