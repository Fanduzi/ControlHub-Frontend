# ControlHub 前端控制台（`v1.25.0`）

[English](README.md) | **简体中文**

**ControlHub** 零信任数据库治理与 SRE 运维一体化平台的操作员控制台（SPA）。基于 **Vite 8**、**React 19**、**React Router v7**、**TanStack Query v5**、TypeScript、Tailwind CSS v4、shadcn/ui（`@base-ui/react`）、CodeMirror 6、`@xyflow/react` 与 `use-intl`（简体中文 / 英文）构建，配套 Vitest 单元测试与 Playwright 端到端测试。

在生产环境中，构建产物 `dist/` 通过 `go:embed`（`-tags console_embed`）直接内嵌到纯 Go 单体二进制 `cmd/server` 中，由进程内同源 BFF（`internal/consolebff`）提供服务：

- **生产环境零 Node.js 运行时依赖**
- **严格控制首屏 JS 入口文件 `<= 7` 个**（编辑器、拓扑图、结果图表与工作台导出弹窗均采用 `React.lazy()` + `Suspense` 按需懒加载）
- **零第三方图表库依赖** — 纯原生 SVG 图表，内置键盘方向键导航、主题适配与无障碍 `sr-only` 数据表回退

---

## 闭环架构总览

```mermaid
flowchart LR
    UI["前端控制台 SPA (Vite 8 + React 19)"] --> BFF["Go 同源 BFF (HttpOnly AES-GCM 会话)"]
    BFF --> API["ControlHub 控制面 (Go)"]
    API --> WB["六引擎只读查询工作台 (MySQL/TiDB/PG/CH/Redis/Mongo)"]
    API --> EXP["受控数据导出 (.csv / .ndjson / .xlsx 加密归档)"]
    API --> CHG["SQL 预检审核 + 多级审批 + 隔离变更执行器"]
    API --> OBS["CMDB 资产 + 拓扑 + 数据库诊断 + 事件 + SLO"]
    AI["BYOA AI 助手与本地 MCP 桥接"] --> API
```

---

## 核心亮点（`v1.25.0`）

- **双工作区导航（`数据库` / `SRE 运维`）**：支持在当前页面原地秒切工作区，跨工作区待审批角标实时联动，支持可折叠运维工具分组与 `Cmd/Ctrl+K` 全局命令面板。
- **六引擎零信任查询工作台（`/query`）**：
  - **纯 SVG 查询结果可视化（`表格 | 转置 | 图表`）**：懒加载柱状图、折线图、面积图与饼图，原生适配深浅色主题变量，支持悬停与键盘（`←` / `→` / `Esc`）实时读数、`原始值 / 求和 / 均值 / 计数` 聚合、Top-N 截断（饼图尾部自动归入「其他」）、PostgreSQL 与 ClickHouse `UInt64` 字符串数值解析、严格保留 `NULL` 断层（绝不伪造为 0），并在治理层强制排除脱敏/受限列与截断单元格。
  - **工作台内受控数据导出（支持 `.xlsx` / CSV / NDJSON）**：直接在查询工作台内拉起导出申请弹窗，无需跳转页面、完整保留当前工作表标签页、SQL 与查询结果；新增零依赖流式 Excel `.xlsx` 导出（冻结首行、AutoFilter 自动筛选、防公式注入、64 位大整数防精度丢失）。
  - **非关系型与分析型引擎深度对象浏览器**：
    - **Redis**：支持平铺搜索与前缀树模式（`:` / `_` / `-` 分隔符）、零越权虚拟授权前缀根节点、管道批量 `TYPE` + 人类可读 `TTL` 徽章、游标分页加载及按类型智能生成只读命令草稿，并在侧边栏内置可折叠前缀树面板。
    - **MongoDB**：受控集合与索引浏览器，展示文档量/存储体积统计、`唯一 / TTL / 复合 / 部分` 索引标签、隐藏未授权字段索引数量提示，点击索引标签即可预填命中索引的 `db.<col>.find(...)` 模板。
    - **ClickHouse**：基于 `system.tables` 与 `system.columns` 展示表引擎（`MergeTree` 等）、`ORDER BY` / `PARTITION BY` / `PRIMARY KEY` 元数据芯片、列类型与脱敏标记、一键插入标识符，并支持按需展开 **活跃分区（Active Partitions）** 面板查看 `system.parts` 分区行数、压缩前后体积与压缩比。
