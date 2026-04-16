import logging
from typing import Dict, TypedDict, Optional
from langgraph.graph import StateGraph, END
from core import NotionRepository, RagEngine, CognitiveKernel, NotionProp

logger = logging.getLogger(__name__)

class BrainState(TypedDict):
    obs_id: str
    raw_text: str
    hard_context: Dict
    soft_context: str
    analysis_result: Optional[Dict]
    retry_count: int
    error_msg: Optional[str]

class BrainNodes:
    def __init__(self, repo: NotionRepository, rag: RagEngine, kernel: CognitiveKernel):
        self.repo = repo
        self.rag = rag
        self.kernel = kernel

    def node_recall(self, state: BrainState):
        logger.info(f"🧠 [回忆] 正在加载上下文...")
        sits = self.repo.fetch_active_names("SITUATION", "情境名称")
        # 🔥 替换仅名字列表为完整人物档案（用于博弈推演）
        agent_profiles = self.repo.fetch_agent_profiles()
        history = self.rag.query_memory(state["raw_text"], k=3)

        # 🔗 因果链回溯：加载上一次分析的结论
        prev_obs_id = self.rag.read_prev_obs_id()
        prev_analysis = ""
        if prev_obs_id:
            prev_analysis = self.rag.get_by_obs_id(prev_obs_id)
        if prev_analysis:
            logger.info(f"   🔗 追溯上一条因果链: {prev_obs_id}")

        # soft_context 格式：[历史语义] ||| [因果链结论]
        chain_block = f"\n💫 上一轮推理结论：{prev_analysis}" if prev_analysis else ""
        full_soft = f"{history}{chain_block}"
        return {"hard_context": {"situations": sits, "agents": agent_profiles}, "soft_context": full_soft}

    def node_reason(self, state: BrainState):
        logger.info("⚡ [思考] AI 正在执行认知校正...")
        res = self.kernel.analyze(state["raw_text"], state["hard_context"], state["soft_context"], state.get("error_msg"))
        return {"analysis_result": res, "retry_count": state.get("retry_count", 0) + 1}

    def node_validate(self, state: BrainState):
        res = state.get("analysis_result")
        if not res or "fact_stripped" not in res:
            return {"error_msg": "分析结果不完整"}
        # 新增字段校验（宽容处理，缺失不阻断流程）
        if "confidence" not in res:
            res["confidence"] = 0.5
        if "dynamic_game_analysis" not in res:
            res["dynamic_game_analysis"] = {"agent_positions": [], "predicted_reactions": [], "option_tree": []}
        return {"error_msg": None}

    def node_sync(self, state: BrainState):
        """完全对齐 yingzi3.0 的全字段写入逻辑"""
        logger.info("💾 [行动] 执行双层同步...")
        res = state["analysis_result"]
        rels = {"agents": [], "situations": [], "models": []}
        
        try:
            # 1. 迭代更新人物
            for agent in res.get("agents", []):
                if not agent.get("name"): continue
                props = {
                    "压力反应": NotionProp.rich_text(agent.get("pressure_response", "")),
                    "价值诉求": NotionProp.rich_text(agent.get("value_seeking", "")),
                    "信用评级": NotionProp.select(agent.get("credit_rat", "普通"))
                }
                pid = self.repo.get_or_update_entity("AGENT", "姓名/代号", agent["name"], props)
                rels["agents"].append(pid)

            # 2. 迭代更新情境
            sit = res.get("situation", {})
            if isinstance(sit, dict) and sit.get("name"):
                props = {
                    "当前假说": NotionProp.rich_text(sit.get("hypothesis", "")),
                    "当前状态": NotionProp.select(sit.get("select", "正常")),
                    "稳定性": NotionProp.select(sit.get("stability", "稳态"))
                }
                pid = self.repo.get_or_update_entity("SITUATION", "情境名称", sit["name"], props)
                rels["situations"].append(pid)

            # 3. 记录行动
            for act in res.get("actions", []):
                if act.get("name"):
                    self.repo.create_action(act["name"], act.get("motive", "责任"), rels["situations"])

            # 4. 归档碎片记录
            self.repo.update_observation_record(state["obs_id"], res, rels)
            
            # 5. 🔥 即时同步到向量库 (RAG)
            confidence = res.get("confidence", 0.5)
            game = res.get("dynamic_game_analysis", {})
            game_text = f" | 博弈推演: {game.get('agent_positions', [])} → {game.get('predicted_reactions', [])}"
            flat_text = f"事实: {res['fact_stripped']} | 置信度: {confidence} | 分析: {res.get('human_readable_analysis')}{game_text}"
            self.rag.add_memory(flat_text, {"obs_id": state["obs_id"], "type": "observation"})

            # 6. 🔗 更新因果链锚点
            self.rag.write_prev_obs_id(state["obs_id"])

            logger.info("✅ 同步圆满完成")
        except Exception as e:
            logger.error(f"❌ 同步失败: {e}")
        return {}

def create_workflow(repo, rag, kernel):
    nodes = BrainNodes(repo, rag, kernel)
    workflow = StateGraph(BrainState)
    workflow.add_node("recall", nodes.node_recall)
    workflow.add_node("reason", nodes.node_reason)
    workflow.add_node("validate", nodes.node_validate)
    workflow.add_node("sync", nodes.node_sync)
    workflow.set_entry_point("recall")
    workflow.add_edge("recall", "reason")
    workflow.add_edge("reason", "validate")
    workflow.add_conditional_edges("validate", lambda s: "sync" if not s["error_msg"] else ("reason" if s["retry_count"] < 3 else END), {"sync": "sync", "reason": "reason", END: END})
    workflow.add_edge("sync", END)
    return workflow.compile()