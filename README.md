# GitHub 记账本

纯前端静态记账网页：**HTML / CSS / 原生 JavaScript + GitHub 仓库作为数据存储 + GitHub API 读写**。无需服务器，可直接部署在 GitHub Pages，适合个人自用。

## 功能

- **明细**：按月查看收入 / 支出 / 结余与记录列表，支持按类型、分类、关键词筛选，按日期分组展示。
- **记一笔 / 编辑 / 删除**：收支类型切换、分类选择、金额（精确到分）、日期、备注；写入 GitHub 月度 JSON 文件。
- **统计**：近 6 个月收支趋势柱状图、当月支出分类占比环形图、年度按月汇总表（纯 SVG 绘制，无第三方图表库）。
- **设置**：
  - GitHub 连接配置（用户名 / 组织、仓库、分支、数据目录、Fine-grained PAT）与连接测试。
  - 收支分类管理（写入 `data/categories.json`）。
  - 货币符号偏好（写入 `data/settings.json`）。
  - 导出当前月 / 全部月份为 JSON 或 CSV。
  - 一键清除当前浏览器保存的配置、Token 与本地缓存（不影响 GitHub 仓库数据）。

## 目录结构

```text
github-ledger/
├── index.html              # 应用入口（单页）
├── css/styles.css          # 样式（支持浅色 / 深色系统主题）
├── js/
│   ├── utils.js            # 金额、日期、Base64、CSV、转义等纯函数
│   ├── github.js           # GitHub Contents API 封装（超时、错误映射）
│   ├── store.js            # 配置 / 本地缓存 / 月度数据 / 分类 / 偏好存取
│   ├── charts.js           # SVG 柱状图与环形图
│   └── app.js              # 视图渲染与交互控制
├── data/                   # 初始示例文件（真实数据由 API 写入你在设置里配置的仓库）
│   ├── 2026-12.json        # 月度记账数据（按月份分文件）
│   ├── categories.json     # 收支分类配置
│   └── settings.json       # 偏好设置（货币符号）
├── .nojekyll               # 关闭 GitHub Pages 的 Jekyll 处理
└── .gitignore
```

## 数据结构

月度文件 `data/YYYY-MM.json`：

```json
{
  "month": "2026-12",
  "records": [
    {
      "id": "20261228_xxx",
      "type": "expense",
      "category": "餐饮",
      "amount": 35.5,
      "date": "2026-12-28",
      "note": "午餐",
      "createdAt": "2026-12-28T12:30:00.000Z"
    }
  ]
}
```

分类文件 `data/categories.json`：

```json
{
  "expense": [{ "name": "餐饮", "color": "#f97316" }],
  "income": [{ "name": "工资", "color": "#22c55e" }]
}
```

## 本地预览

在项目目录启动任意静态服务器即可（避免直接用 `file://` 打开时的浏览器限制）：

```bash
python3 -m http.server 8000
# 浏览器访问 http://localhost:8000
```

首次打开后进入「设置」填写 GitHub 仓库与 Token，点击「测试连接」，成功后保存即可。

## 部署（免费方案）

GitHub Pages 对**公开仓库**免费，私有仓库的 Pages 需要付费套餐。本项目是纯静态页面，不绑定具体仓库，可选下面任一种免费方式：

### 方案 A（最省事，全在 GitHub）：公开代码仓库 + 私有数据仓库

把「前端页面」和「账目数据」拆成两个仓库，页面仓库保持公开也不泄露任何账目：

1. 新建**公开**仓库（如 `github-ledger`）：只放本项目代码（仓库里自带的 `data/` 是空的示例文件，不含真实数据），推送到 `main`。
2. 新建**私有**仓库（如 `github-ledger-data`）：只放数据文件，可先上传 `data/categories.json`、`data/settings.json`。
3. 公开仓库 **Settings → Pages**：Source 选 **Deploy from a branch**，分支 `main`、目录 `/(root)`，保存后访问 `https://<你的用户名>.github.io/github-ledger/`。
4. 打开网页进入「设置」：
   - 用户名 / 组织：你的 GitHub 用户名
   - 仓库名：填**私有数据仓库**名（如 `github-ledger-data`）
   - 分支 `main`、数据目录 `data`
   - Token：只给这个私有数据仓库的 Contents 读写权限（见下文「生成 Fine-grained PAT」）

> 原理：设置页里的「用户名 / 仓库名」指的是**数据仓库**，页面从哪个地址加载与数据存在哪无关，所以页面公开托管、数据私有存放可以同时成立。