- **SQL 变更治理、Schema 对比与数据库诊断（`/databases/schema-diff`、`/changes`、`/databases`）**：集成 SQL 预检审核规则、变更影响面分析、多级审批与生产 Step-Up TOTP、隔离 DDL/DML Runner 执行以及数据库健康/负载/慢查询/维护诊断。
- **BYOA Copilot 与 MCP 闭环**：内置自带模型/本地 Agent（`controlhub-agent-bridge`）对话抽屉与实时 MCP 受控工具；悬浮 AI 触发按钮自动避让底部右下角分页栏；内置交互式分步引导（Walkthrough）。

---

## 同类平台客观对比

| 维度 | ControlHub（`v1.25.0`） | Bytebase | Archery | Yearning |
|---|---|---|---|---|
| **架构与部署** | 单一纯 Go 二进制内嵌 Vite 8 SPA（`go:embed`，生产零 Node） | Go 二进制 + 内嵌 Vue SPA（社区版 / 企业版分层） | Python / Django + Celery + Redis | Go + Vue（聚焦 MySQL） |
| **只读工作台与多引擎支持** | 六引擎统一治理：MySQL、TiDB、PostgreSQL、ClickHouse、Redis、MongoDB + SVG 图表 + 受控 `.xlsx`/CSV/NDJSON 导出 | 覆盖多款 SQL 与部分 NoSQL（高级脱敏与审批策略部分位于付费版） | 通过插件支持多种 SQL/NoSQL | 主打 MySQL / MariaDB SQL 审核与查询 |
| **非关系型深度浏览** | 原生受控 Redis 前缀树（`TYPE`/`TTL`）、MongoDB 索引浏览、ClickHouse 活跃分区（`system.parts`） | 核心聚焦关系型数据库 Schema 变更流 | 基础实例浏览与查询执行 | 仅关系型数据库 |
| **运维与故障闭环** | 原生内置 CMDB、拓扑图、数据库诊断、慢查询、事件响应、值班排班、Runbook、SLO | 聚焦数据库变更生命周期（不含 SRE 事件/CMDB 平面） | 聚焦 DBA 工单与查询 | 聚焦 SQL 审核与查询工单 |
| **DDL/DML 变更治理** | SQL 预检规则、Schema Diff、多级审批、生产 TOTP 二次校验、隔离执行器 | 强大的 GitOps、迁移流水线与丰富的 SQL 审核规则库 | 基于 Inception / goInception 审核与流转 | 内置 SQL 审核与审批流 |
| **AI / MCP 集成** | 原生 BYOA Copilot 抽屉 + 本地 Agent Bridge + 受控个人 MCP Token | 商业版提供 AI SQL 助手 | 依赖社区或外部扩展 | 支持较有限 |
| **客观取舍说明** | 较新生态；定位自托管数据库+SRE 一体化团队，而非仅面向 GitHub PR 的独立 SQL Linter | SQL 审核规则生态成熟；部分企业治理能力需商业授权 | 国内 DBA 社区积累深厚；Python/Celery 运维栈相对较重且界面偏传统 | 纯 MySQL 团队上手轻快；多引擎与 SRE 运维闭环范围较窄 |

---

## 界面预览

以下实拍图均截取自 `v1.25.0` 控制台（`1440×900`）：

| 双工作区与数据库资产大盘 | 查询工作台纯 SVG 结果图表 |
|---|---|
| ![双工作区与数据库资产大盘](docs/screenshots/workspace-studio.png) | ![查询工作台纯 SVG 结果图表](docs/screenshots/workbench-chart-xlsx.png) |
| 一键切换「数据库」与「运维 SRE」双工作区，统一查看六大引擎状态与健康评分。 | 零第三方依赖内联纯 SVG 柱状/折线/面积/饼图，严格剔除脱敏列并自动避让底部分页栏。 |

