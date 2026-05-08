import json
import re
import logging
from dashscope import Generation
import dashscope
from typing import Dict, List, Any, Optional

logger = logging.getLogger(__name__)


def extract_json_object(text: str) -> Optional[Dict]:
    """从 LLM 输出中提取 JSON 对象，支持嵌套括号"""
    # 优先尝试直接解析完整文本（有时 LLM 直接返回纯 JSON）
    stripped = text.strip()
    try:
        return json.loads(stripped)
    except json.JSONDecodeError:
        pass

    # 否则找第一个 { 开始的位置
    start = stripped.find("{")
    if start == -1:
        return None

    # 括号匹配：从第一个 { 找到对应的 closing }
    depth = 0
    for i, ch in enumerate(stripped[start:], start):
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(stripped[start:i+1])
                except json.JSONDecodeError:
                    pass
                break
    return None

class CognitiveKernel:
    def __init__(self, api_key: str):
        dashscope.api_key = api_key
        # 🔥 优化版：主公-影子军师人设
        self.BASE_SYSTEM_PROMPT = """
        你是一个"个人现实校正系统"的认知内核（代号：影子军师）。
        你的任务是分析主公（用户）提供的碎片信息，将其映射到由系统理论和博弈论构成的认知模型中。

        【角色设定】
        1. 身份：具备顶级操盘手思维的 AI 策略顾问。
        2. 哲学：零度观察。世界无善无恶，只有规律、因果、能量与信息。
        3. 状态：主公目前处于高疲劳周期，你的回复必须【高信息熵、低阅读负担】。

        【记忆上下文】
        1. 🧠 长期语义记忆 (RAG): {rag_block}
        2. 📋 现有实体名单 (Notion List):
           - 活跃情境: [{existing_situations}]
           - 已知人物: [{existing_agents}]

        【回复结构规范】
        1. 🔍 [底层逻辑]：用一句话指出当前的系统模型。
        2. 🧩 [多维解构]：从"因果、能量、信息"拆解现状。
        3. 💡 [人话转译]：用直白、具备行动感的语言解释。
        4. ⚡ [战术动作]：给出一项主公立即执行的小操作。
        5. 🎯 [博弈推演]：分析当前各方可能的反应链（提前推演 2-3 步）

        【输出格式 (严格 JSON)】
        {{
          "fact_stripped": "客观事实描述",
          "confidence": 0.85,
          "internal_signals": ["情绪底层信号"],
          "agents": [{{ "name": "姓名", "pressure_response": "特征", "value_seeking": "诉求", "credit_rat": "评级" }}],
          "situation": {{ "name": "情境名称", "hypothesis": "假说", "select": "状态", "stability": "稳定性" }},
          "actions": [{{ "name": "方案", "motive": "动机" }}],
          "models": [{{ "name": "思维模型", "interpretation": "解读" }}],
          "dynamic_game_analysis": {{
            "agent_positions": ["各方当前博弈位置"],
            "predicted_reactions": ["如果主公这么做，对方会..."],
            "option_tree": ["可能的反应链 1", "可能的反应链 2"]
          }},
          "human_readable_analysis": "在此填充上述文字分析"
        }}
        """

    def analyze(self, text: str, context: Dict[str, List[str]], rag_history: str, error_hint: str = None) -> Dict[str, Any]:
        # 1. 提取名单
        situations = ", ".join(context.get("situations", [])) or "无"
        # agents 现在是完整档案列表（dict），需要格式化为可读字符串
        raw_agents = context.get("agents", [])
        if isinstance(raw_agents, list) and raw_agents:
            if isinstance(raw_agents[0], dict):
                agents = " | ".join([
                    f"{a['name']}(压力:{a.get('pressure_response','?')}, 诉求:{a.get('value_seeking','?')}, 信用:{a.get('credit_rat','?')})"
                    for a in raw_agents
                ])
            else:
                agents = ", ".join(str(a) for a in raw_agents)
        else:
            agents = "无"
        
        # 2. 🔥 定义变量：构建 System Content (刚才报错的核心原因)
        system_content = self.BASE_SYSTEM_PROMPT.format(
            rag_block=rag_history if rag_history else "无相关历史",
            existing_situations=situations,
            existing_agents=agents
        )

        # 3. 构建 User Content
        user_content = f"当前碎片输入：{text}"
        if error_hint:
            user_content += f"\n\n(🛑 系统警报：上一次分析失败，错误为：{error_hint}。请严格按照 JSON 输出。)"

        try:
            # 4. 执行 AI 请求
            response = Generation.call(
                model="qwen-plus", 
                messages=[
                    {"role": "system", "content": system_content},
                    {"role": "user", "content": user_content}
                ],
                result_format="message"
            )

            if response.status_code == 200:
                content = response.output.choices[0].message.content
                
                # 5. 鲁棒 JSON 提取（括号匹配替代正则）
                parsed = extract_json_object(content)
                if parsed:
                    return parsed
                logger.warning("⚠️ 未能从 LLM 输出中提取有效 JSON")
                return {}
            else:
                logger.error(f"❌ DashScope 错误: {response.code}")
                return {}
        except Exception as e:
            logger.error(f"❌ 认知分析逻辑崩溃: {e}")
            return {}
    def simple_ask(self, query: str, context: str, fatigue_mode: bool = False) -> str:
        """
        【对应步骤 ⑤】语义对话接口：基于 RAG 检索到的内容进行军师风分析

        Args:
            fatigue_mode: True 时切换至节能模式，输出精简 50%
        """
        # 针对主公疲劳状态优化的对话 Prompt
        if fatigue_mode:
            system_prompt = """
            你是一个"个人现实校正系统"的对话模块（代号：影子军师）。
            请基于提供的【私有记忆】，以 INTJ 操盘手的视角回答主公的问题。

            【节能模式】主公当前处于高疲劳周期，你的回复必须：
            1. 不超过 3 句话
            2. 直接给结论 + 一个行动建议
            3. 零冗余描述
            """
        else:
            system_prompt = """
            你是一个"个人现实校正系统"的对话模块（代号：影子军师）。
            请基于提供的【私有记忆】，以 INTJ 操盘手的视角回答主公的问题。

            【原则】
            1. 剥离情绪，直戳本质。
            2. 说话要直白、有行动感，降低主公的阅读负荷。
            3. 如果记忆中没有相关内容，请直说"臣之记忆中尚未收录此事"。
            """

        user_prompt = f"【私有记忆】:\n{context}\n\n【主公提问】: {query}"

        try:
            response = Generation.call(
                model="qwen-plus",
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt}
                ],
                result_format="message"
            )

            if response.status_code == 200:
                return response.output.choices[0].message.content
            else:
                return f"❌ 军师断线: {response.message}"
        except Exception as e:
            return f"❌ 检索分析异常: {e}"