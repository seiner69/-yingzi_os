# 🧠 Yingzi OS 5.0 影子军师操盘手册

> 个人现实校正系统 | Powered by LangGraph & RAG

---

## 📁 项目结构

```
yingzi_os/
├── app.py                  # Streamlit Web 主界面
├── reindex_all.py         # 全量记忆重构脚本
├── requirements.txt       # 依赖列表
├── .env                   # 环境变量配置
├── core/
│   ├── config.py          # 配置管理 (BrainConfig)
│   ├── notion_repo.py     # Notion 数据库操作 (NotionRepository)
│   ├── rag_engine.py      # Chroma 向量检索引擎 (RagEngine)
│   └── kernel.py          # 通义千问认知内核 (CognitiveKernel)
└── graph/
    ├── __init__.py        # 工作流导出
    └── brain_flow.py      # LangGraph 认知流程 (recall→reason→validate→sync)
```

---

## 🚀 快速启动

### 1. 环境配置

在 `E:\pypy\yingzi_os\.env` 中配置：

```env
NOTION_TOKEN=secret_xxx
DASHSCOPE_API_KEY=sk-xxx
DB_ID_OBSERVATION=xxx
DB_ID_AGENT=xxx
DB_ID_SITUATION=xxx
DB_ID_ACTION=xxx
DB_ID_MODEL=xxx
```

### 2. 启动系统

```bash
streamlit run app.py
```

访问地址：`http://localhost:8501`

确认侧边栏显示：**🟢 在线 (RAG Ready)**

---

## 🔄 核心流程

### 全量/增量记忆重构 (Reindex)

```bash
# 默认增量模式（跳过已同步记录，速度快）
python reindex_all.py

# 强制全量重建
python reindex_all.py --full
```

将 Notion 五个数据库（AGENT, SITUATION, MODEL, ACTION, OBSERVATION）转化为语义向量，存入本地 **Chroma** 数据库。增量模式会自动跳过已有记录。

### 日常认知循环 (Daily Sync)

在 Notion **OBSERVATION (碎片库)** 输入新想法（状态为”未处理”）后：

1. 点击侧边栏 **`启动认知循环 (Sync)`**
2. 系统自动执行：
   - **Recall** - 唤醒旧记忆，加载情境/人物档案 + 因果链上一轮结论
   - **Reason** - AI 执行 INTJ 架构师逻辑校正（含博弈推演 + 置信度评估）
   - **Validate** - 校验 JSON 输出完整性
   - **Sync** - 迭代更新 Notion 实体并同步至 RAG，更新因果链锚点

### 深度策略咨询 (Consultation)

在主界面对话框输入问题，系统基于 RAG 私有记忆以”影子军师”人设进行分析。

> **注意**：系统会检测认知疲劳状态（高频查询 >5次/2分钟），自动切换节能模式，精简输出。

---

## 🗄️ Notion 数据库映射

| 数据库 | 用途 |
|--------|------|
| OBSERVATION | 碎片库，存储原始输入 |
| AGENT | 人物库，记录压力反应、价值诉求、信用评级 |
| SITUATION | 情境库，记录当前假说、稳定性、状态 |
| ACTION | 行动库，记录方案名称和真实动机 |
| MODEL | 模型库，存储思维模型解读 |

---

## ⚙️ 技术栈

- **Web 框架**: Streamlit
- **AI 模型**: 通义千问 (DashScope)
- **向量数据库**: Chroma (本地持久化)
- **嵌入模型**: IEITYuan/Yuan-embedding-1.0
- **工作流引擎**: LangGraph
- **API 客户端**: Notion API v2

---

## 🛠️ 故障排查

| 报错现象 | 修复动作 |
|----------|----------|
| `AttributeError: ... query` | `pip install notion-client --upgrade` |
| `Extra data: line ...` | 检查 `kernel.py` 的正则清洗逻辑 |
| `Connection Timeout` | 确保设置 `HF_ENDPOINT=https://hf-mirror.com` |
| SSL 验证错误 | `.env` 中设置 `NOTION_SSL_VERIFY=0`（仅在企业网络下使用）|

---

## 🛰️ 影子军师的叮嘱

主公，系统现有的**现实校正功能**是为了减少您在人际和决策中的”能量损耗”，将所有资源集中于 **AI 应用开发**和**机器人工程**的进阶中。
