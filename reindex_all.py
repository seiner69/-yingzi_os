import logging
import os
import time
from typing import Dict, List, Any
from core import BrainConfig, NotionRepository, RagEngine
import httpx

# ================= 0. 日志与配置 =================
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - [Reindex] %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)

class NotionFullScanner:
    def __init__(self):
        self.config = BrainConfig() #
        verify_ssl = os.getenv("NOTION_SSL_VERIFY", "1") != "0"
        self.http_client = httpx.Client(http2=False, timeout=60.0, verify=verify_ssl)
        self.repo = NotionRepository(self.config.NOTION_TOKEN, self.config.DB_MAP, self.http_client) #
        self.rag = RagEngine() #

    def _get_prop_text(self, prop: Dict) -> str:
        """解析 Notion 不同类型的属性值"""
        p_type = prop.get("type")
        if p_type == "title" and prop["title"]:
            return prop["title"][0]["plain_text"]
        if p_type == "rich_text" and prop["rich_text"]:
            return prop["rich_text"][0]["plain_text"]
        if p_type == "select" and prop["select"]:
            return prop["select"]["name"]
        if p_type == "multi_select" and prop["multi_select"]:
            return ", ".join([m["name"] for m in prop["multi_select"]])
        if p_type == "relation" and prop["relation"]:
            return f"(ID: {prop['relation'][0]['id']})" # 关联 ID 占位
        return ""

    def narrativize_page(self, db_key: str, properties: Dict) -> str:
        """将结构化数据转化为‘语义叙述’，增强 RAG 召回率"""
        # 1. 提取基础字段
        name = self._get_prop_text(properties.get("姓名/代号") or properties.get("情境名称") or 
                                  properties.get("模型名称") or properties.get("行动名称") or 
                                  properties.get("碎片内容") or {"type": "title", "title": []})
        
        narrative = [f"【数据源: {db_key}】 名称: {name}"]

        # 2. 根据不同数据库注入特定逻辑
        if db_key == "AGENT":
            narrative.append(f"压力下表现: {self._get_prop_text(properties.get('压力反应'))}")
            narrative.append(f"底层诉求: {self._get_prop_text(properties.get('价值诉求'))}")
            narrative.append(f"信用评级: {self._get_prop_text(properties.get('信用评级'))}")
        
        elif db_key == "SITUATION":
            narrative.append(f"当前假说: {self._get_prop_text(properties.get('当前假说'))}")
            narrative.append(f"局势稳定性: {self._get_prop_text(properties.get('稳定性'))}")
            narrative.append(f"当前状态: {self._get_prop_text(properties.get('当前状态'))}")
        
        elif db_key == "OBSERVATION":
            narrative.append(f"客观事实: {self._get_prop_text(properties.get('客观事实'))}")
            narrative.append(f"内部信号: {self._get_prop_text(properties.get('内部信号'))}")
            narrative.append(f"处理状态: {self._get_prop_text(properties.get('处理状态'))}")

        elif db_key == "MODEL":
            narrative.append(f"深度解读: {self._get_prop_text(properties.get('我的解读'))}")

        elif db_key == "ACTION":
            narrative.append(f"动机分析: {self._get_prop_text(properties.get('真实动机'))}")

        return " | ".join([n for n in narrative if ":" in n])

    def sync_all(self, incremental: bool = True):
        """执行同步循环

        Args:
            incremental: True=增量（跳过已同步记录），False=全量重建
        """
        logger.info(f"🚀 启动 Yingzi OS {'增量' if incremental else '全量'}语义建图...")
        start_time = time.time()

        # 增量模式：加载已有 notion_id 集合
        existing_ids: set = set()
        if incremental:
            existing_ids = self.rag.get_all_notion_ids()
            logger.info(f"   📦 已存在 {len(existing_ids)} 条记录，将跳过重复项")

        total_count = 0
        skipped_count = 0
        for db_key, db_id in self.config.DB_MAP.items():
            logger.info(f"📂 正在扫描数据库: {db_key} ({db_id})...")

            try:
                # 处理分页抓取 (Notion 默认一页 100 条)
                has_more = True
                next_cursor = None
                db_item_count = 0
                db_skip_count = 0

                while has_more:
                    response = self.repo.notion.databases.query(
                        database_id=db_id,
                        start_cursor=next_cursor
                    )
                    pages = response.get("results", [])

                    for page in pages:
                        notion_id = page["id"]
                        # 增量跳过：已存在于向量库则跳过
                        if incremental and notion_id in existing_ids:
                            db_skip_count += 1
                            continue

                        # 转化为叙述性文本
                        content = self.narrativize_page(db_key, page["properties"])
                        # 写入向量库
                        self.rag.add_memory(content, {
                            "notion_id": notion_id,
                            "db_key": db_key,
                            "timestamp": page["created_time"]
                        })
                        db_item_count += 1
                        total_count += 1

                    has_more = response.get("has_more")
                    next_cursor = response.get("next_cursor")

                logger.info(f"✅ {db_key} 同步完成，录入 {db_item_count} 条" +
                            (f"，跳过 {db_skip_count} 条重复" if db_skip_count else ""))
                skipped_count += db_skip_count

            except Exception as e:
                logger.error(f"❌ {db_key} 同步失败: {e}")

        duration = time.time() - start_time
        mode_str = "增量" if incremental else "全量"
        logger.info(f"✨ {mode_str}扫描结束。录入: {total_count} 条，跳过: {skipped_count} 条，耗时: {duration:.2f}s。")

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Yingzi OS 全量/增量语义建图")
    parser.add_argument("--full", action="store_true", help="强制全量重建（跳过增量去重）")
    args = parser.parse_args()

    scanner = NotionFullScanner()
    scanner.sync_all(incremental=not args.full)