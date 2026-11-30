# ngx-match

把 nginx 配置和一条请求贴进来，在浏览器里按 `listen`、`server_name` 和 location 选择规则，算出会命中哪一个 server / location，以及 `proxy_pass` / `root` / `alias` 替换后的路径。**纯前端，不上传。**

在线试用：<https://temptation2017.github.io/ngx-match/>

## 做什么

- 识别 `http` / `server` / `location` / `upstream` 块；也可以只贴若干 `server` 块
- 按端口和 `ssl` 过滤 `listen`，再按 [server_name 的优先级](https://nginx.org/en/docs/http/server_names.html) 匹配 Host：精确 → `*.example.com` → `www.example.*` → 正则 → `default_server`（或该 listen 上的第一个 server）
- 按 [location 选择规则](https://nginx.org/en/docs/http/ngx_http_core_module.html#location) 匹配路径：`=` 精确优先，然后最长前缀；若前缀带 `^~` 则跳过正则，否则按出现顺序试 `~` / `~*`，都未命中再用最长前缀
- 计算 `proxy_pass` 带 URI 时的前缀替换，以及 `root` / `alias` 对应的文件路径
- 提示常见踩坑：字符串前缀误伤（`/img` 也会匹配 `/imgbackup`）、`proxy_pass` 尾斜杠不一致、location 写了 `add_header` 后 server 层不再继承、Host 对不上时 https 请求落到「唯一一个听 443 的 server」、server 层 `return` 可能让 location 走不到
- 一键复制 Markdown 摘要；支持打开或拖入 `.conf` 文件

全部在本机计算，不会把粘贴内容发到任何服务器，也不连接真实的 nginx。

## 怎么打开

- 打开 GitHub Pages：<https://temptation2017.github.io/ngx-match/>
- 或本地下载后双击 `index.html`，或：

```bash
python3 -m http.server 8080
# 浏览器访问 http://127.0.0.1:8080/
```

无需构建、无需 npm。

可选校验（零依赖，只需 Node.js）：

```bash
node test_ngx.js
```

## 怎么用

1. 把相关的 `server` 块（或完整 `nginx.conf` 片段）粘贴到左侧，或把 `.conf` 拖进去。
2. 填写请求的协议、Host、路径；端口留空则 http 为 80、https 为 443。
3. 右侧会立刻给出命中的 server / location、反代或文件路径，以及逐步匹配过程。
4. 用示例按钮对比常见规则：精确匹配、更长前缀、`^~` 跳过正则、图片正则抢匹配、前缀误伤、default_server、443 回落。
5. 要把结论带走，点「复制 Markdown 摘要」。

## 示例

下列域名、IP 和路径都是虚构样本，规则与 nginx 官方文档在常见情况下一致。

| 场景 | 结果要点 |
| --- | --- |
| `http://api.northwind.example/api/v1/items` | 命中 `/api/`；`proxy_pass http://api_nodes/` 把前缀换成 `/`，上游为 `http://api_nodes/v1/items` |
| `/api/internal/users` | 最长前缀是 `/api/internal/`，压过 `/api/`，直接 `return 403` |
| `/health` | `location = /health` 精确匹配，优于所有前缀和正则 |
| `http://www.northwind.example/static/logo.png` | `^~ /static/` 命中后不再看 `~*` 图片正则；文件路径为 `/var/www/static/logo.png` |
| `/hero.PNG` | 最长前缀是 `/`，但 `~* \.(jpg\|jpeg\|png\|gif)$` 按顺序命中 |
| `/imgbackup/x` | `location /img` 按字符串前缀也会命中，并给出提示 |
| `Host: unknown.example` 走 80 端口 | 落到 `listen 80 default_server`（示例里 `return 444`） |
| `https://www.northwind.example/` | www 只听了 80；443 上只有 api 这一个 server，Host 对不上也会进它 |

## 限制与后续可改进点

- 这是规则说明器，不会启动 nginx，也不读取磁盘上的 `include` 文件；配置里的 include 只会提示「未展开」。
- 正则使用 JavaScript `RegExp`，与 nginx 的 PCRE 在少数语法上不完全相同（例如某些反向引用、占有量词）。
- 不模拟 `if` 条件、嵌套 location、named location（`@foo`）、内部跳转（`error_page` / `try_files` 落到另一个 location）、`rewrite` 后再重新匹配、`map` / `limit_except` / `merge_slashes`。
- `listen` 主要按端口和是否 ssl 判断，不区分绑定的网卡地址；也不处理 UNIX socket、不同 `server` 用 `listen ... default_server` 指向不同地址的细分支。
- 不展开变量（`$host`、`$1` 等）的运行时取值；`proxy_pass` 带变量时只提示可能需要 `resolver`。
- 可改进：展开 include、跟踪 rewrite 后再匹配、支持嵌套 location 和 named location、对照一份真实 `nginx -T` 输出。
- `test_ngx.js` 覆盖了精确/前缀/正则选择、`proxy_pass` 替换、通配 Host 和 default_server 等用例（可选，零依赖）。

## 许可

MIT。详见 [LICENSE](LICENSE)。
