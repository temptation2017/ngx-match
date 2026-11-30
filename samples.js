"use strict";
var NGX_SAMPLES = {
  shop: "# 虚构示例：northwind 商店，仅供演示，不是真实站点\nhttp {\n  upstream api_nodes {\n    server 10.0.0.11:8080;\n    server 10.0.0.12:8080;\n  }\n\n  server {\n    listen 80 default_server;\n    server_name _;\n    return 444;\n  }\n\n  server {\n    listen 80;\n    server_name www.northwind.example northwind.example;\n    root /var/www/store;\n    add_header X-Frame-Options SAMEORIGIN;\n\n    location / {\n      try_files $uri $uri/ /index.html;\n    }\n\n    location /img {\n      alias /var/www/images/;\n    }\n\n    location ^~ /static/ {\n      root /var/www;\n      add_header Cache-Control \"public, max-age=86400\";\n      expires 1d;\n    }\n\n    location ~* \\.(jpg|jpeg|png|gif)$ {\n      root /var/www/store;\n      expires 7d;\n    }\n  }\n\n  server {\n    listen 80;\n    listen 443 ssl;\n    server_name api.northwind.example;\n    location = /health {\n      return 200 \"ok\";\n    }\n    location /api/ {\n      proxy_pass http://api_nodes/;\n      proxy_set_header Host $host;\n      proxy_set_header X-Real-IP $remote_addr;\n    }\n    location /api/internal/ {\n      return 403;\n    }\n    location /old {\n      rewrite ^/old/(.*)$ /api/$1 permanent;\n    }\n  }\n\n  server {\n    listen 80;\n    server_name *.media.northwind.example;\n    location / {\n      root /var/www/cdn;\n    }\n  }\n}\n",
  requests: [
    { id: "api-proxy", label: "示例：API 反代", scheme: "http", host: "api.northwind.example", port: "", path: "/api/v1/items", hint: "命中 /api/，proxy_pass 的 URI 会替换前缀，上游变成 /v1/items" },
    { id: "internal", label: "示例：更长前缀", scheme: "http", host: "api.northwind.example", port: "", path: "/api/internal/users", hint: "最长前缀 /api/internal/ 压过 /api/，直接 403" },
    { id: "health", label: "示例：精确匹配", scheme: "http", host: "api.northwind.example", port: "", path: "/health", hint: "location = /health 优先于所有前缀和正则" },
    { id: "static-img", label: "示例：^~ 跳过正则", scheme: "http", host: "www.northwind.example", port: "", path: "/static/logo.png", hint: "^~ /static/ 命中后不再看 ~* 图片正则" },
    { id: "regex-img", label: "示例：正则抢匹配", scheme: "http", host: "www.northwind.example", port: "", path: "/hero.PNG", hint: "最长前缀是 /，但 ~* 图片正则按顺序命中" },
    { id: "img-gotcha", label: "示例：前缀误伤", scheme: "http", host: "www.northwind.example", port: "", path: "/imgbackup/x", hint: "location /img 是字符串前缀，也会命中 /imgbackup" },
    { id: "default", label: "示例：default_server", scheme: "http", host: "unknown.example", port: "", path: "/", hint: "Host 对不上时，落到 listen 80 的 default_server" },
    { id: "https-fallback", label: "示例：443 回落到 api", scheme: "https", host: "www.northwind.example", port: "", path: "/", hint: "www 只听了 80，443 上只有 api 这一个 server，Host 对不上也会进它" },
    { id: "wildcard", label: "示例：通配 Host", scheme: "http", host: "img.media.northwind.example", port: "", path: "/a.png", hint: "*.media.northwind.example 命中，走 root" }
  ]
};
