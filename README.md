# GitHub 记账本

纯前端静态记账网页：**HTML / CSS / 原生 JavaScript + GitHub 仓库作为数据存储 + GitHub API 读写**。无需服务器，零构建、零第三方依赖，直接部署在 GitHub Pages。

本实例由两个人共用同一个账本：公开代码仓库 `MMRain/expense-tracking` 托管页面，私有数据仓库 `MMRain/expense-tracking-data` 保存账目；所有记账人共用一个 PAT，各自在设置里填写自己的**记账人名称**，账单会按记账人区分。

## 功能

- **明细**：按月查看本月收入、本月支出、账户总额（含历史结余，按截至所选月份的全部收入减全部支出累计）与记录列表，支持按类型、分类、记账人、关键词筛选，按日期分组展示；每条记录显示记账人标签。
- **记一笔 / 编辑 / 删除**：收支类型切换、分类选择、金额（精确到分）、日期、备注；自动记录当前记账人名称（编辑不改变原记账人），写入 GitHub 月度 JSON 文件。
- **统计**：近 6 个月收支趋势柱状图、当月支出分类占比环形图、年度按月汇总表（纯 SVG 绘制，无第三方图表库）。
- **设置**：
  - 数据仓库固定为 `MMRain/expense-tracking-data`（分支 `master`、目录 `data`），只需填写**记账人名称**与**共享 PAT** 并测试连接。
  - 收支分类管理（写入 `data/categories.json`）。
  - 货币符号偏好（写入 `data/settings.json`）。
  - 导出当前月 / 全部月份为 JSON 或 CSV（CSV 含「记账人」列）。
  - 一键清除当前浏览器保存的配置、Token 与本地缓存（不影响 GitHub 仓库数据）。
- **多人协作**：月份栏「刷新」手动拉取最新数据；切回标签页自动静默刷新；保存/删除遇到 SHA 冲突自动重读并重试合并。
- **快捷链接**：设置页可生成包含记账人名称与 Token 的专属链接，保存到微信收藏或浏览器书签；下次点开自动导入配置并保存到本机，即使微信清理了本地缓存也无需重新填写。

## 目录结构

```text
github-ledger/
├── index.html              # 应用入口（单页）
├── css/styles.css          # 样式（支持浅色 / 深色系统主题）
├── js/
│   ├── utils.js            # 金额、日期、Base64、CSV、转义等纯函数
│   ├── github.js           # GitHub Contents API 封装（超时、错误映射）
│   ├── store.js            # 固定数据仓库、配置 / 本地缓存 / 月度数据 / 分类 / 偏好存取
│   ├── charts.js           # SVG 柱状图与环形图
│   └── app.js              # 视图渲染与交互控制
├── data/                   # 初始示例文件（真实数据在私有数据仓库中）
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
      "user": "小明",
      "createdAt": "2026-12-28T12:30:00.000Z"
    }
  ]
}
```

- `user` 为记账人名称；读取旧记录若缺少该字段会显示为「未注明」。

分类文件 `data/categories.json`：

```json
{
  "expense": [{ "name": "餐饮", "color": "#f97316" }],
  "income": [{ "name": "工资", "color": "#22c55e" }]
}
```

## 本地预览

项目脚本使用普通 `<script defer>`（不是 ES Module），可直接双击 `index.html`（`file://`）运行；也可以启动静态服务器：

```bash
python3 -m http.server 8000
# 浏览器访问 http://localhost:8000
```

首次打开后进入「设置」，填写**记账人名称**与**共享 PAT**，点击「测试连接」，成功后保存即可。

## 部署与固定仓库

- **页面仓库（公开）**：`MMRain/expense-tracking`，`main` 分支，GitHub Pages 从 `main` / `/(root)` 发布，线上地址：
  <https://mmrain.github.io/expense-tracking/>
- **数据仓库（私有）**：`MMRain/expense-tracking-data`，分支 `master`，数据目录 `data`，仅存放 `data/2026-12.json`、`data/categories.json`、`data/settings.json` 等数据文件。
- 页面里的数据仓库配置写死在 `js/store.js` 的 `FIXED_TARGET`（owner / repo / branch / dataDir），设置页只展示、不提供修改；页面公开托管、数据私有存放可以同时成立。
- 如果要把本项目复用到自己的账号或仓库：修改 `js/store.js` 里的 `FIXED_TARGET` 后重新部署即可。

> 为什么不把真实数据放公开仓库：GitHub Pages 对公开仓库免费，私有仓库的 Pages 需要付费；把页面与数据拆开，既能免费用 Pages，又不会把真实账目提交到公开仓库。

