from notion_client import Client
from typing import Dict, List, Any, Optional
import logging

logger = logging.getLogger(__name__)

class NotionProp:
    """静态工厂：生成符合 Notion API 格式的属性数据"""
    @staticmethod
    def title(content: str) -> Dict: 
        return {"title": [{"text": {"content": str(content)}}]}
    
    @staticmethod
    def rich_text(content: str) -> Dict: 
        return {"rich_text": [{"text": {"content": str(content)}}]}
    
    @staticmethod
    def select(name: str) -> Dict: 
        return {"select": {"name": str(name)}}
    
    @staticmethod
    def multi_select(names: List[str]) -> Dict: 
        return {"multi_select": [{"name": str(n)} for n in names]}
    
    @staticmethod
    def relation(ids: List[str]) -> Dict: 
        return {"relation": [{"id": i} for i in ids]}

class NotionRepository:
    def __init__(self, token: str, db_map: Dict[str, str], http_client):
        self.notion = Client(auth=token, client=http_client)
        self.db_map = db_map

    def fetch_unprocessed_observations(self) -> List[Dict]:
        """① 扫描传感器入口：获取所有‘未处理’的碎片"""
        try:
            return self.notion.databases.query(
                database_id=self.db_map["OBSERVATION"],
                filter={"property": "处理状态", "select": {"equals": "未处理"}}
            ).get("results", [])
        except Exception as e:
            logger.error(f"❌ 读取观察库失败: {e}")
            return []

    def fetch_active_names(self, db_key: str, name_field: str) -> List[str]:
        """② 提取现有实体名单用于 Prompt 上下文注入"""
        try:
            query = self.notion.databases.query(database_id=self.db_map[db_key], page_size=100)
            names = []
            for page in query.get("results", []):
                props = page["properties"]
                title_obj = props.get(name_field, {}).get("title", [])
                if title_obj:
                    names.append(title_obj[0]["plain_text"])
            return list(set(names))
        except Exception as e:
            logger.warning(f"⚠️ 获取 {db_key} 上下文失败: {e}")
            return []

    def fetch_agent_profiles(self) -> List[Dict]:
        """提取完整人物档案（压力反应、价值诉求、信用评级）用于博弈推演"""
        try:
            query = self.notion.databases.query(database_id=self.db_map["AGENT"], page_size=100)
            profiles = []
            for page in query.get("results", []):
                props = page["properties"]
                name_obj = props.get("姓名/代号", {}).get("title", [])
                if not name_obj:
                    continue
                name = name_obj[0]["plain_text"]
                profiles.append({
                    "name": name,
                    "pressure_response": self._get_prop_text(props.get("压力反应", {})),
                    "value_seeking": self._get_prop_text(props.get("价值诉求", {})),
                    "credit_rat": self._get_prop_text(props.get("信用评级", {})),
                })
            return profiles
        except Exception as e:
            logger.warning(f"⚠️ 获取人物档案失败: {e}")
            return []

    def _get_prop_text(self, prop: Dict) -> str:
        """解析 Notion 属性为可读文本"""
        p_type = prop.get("type", "")
        if p_type == "title" and prop.get("title"):
            return prop["title"][0]["plain_text"]
        if p_type == "rich_text" and prop.get("rich_text"):
            return prop["rich_text"][0]["plain_text"]
        if p_type == "select" and prop.get("select"):
            return prop["select"]["name"]
        if p_type == "multi_select" and prop.get("multi_select"):
            return ", ".join([m["name"] for m in prop["multi_select"]])
        return ""

    def get_or_update_entity(self, db_key: str, name_field: str, name_value: str, extra_props: Dict) -> str:
        """③ 核心迭代逻辑：如果存在则更新属性，不存在则新建"""
        query = self.notion.databases.query(
            database_id=self.db_map[db_key],
            filter={"property": name_field, "title": {"equals": name_value}}
        )
        
        if query["results"]:
            page_id = query["results"][0]["id"]
            if extra_props:
                self.notion.pages.update(page_id=page_id, properties=extra_props)
                logger.info(f"   🔄 [迭代] 更新实体 [{db_key}]: {name_value}")
            return page_id
        
        # 不存在则新建
        props = {name_field: NotionProp.title(name_value)}
        if extra_props:
            props.update(extra_props)
        new_page = self.notion.pages.create(parent={"database_id": self.db_map[db_key]}, properties=props)
        logger.info(f"   ✨ [新建] 创建实体 [{db_key}]: {name_value}")
        return new_page["id"]

    def create_action(self, name: str, motive: str, context_ids: List[str]):
        """[遗漏补全]：在 ACTION 库创建行动计划"""
        try:
            self.notion.pages.create(
                parent={"database_id": self.db_map["ACTION"]},
                properties={
                    "行动名称": NotionProp.title(name),
                    "真实动机": NotionProp.select(motive),
                    "关联-情境": NotionProp.relation(context_ids)
                }
            )
            logger.info(f"   [行] 创建行动: {name}")
        except Exception as e:
            logger.error(f"❌ 创建行动失败: {e}")

    def update_observation_record(self, page_id: str, analysis: Dict, relations: Dict):
        """[遗漏补全]：回写分析结果并标记为’已处理’"""
        try:
            # 置信度转为可显示的标签
            confidence = analysis.get("confidence", 0.5)
            if confidence >= 0.8:
                conf_label = "高置信"
            elif confidence >= 0.5:
                conf_label = "中置信"
            else:
                conf_label = "待确认"

            props = {
                "客观事实": NotionProp.rich_text(analysis.get("fact_stripped", "")),
                "内部信号": NotionProp.multi_select(analysis.get("internal_signals", [])),
                "关联-主体": NotionProp.relation(relations["agents"]),
                "关联-情境": NotionProp.relation(relations["situations"]),
                "关联-模型": NotionProp.relation(relations.get("models", [])),
                "处理状态": NotionProp.select("已处理"),
            }
            # 置信等级字段（如果 Notion 数据库无此字段则静默跳过）
            try:
                props["置信等级"] = NotionProp.select(conf_label)
            except Exception:
                pass
            self.notion.pages.update(page_id=page_id, properties=props)
            logger.info("   ✅ 碎片已归档并标记为[已处理]")
        except Exception as e:
            logger.error(f"❌ 归档记录失败: {e}")