| 工作台内受控 `.xlsx` 导出弹窗 | 跨库 Schema Diff 结构比对 |
|---|---|
| ![工作台内受控 XLSX 导出弹窗](docs/screenshots/workbench-export-xlsx.png) | ![跨库 Schema Diff 结构比对](docs/screenshots/schema-diff.png) |
| 在 `/query` 工作台内直接提交 Excel（`.xlsx`）/ CSV / NDJSON 导出审批单，保留当前 SQL 与查询结果上下文。 | MySQL/TiDB/PostgreSQL 实时结构漂移比对，内置并排 DDL 差异与 SHA-256 指纹。 |

| SQL 变更 3 秒安全预检 | 数据库 5 维健康画像与容量预测 |
|---|---|
| ![SQL 变更 3 秒安全预检](docs/screenshots/change-preflight.png) | ![数据库 5 维健康画像](docs/screenshots/db-diagnostics-health.png) |
| 并发 6 项上线前安全体检与不可变只读影响预检无缝嵌入审批流程。 | 0–100 五维健康评分、检查覆盖矩阵、容量剩余预测与 24 小时负载分布图。 |

---

## 架构与模块地图

应用采用 React Router v7（`src/App.tsx`）与 TanStack Query v5，由 Go 服务端（`cmd/server`）托管静态 SPA。

| 模块 | 职责 | 文档 |
|---|---|---|
| `src/` | Vite SPA 入口（`src/main.tsx`）与懒加载路由表（`src/App.tsx`） | — |
| `app/` | 控制台页面、布局与异常/未找到边界 | [README](app/README.md) |
| `components/query/` | 六引擎查询工作台、纯 SVG 结果图表、工作台内导出与 Redis/Mongo/ClickHouse 浏览器 | [README](components/query/README.md) |
| `components/resources/` | 资产清单界面与命名视图控件 | [README](components/resources/README.md) |
| `components/settings/` | 系统设置、RBAC 成员、凭据金库、Webhook 与初始化引导 | [README](components/settings/README.md) |
| `lib/` | 纯前端工具（`query-result-chart.ts`、列统计、选区与导出序列化、URL/会话状态） | [README](lib/README.md) |
| `services/` | 同源 `/api/proxy` 类型安全 API 客户端 | [README](services/README.md) |
| `types/` | 与后端 OpenAPI 对齐的 `camelCase` 传输类型定义 | [README](types/README.md) |
| `tests/` | Vitest 单元、组件、i18n 对齐与契约测试套件 | [README](tests/README.md) |

---

## 本地开发

### Node 运行时

前端要求 **Node `22.22.0`**（由根目录 `.tool-versions` 精确锁定），`predev` 与 `prebuild` 会自动执行 `npm run check:runtime` 校验。

```bash
npm ci
npm run dev
```

开发服务默认监听 `http://127.0.0.1:3100`，并将 `/api` 与 `/agent-bridge` 代理至 `CONTROLHUB_DEV_BACKEND_ORIGIN`（默认 `http://127.0.0.1:8080`）。若需与生产同构联调，可执行 `npm run build` 后将 Go `cmd/server` 的 `CONTROLHUB_CONSOLE_DIR` 指向 `$PWD/dist`。

### 本地验证命令

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

Playwright 端到端测试（`npm run test:e2e`）使用单 worker 运行，以保证按操作员账号隔离的工作区持久化并发校验严格可靠。

---

## 同源 BFF 安全边界

登录页（`/login`）通过 Go 同源 BFF（`/api/operator-session` 或 OIDC/SSO）完成认证，并将后端凭据封装进 `HttpOnly`、`SameSite=Strict`、AES-256-GCM 加密的 Cookie（`controlhub.operator-session`）。浏览器面向控制平面的 API 请求均经由 `/api/proxy/*` 同源代理在进程内注入凭据，明确拒绝浏览器伪造 `Authorization` 请求头与跨站写操作（可选的本地 Agent Bridge 直接与本机回环地址 `http://127.0.0.1:4318` 通信）。