## 共享 PAT 怎么生成

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**。
2. **Repository access**：Only select repositories，勾选私有数据仓库 `MMRain/expense-tracking-data`。
   - 如果该仓库不在可选列表里（例如不是仓库所有者，Fine-grained PAT 列不出他人个人仓库）：改用 classic PAT（**Tokens (classic)** 勾选 `repo` 范围），或把数据仓库转移到一个免费 GitHub Organization 下再生成 Fine-grained PAT。
3. **Repository permissions**：**Contents → Read and write**（Metadata 默认只读）。
4. 生成后复制 Token（只显示一次），贴到网页「设置 → 共享 Personal Access Token」里保存。

> Token 仅保存在当前浏览器的 LocalStorage 中，换设备或清除浏览器数据后需要重新填写；同一账本的所有记账人共用同一个 Token。

## 两人或多人共用这个账本

1. 所有人打开同一个页面：<https://mmrain.github.io/expense-tracking/>。
2. 进入「设置」，填写两项后保存：
   - **记账人名称**：填自己的名字或账号名（最多 20 字，会显示在每笔账单上，并用于按记账人筛选）。
   - **共享 Personal Access Token**：粘贴同一个 PAT。
3. 数据仓库固定为 `MMRain/expense-tracking-data`，分支 `master`、目录 `data`，无需填写也不能修改。
4. 协同使用：
   - 每笔记录都会写入当前设置的记账人名称，明细列表显示「记账人」标签，顶部可按记账人筛选；编辑他人记录不会改变原记账人。
   - 明细页月份栏的「刷新」可手动拉取最新数据；切回浏览器标签页时也会自动静默刷新当前月份。
   - 保存记录 / 删除记录如果碰到他人同时写入（SHA 冲突），会自动重新读取最新文件并重试，最多 3 次；仍冲突时会提示刷新后重试，不会悄悄覆盖对方数据。
   - 分类与偏好属于整文件保存，多人尽量不要同时修改；若提示冲突，刷新页面后重新保存即可。
   - 每次修改都会在数据仓库形成提交记录，可随时在 GitHub 上查看与回滚。

## 快捷链接（微信收藏 / 换设备免重填）

页面不写死 Token，但可以在「设置 → 快捷链接（微信收藏）」生成一条**专属快捷链接**：

1. 先在「GitHub 连接」填好记账人名称和 Token（每人用自己的记账人名称生成自己的链接）。
2. 点击「生成快捷链接」→「复制链接」，把链接保存到微信收藏、文件传输助手或浏览器书签。
3. 以后直接点开这条链接：页面会从网址 `#gl=...` 片段里读取配置，自动写入当前浏览器的 LocalStorage，并立刻清掉地址栏里的片段，然后正常加载账本。
4. 即使微信清理了缓存 / LocalStorage，重新点开收藏的快捷链接即可恢复配置；同一浏览器正常打开则无需再点。

> ⚠️ 链接里的配置只做了 Base64 编码（不是加密），**链接本身包含 Token**，请像密码一样保管，不要发给他人或公开分享。Token 依然不会写进代码或公开仓库。
>
> Token 或记账人名称修改后，请重新生成一条快捷链接替换旧的收藏。
## 安全说明

- 不要把 Token 写进代码或提交到任何仓库；本项目代码中不包含任何 Token 或密钥。
- 快捷链接的 `#gl=...` 片段包含 Base64 编码的 Token，属于敏感信息，请只保存在自己可信的收藏/书签中。
- Token 只存在于各自浏览器的 LocalStorage 中，页面通过 GitHub API 直接读写仓库；共享 Token 意味着持有者都能读写整个数据仓库，请只发给可信的共同记账人，不要发到公开渠道。
- 已启用 CSP：脚本只允许同源加载，网络请求只允许访问 `https://api.github.com`。
- 删除 / 修改记录前会二次确认；每次写入都会在 GitHub 产生一次提交，可随时在仓库历史中回滚。
- 如需要更细的权限隔离，可改为每人独立的 Collaborator Token（数据仓库添加协作者并各自生成 PAT），或加一层 Cloudflare Workers 代理，由 Worker 持有 Token 并校验访问者身份。

## 使用提示

- 每次写入前会先读取最新文件并携带 SHA 提交，避免覆盖其他设备的更新；若仍遇到版本冲突会自动重试，最终仍失败时点「刷新」后再重试即可。
- 多人同时记账时：切回页面会自动刷新当前月份，也可点月份栏的「刷新」按钮手动拉取最新数据。
- 月度数据按记录日期归属到对应月份文件；在别的月份记一笔会自动切换月份。
- 本地会缓存最近查看的月份、分类与偏好，网络异常时仍能查看已缓存的数据（写入需要联网）。
- 账户总额取所选月份及之前所有月度文件的累计值；查看历史月份时显示截至该月的账户总额，未来月份不计入。若历史月份读取失败会显示读取失败提示，不会按 0 处理。