### 方案 B：Cloudflare Pages（仓库可以保持私有）

1. 登录 Cloudflare 控制台 → **Workers & Pages → Create → Pages → Connect to Git**，授权并选择本项目的私有仓库。
2. 构建命令留空、输出目录填 `/`，部署完成后得到 `https://<项目名>.pages.dev`（可在「设置」里绑定自定义域名）。
3. 进入网页「设置」填同一个仓库（owner / repo / branch / dataDir）与 Token 即可，数据不需要拆仓库。

> 免费额度以 Cloudflare 官网为准；`*.pages.dev` 在中国大陆访问可能不稳定，介意的话绑定自定义域名或选方案 A。

### 方案 C：不部署，直接本地打开

本项目脚本刻意用了普通 `<script defer>`（不是 ES Module），所以直接双击 `index.html`（`file://` 协议）也能完整运行并读写 GitHub 仓库。适合只在固定一台电脑上记账。

- 注意：浏览器对 `file://` 的 LocalStorage 按文件路径隔离，移动或重命名文件后需重新填写一次配置。
- 也可用本地静态服务器：`python3 -m http.server 8000`，访问 `http://localhost:8000`。
## 生成 Fine-grained PAT

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**。
2. **Repository access**：Only select repositories，只勾选目标仓库。
3. **Repository permissions**：**Contents → Read and write**（Metadata 默认只读）。
4. 生成后复制 Token（只显示一次），在应用的「设置」页填入并保存。

> Token 仅保存在当前浏览器的 LocalStorage 中，换设备或清除浏览器数据后需要重新填写。

## 两人或多人共同维护一个账本

数据仓库（如 `expense-tracking-data`）就是共享账本，多人共用的关键是**各自用自己的 GitHub 账号和 Token 访问同一个数据仓库**：

1. **数据仓库所有者**：打开数据仓库 **Settings → Collaborators → Add people**，邀请对方 GitHub 账号，权限选 **Write**。
2. **对方生成自己的 Token**（不要共用同一个 Token）：
   - 优先用 Fine-grained PAT：如果生成页面能在 Only select repositories 里看到该数据仓库，就选它 + Contents **Read and write**；
   - 如果因为仓库属于他人个人账号而看不到该仓库：改用 classic PAT（Settings → Developer settings → Personal access tokens → Tokens (classic)）勾选 `repo` 范围，或把数据仓库转到一个免费 GitHub Organization 下，两人作为组织成员各自生成 Fine-grained PAT。
3. **各自打开同一个网页**，在「设置」里填相同的用户名（数据仓库所有者的用户名）、仓库名、分支、数据目录，Token 填**自己的**，保存即可。
4. **协同使用**：
   - 明细页月份栏的「刷新」可手动拉取最新数据；切回浏览器标签页时也会自动静默刷新当前月份。
   - 保存记录/删除记录如果碰到他人同时写入，会自动重试合并；重试仍冲突时会提示刷新后重试。
   - 每次保存前都会读取最新文件再携带 SHA 提交，不会悄悄覆盖别人的修改；所有历史可在 GitHub 提交记录里随时回滚。

## 安全说明

- 不要把 Token 写进代码或提交到仓库；本项目代码中不包含任何 Token 或密钥。
- Token 存在于各人的浏览器端，页面通过 GitHub API 直接读写仓库；小范围（家人/朋友）共用时每人使用自己的 Token，不要共用或泄露 Token。
- 已启用 CSP：脚本只允许同源加载，网络请求只允许访问 `https://api.github.com`。
- 删除 / 修改记录前会二次确认；每次写入都会在 GitHub 产生一次提交，可随时在仓库历史中回滚。
- 多人共享或不想在浏览器保存 Token 时，建议加一层 Cloudflare Workers 代理：由 Worker 持有 Token 并校验访问者身份，前端不接触 PAT。

## 使用提示

- 每次写入前会先读取最新文件并携带 SHA 提交，避免覆盖其他设备的更新；若仍遇到版本冲突会自动重试，最终仍失败时点「刷新」后再重试即可。
- 多人同时记账时：切回页面会自动刷新当前月份，也可点月份栏的「刷新」按钮手动拉取最新数据。
- 月度数据按记录日期归属到对应月份文件；在别的月份记一笔会自动切换月份。
- 本地会缓存最近查看的月份、分类与偏好，网络异常时仍能查看已缓存的数据（写入需要联网）。
