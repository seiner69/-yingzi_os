# app.py - 属于 yingzi_os 核心组件
import os
import streamlit as st
import time
import logging
from core import BrainConfig, NotionRepository, RagEngine, CognitiveKernel
from graph import create_workflow
import httpx
from notion_client import Client

# 配置页面
st.set_page_config(
    page_title="Yingzi OS 5.0",
    page_icon="🧠",
    layout="wide",
    initial_sidebar_state="expanded"
)

# 日志重定向到控制台
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")

# ================= 1. 系统初始化 (单例模式) =================
@st.cache_resource
def init_system():
    """初始化核心组件，并缓存以提升性能"""
    try:
        config = BrainConfig()
        
        # 初始化 Notion HTTP 客户端
        # NOTION_SSL_VERIFY=1 时启用 SSL 验证（默认），设为 0 可在某些企业网络下绕过代理问题
        verify_ssl = os.getenv("NOTION_SSL_VERIFY", "1") != "0"
        http_client = httpx.Client(http2=False, timeout=60.0, trust_env=True, verify=verify_ssl)
        notion = Client(auth=config.NOTION_TOKEN, client=http_client)
        
        repo = NotionRepository(config.NOTION_TOKEN, config.DB_MAP, http_client)
        rag = RagEngine()
        kernel = CognitiveKernel(config.DASHSCOPE_API_KEY)
        
        # 构建 LangGraph 应用
        app_graph = create_workflow(repo, rag, kernel)
        
        return repo, rag, kernel, app_graph
    except Exception as e:
        st.error(f"系统启动失败: {e}")
        return None, None, None, None

repo, rag, kernel, app_graph = init_system()

# ================= 2. 侧边栏：系统维护 (步骤 ⑥ - 操作) =================
with st.sidebar:
    st.header("⚙️ 神经中枢控制")

    # 初始化认知疲劳追踪
    if "query_timestamps" not in st.session_state:
        st.session_state.query_timestamps = []

    st.info("当前状态: 🟢 在线 (RAG Ready)")

    st.markdown("---")
    st.subheader("📥 碎片同步")

    if st.button("启动认知循环 (Sync)", type="primary"):
        if repo and app_graph:
            status_text = st.empty()
            progress_bar = st.progress(0)

            with st.spinner("正在扫描 Notion 传感器..."):
                unprocessed = repo.fetch_unprocessed_observations()

            if not unprocessed:
                status_text.success("✅ 没有新的碎片需要处理。")
                progress_bar.progress(100)
            else:
                total = len(unprocessed)
                for i, obs in enumerate(unprocessed):
                    # 提取文本逻辑
                    props = obs["properties"]
                    parts = []
                    raw_list = props.get("原始输入", {}).get("rich_text", [])
                    if raw_list: parts.append("".join([t["plain_text"] for t in raw_list]))
                    title_list = props.get("碎片内容", {}).get("title", [])
                    if title_list: parts.append("".join([t["plain_text"] for t in title_list]))
                    user_text = "\n".join(parts).strip()

                    status_text.text(f"正在处理 ({i+1}/{total}): {user_text[:15]}...")

                    # 🔥 触发 LangGraph 主循环 (步骤 ②③④)
                    # 捕获最终状态（含置信度）用于展示
                    final_state = app_graph.invoke({
                        "obs_id": obs["id"],
                        "raw_text": user_text,
                        "retry_count": 0,
                        "error_msg": None,
                        "analysis_result": None,
                        "hard_context": {},
                        "soft_context": ""
                    })

                    # 展示置信度
                    result = final_state.get("analysis_result", {})
                    conf = result.get("confidence", 0.5)
                    with st.expander(f"📊 碎片 {i+1} 认知报告"):
                        st.caption(f"置信度: {conf:.0%}")
                        if result.get("fact_stripped"):
                            st.text(f"事实: {result['fact_stripped'][:100]}")

                    progress_bar.progress((i + 1) / total)

                status_text.success(f"🎉 已完成 {total} 条碎片的认知内化！")
                time.sleep(2)
                st.rerun() # 刷新状态

# ================= 3. 主界面：语义交互 (步骤 ⑤ - 问答) =================
st.title("🧠 Yingzi OS: 个人现实校正系统")
st.caption("Powered by LangGraph & RAG | Engineering Edition")

tab_chat, tab_monitor = st.tabs(["💬 深度记忆检索","暂时未知"])

with tab_chat:
    # 初始化聊天历史
    if "messages" not in st.session_state:
        st.session_state.messages = [{"role": "assistant", "content": "INTJ 架构师就位。请指示。"}]

    # 显示历史消息
    for msg in st.session_state.messages:
        with st.chat_message(msg["role"]):
            st.markdown(msg["content"])

    # 处理用户输入
    if prompt := st.chat_input("输入问题，检索私有语义记忆..."):
        import time as time_module

        # 🔍 认知疲劳检测
        now = time_module.time()
        st.session_state.query_timestamps = [
            ts for ts in st.session_state.query_timestamps if now - ts < 120
        ]
        st.session_state.query_timestamps.append(now)
        query_freq = len(st.session_state.query_timestamps)

        # 高频查询（>5次/2分钟）触发节能模式
        fatigue_mode = query_freq > 5
        if fatigue_mode:
            st.warning("🪫 检测到高认知负荷，切换至节能模式（精简输出）")

        # 1. 显示用户问题
        st.session_state.messages.append({"role": "user", "content": prompt})
        with st.chat_message("user"):
            st.markdown(prompt)

        # 2. 生成回答
        with st.chat_message("assistant"):
            message_placeholder = st.empty()
            with st.spinner("检索思维宫殿中..."):
                # RAG 检索
                context = rag.query_memory(prompt, k=4)
                # AI 回答（含疲劳模式标记）
                response = kernel.simple_ask(prompt, context, fatigue_mode=fatigue_mode)

                message_placeholder.markdown(response)

                # 显式展示参考源 (增强可信度)
                with st.expander("📚 参考的潜意识记忆 (RAG Context)"):
                    st.text(context)

        # 3. 保存回答
        st.session_state.messages.append({"role": "assistant", "content": response})

