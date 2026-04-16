# __init__.py - 属于 yingzi_os 核心组件
from .config import BrainConfig
from .notion_repo import NotionRepository, NotionProp
from .rag_engine import RagEngine
from .kernel import CognitiveKernel

# 显式定义导出的模块，方便编辑器索引和代码提示
__all__ = [
    "BrainConfig", 
    "NotionRepository", 
    "NotionProp", 
    "RagEngine", 
    "CognitiveKernel"
]