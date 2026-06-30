import os
# 解决网络连接问题
os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"

from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma
from langchain_core.documents import Document

class RagEngine:
    def __init__(self, persist_dir: str = None):
        if persist_dir is None:
            # 默认为项目根目录下的 chroma_db_yingzi
            persist_dir = os.path.join(os.path.dirname(__file__), "..", "chroma_db_yingzi")
        import sys; sys.stdout.reconfigure(encoding="utf-8")
        # 初始化嵌入模型（已缓存 shibing624/text2vec-base-chinese）
        self.embeddings = HuggingFaceEmbeddings(
            model_name="shibing624/text2vec-base-chinese",
            model_kwargs={'device': 'cpu'}
        )
        # 初始化向量数据库
        self.vector_store = Chroma(
            persist_directory=persist_dir,
            embedding_function=self.embeddings,
            collection_name="notion_memory"
        )
        self._chain_file = os.path.join(persist_dir, ".obs_chain")

    def add_memory(self, content: str, metadata: dict):
        """【对应步骤 ④】写入语义记忆，供 reindex_all.py 调用"""
        doc = Document(page_content=content, metadata=metadata)
        self.vector_store.add_documents([doc])

    def query_memory(self, query: str, k: int = 3) -> str:
        """【对应步骤 ②/⑤】语义检索，供 app.py 和 brain_flow.py 调用"""
        results = self.vector_store.similarity_search(query, k=k)
        if not results:
            return "无相关历史记忆"
        return "\n".join([f"- {res.page_content}" for res in results])

    def get_by_obs_id(self, obs_id: str) -> str:
        """通过 obs_id 查询单条记忆（用于因果链回溯）"""
        results = self.vector_store.get(where={"obs_id": obs_id}, limit=1)
        if not results or not results.get("documents"):
            return ""
        return results["documents"][0]

    def read_prev_obs_id(self) -> str:
        """读取最近一次处理的 obs_id（因果链锚点）"""
        if os.path.exists(self._chain_file):
            with open(self._chain_file, "r") as f:
                return f.read().strip()
        return ""

    def write_prev_obs_id(self, obs_id: str):
        """写入当前 obs_id，为下一次 recall 准备"""
        with open(self._chain_file, "w") as f:
            f.write(obs_id)

    def get_all_notion_ids(self) -> set:
        """返回向量库中所有已存储的 notion_id（用于增量同步）"""
        try:
            results = self.vector_store.get(limit=10000)
            if not results or not results.get("metadatas"):
                return set()
            return {m.get("notion_id") for m in results["metadatas"] if m.get("notion_id")}
        except Exception:
            return set()

    def count_memories(self) -> int:
        """返回向量库中的记忆条数，用于运行态诊断"""
        try:
            results = self.vector_store.get(limit=10000)
            return len(results.get("ids", [])) if results else 0
        except Exception:
            return 0

    def upsert_memory(self, content: str, metadata: dict):
        """写入或更新语义记忆（幂等操作）"""
        doc = Document(page_content=content, metadata=metadata)
        self.vector_store.upsert(documents=[content], metadatas=[metadata], ids=[metadata.get("notion_id", "")])
