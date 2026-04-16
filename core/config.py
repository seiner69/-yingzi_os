# config.py - 属于 yingzi_os 核心组件
import os
from dotenv import load_dotenv

class BrainConfig:
    def __init__(self):
        load_dotenv()
        self.NOTION_TOKEN = os.getenv("NOTION_TOKEN")
        self.DASHSCOPE_API_KEY = os.getenv("DASHSCOPE_API_KEY")
        self.DB_MAP = {
            "OBSERVATION": os.getenv("DB_ID_OBSERVATION"),
            "AGENT": os.getenv("DB_ID_AGENT"),
            "SITUATION": os.getenv("DB_ID_SITUATION"),
            "ACTION": os.getenv("DB_ID_ACTION"),
            "MODEL": os.getenv("DB_ID_MODEL"),
        }