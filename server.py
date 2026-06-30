"""
Yingzi OS 5.0 — FastAPI Backend
Replaces the original Streamlit app.py with a REST API.
Run: python server.py

⚠️ 所有核心模块在 lifespan 中懒加载，避免模块级导入阻塞
"""
import os
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ─── Logging ───────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

# ─── Global state (lazy — initialized in lifespan) ─────────────────────────────
repo = None
rag = None
kernel = None
app_graph = None


# ─── Lifespan (startup / shutdown) ────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    global repo, rag, kernel, app_graph

    logger.info("🚀 启动 Yingzi OS 5.0...")

    # Lazy import — avoid top-level blocking imports
    import httpx
    from dotenv import load_dotenv
    from core.config import BrainConfig
    from core.notion_repo import NotionRepository
    from core.rag_engine import RagEngine
    from core.kernel import CognitiveKernel
    from graph import create_workflow

    load_dotenv()

    verify_ssl = os.getenv("NOTION_SSL_VERIFY", "1") != "0"
    http_client = httpx.Client(http2=False, timeout=60.0, trust_env=True, verify=verify_ssl)

    config = BrainConfig()
    repo = NotionRepository(config.NOTION_TOKEN, config.DB_MAP, http_client)
    rag = RagEngine()
    kernel = CognitiveKernel(config.DASHSCOPE_API_KEY)
    app_graph = create_workflow(repo, rag, kernel)

    logger.info("✅ 系统就绪 (RAG Ready)")
    yield
    logger.info("👋 关闭 Yingzi OS")


# ─── App ───────────────────────────────────────────────────────────────────────
app = FastAPI(title="Yingzi OS 5.0 API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Pydantic schemas ──────────────────────────────────────────────────────────
class QueryRequest(BaseModel):
    query: str
    k: int = 4
    fatigue_mode: bool = False


class SyncRequest(BaseModel):
    obs_id: str
    raw_text: str


# ─── API routes ────────────────────────────────────────────────────────────────
@app.get("/api/health")
async def health():
    return {"status": "ok", "rag_ready": rag is not None}


@app.get("/api/system/status")
async def system_status():
    """
    Lightweight runtime diagnostics for the frontend shell.
    Avoids Notion calls so it can be polled safely.
    """
    if rag is None:
        return {
            "status": "starting",
            "rag_ready": False,
            "memory_count": None,
            "has_chain_anchor": False,
        }

    memory_count = None
    has_chain_anchor = False
    try:
        memory_count = rag.count_memories()
        has_chain_anchor = bool(rag.read_prev_obs_id())
    except Exception as e:
        logger.warning(f"⚠️ /api/system/status partial failure: {e}")

    return {
        "status": "ok",
        "rag_ready": True,
        "memory_count": memory_count,
        "has_chain_anchor": has_chain_anchor,
    }


@app.post("/api/query")
async def query_memory(req: QueryRequest):
    """
    RAG semantic search + kernel answering.
    Matches web/src/api/backend.ts → queryMemory()
    """
    if rag is None or kernel is None:
        raise HTTPException(status_code=503, detail="System not ready")
    try:
        context = rag.query_memory(req.query, k=req.k)
        response = kernel.simple_ask(req.query, context, fatigue_mode=req.fatigue_mode)
        return {"response": response, "context": context}
    except Exception as e:
        logger.error(f"❌ /api/query error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/observations/unprocessed")
async def list_unprocessed():
    """
    Return list of unprocessed OBSERVATION records from Notion.
    Matches web/src/api/backend.ts → fetchUnprocessed()
    """
    if repo is None:
        raise HTTPException(status_code=503, detail="System not ready")
    try:
        observations = repo.fetch_unprocessed_observations()
        results = []
        for obs in observations:
            props = obs.get("properties", {})
            parts = []
            raw_list = props.get("原始输入", {}).get("rich_text", [])
            if raw_list:
                parts.append("".join([t["plain_text"] for t in raw_list]))
            title_list = props.get("碎片内容", {}).get("title", [])
            if title_list:
                parts.append("".join([t["plain_text"] for t in title_list]))
            text = "\n".join(parts).strip()
            results.append({"id": obs["id"], "text": text})
        return results
    except Exception as e:
        logger.error(f"❌ /api/observations/unprocessed error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/analyze-preview")
async def analyze_preview(req: SyncRequest):
    """
    Run the cognitive analysis pipeline without writing back to Notion or Chroma.
    This is the safe preview half of a future preview → commit flow.
    """
    if repo is None or rag is None or kernel is None:
        raise HTTPException(status_code=503, detail="System not ready")
    try:
        from graph.brain_flow import BrainNodes

        nodes = BrainNodes(repo, rag, kernel)
        state = {
            "obs_id": req.obs_id,
            "raw_text": req.raw_text,
            "retry_count": 0,
            "error_msg": None,
            "analysis_result": None,
            "hard_context": {},
            "soft_context": "",
        }

        state.update(nodes.node_recall(state))
        while state["retry_count"] < 3:
            state.update(nodes.node_reason(state))
            state.update(nodes.node_validate(state))
            if not state.get("error_msg"):
                break

        return {
            "obs_id": req.obs_id,
            "result": state.get("analysis_result") or {},
            "status": "success" if not state.get("error_msg") else "needs_review",
            "error_msg": state.get("error_msg"),
            "retry_count": state.get("retry_count", 0),
        }
    except Exception as e:
        logger.error(f"[分析预览] 失败 obs_id={req.obs_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/sync")
async def sync_observation(req: SyncRequest):
    """
    Trigger LangGraph cognitive cycle for a single observation.
    Matches web/src/api/backend.ts → syncObservation()
    """
    if app_graph is None:
        raise HTTPException(status_code=503, detail="System not ready")
    try:
        logger.info(f"[认知同步] 开始处理 obs_id={req.obs_id}")
        logger.info(f"  原始文本: {req.raw_text[:80]}...")
        final_state = app_graph.invoke({
            "obs_id": req.obs_id,
            "raw_text": req.raw_text,
            "retry_count": 0,
            "error_msg": None,
            "analysis_result": None,
            "hard_context": {},
            "soft_context": "",
        })
        result = final_state.get("analysis_result", {})
        confidence = result.get("confidence", 0)
        fact = result.get("fact_stripped", "")
        logger.info(f"[认知同步] 完成 obs_id={req.obs_id} | 置信度={confidence:.0%} | 事实={fact[:50]}...")
        return {
            "obs_id": req.obs_id,
            "result": result,
            "status": "success",
        }
    except Exception as e:
        logger.error(f"[认知同步] 失败 obs_id={req.obs_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/")
async def root():
    return {
        "message": "Yingzi OS 5.0 API — 前端运行在 http://localhost:5173",
        "docs": "/docs",
        "health": "/api/health",
    }


# ─── Entry point ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "8501"))
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")
