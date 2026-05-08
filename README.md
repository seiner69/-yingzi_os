# Yingzi OS 5.0 — 影子军师

> 个人现实校正系统 | LangGraph 认知流程 + Chroma RAG + 通义千问

前端为 **React + TypeScript + Vite**，后端为 **FastAPI**（`server.py`）。旧版 Streamlit（`app.py`）已废弃，日常请用 Web 界面。更完整的架构、API 与排障记录见 **[ARCHITECTURE.md](ARCHITECTURE.md)**。

---

## 项目结构

```
yingzi_os/
├── server.py              # FastAPI 入口（当前使用）
├── app.py                 # 旧版 Streamlit（已废弃，可删）
├── requirements.txt       # Python 依赖
├── reindex_all.py         # 全量/增量记忆重构
├── .env                   # 环境变量
├── ARCHITECTURE.md        # 架构、API、阶段与问题日志
├── core/
│   ├── config.py          # BrainConfig
│   ├── notion_repo.py     # NotionRepository
│   ├── rag_engine.py      # RagEngine（Chroma）
│   └── kernel.py          # CognitiveKernel（DashScope）
├── graph/
│   └── brain_flow.py      # LangGraph 工作流
└── web/                   # React 前端
    ├── package.json
    ├── vite.config.ts     # 开发端口 5174；/api 代理 → localhost:8501
    └── src/
        ├── pages/Chat.tsx     # 记忆检索
        └── pages/Sync.tsx     # 认知同步（Notion 未处理碎片）
```

---

## 快速启动

### 1. 环境变量

在项目根目录 `.env` 中配置（示例）：

```env
NOTION_TOKEN=secret_xxx
DASHSCOPE_API_KEY=sk-xxx
DB_ID_OBSERVATION=xxx
DB_ID_AGENT=xxx
DB_ID_SITUATION=xxx
DB_ID_ACTION=xxx
DB_ID_MODEL=xxx
# 可选：企业网络 SSL
# NOTION_SSL_VERIFY=0
```

### 2. Python 依赖

```bash
cd yingzi_os   # 仓库根目录
pip install -r requirements.txt
```

### 3. 启动后端（FastAPI）

```bash
python server.py
```

默认监听 **`http://0.0.0.0:8501`**。健康检查：`GET http://localhost:8501/api/health`（应返回 `rag_ready: true`）。

若提示端口占用（Windows `10048`），请先结束已占用 8501 的进程，或设置环境变量 `PORT` 后同步修改 `web/vite.config.ts` 中的 proxy `target`。

### 4. 启动前端（Vite）

```bash
cd web
npm install
npm run dev
```

开发地址：**http://localhost:5174/**（`vite.config.ts` 中固定为 5174）。前端通过代理访问 `/api/*`，无需单独配置 CORS 即可联调。

生产构建：

```bash
cd web
npm run build
```

静态资源在 `web/dist/`，可由任意静态服务器或 Nginx 托管，并将 `/api` 反代到后端。

---

## 核心流程

### 全量 / 增量记忆重构（Reindex）

```bash
# 默认增量（跳过已同步，较快）
python reindex_all.py

# 强制全量重建
python reindex_all.py --full
```

将 Notion 中多个库写入本地 **Chroma** 向量库。详见脚本内说明。

### 日常认知同步（Web）

在 Notion **OBSERVATION（碎片库）** 写入新内容并保持「未处理」后：

1. 浏览器打开前端，进入 **「认知同步」**。
2. **扫描传感器**：拉取未处理碎片列表。
3. **启动认知循环**：对每条执行 LangGraph（Recall → Reason → Validate → Sync），并回写 Notion / RAG。

### 记忆检索（Web）

在 **「记忆检索」** 页面对话：基于 RAG 上下文由认知内核回答。高频请求会触发 **认知疲劳**（约 2 分钟内超过 5 次会进入节能模式，输出更精简）。

---

## Notion 数据库映射

| 数据库       | 用途                         |
|--------------|------------------------------|
| OBSERVATION  | 碎片库，原始输入             |
| AGENT        | 人物库、压力与价值等         |
| SITUATION    | 情境库、假说与状态           |
| ACTION       | 行动库、方案与动机           |
| MODEL        | 模型库、思维模型解读         |

---

## 技术栈

| 层级       | 技术 |
|------------|------|
| 前端       | React 19、TypeScript、Vite 6、Tailwind CSS 4、shadcn/ui、Zustand、React Router 7 |
| 后端       | FastAPI、Uvicorn |
| 大模型     | 通义千问（DashScope） |
| 向量库     | Chroma（本地持久化） |
| 嵌入模型   | `shibing624/text2vec-base-chinese`（见 ARCHITECTURE 问题记录） |
| 工作流     | LangGraph |
| Notion     | Notion API v2（`notion-client`） |

---

## 故障排查

| 现象 | 建议 |
|------|------|
| `8501` 端口被占用 | 关闭旧 `python`/`uvicorn` 或改 `PORT` 并改 Vite proxy |
| 前端无法访问接口 | 确认后端已启动；开发时依赖 Vite 对 `/api` 的代理 |
| `AttributeError`（Notion） | `pip install notion-client --upgrade` |
| HuggingFace / 嵌入下载慢 | 可配置镜像，见 ARCHITECTURE 问题日志 |
| SSL 与 Notion | 仅在必要时 `.env` 设置 `NOTION_SSL_VERIFY=0` |

更多环境差异（WSL / Windows、Chroma 路径等）见 **[ARCHITECTURE.md](ARCHITECTURE.md)** 第六节起的问题追踪。

---

## 影子军师在做什么

1. **提炼本质** — 从碎片中剥离情绪噪声，尽量落到可验证事实。  
2. **博弈预判** — 在行动前推演多方反应链，减少盲区。  
3. **规律沉淀** — 把经验结构进 RAG，新问题不必从零想起。  
4. **置信自知** — 区分高/低置信结论，避免在不确定处过度消耗。  
5. **疲劳守护** — 高频查询时自动压缩输出，降低认知负荷。

目标：**减少人际与决策中的能量损耗，把注意力留给高价值创造。**
