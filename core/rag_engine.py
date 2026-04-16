import os
# 解决网络连接问题
os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"

from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma
from langchain_core.documents import Document

class RagEngine:
    def __init__(self, persist_dir: str = "./chroma_db_yingzi"):
        # 初始化嵌入模型
        self.embeddings = HuggingFaceEmbeddings(
            model_name="IEITYuan/Yuan-embedding-1.0",
            model_kwargs={'device': 'cpu'}
        )
        # 初始化向量数据库
        self.vector_store = Chroma(
            persist_directory=persist_dir,
            embedding_function=self.embeddings,
            collection_name="notion_memory"
        )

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