# -*- coding: utf-8 -*-
"""Compress README screenshots into public/images/ with ASCII names for SEO pages."""
import os
from PIL import Image

SRC = r"D:/AI/shuyu/Code/BigBanana-AI-Director/images"
DST = r"D:/AI/shuyu/Code/BigBanana-AI-Director/public/images"
os.makedirs(DST, exist_ok=True)

MAPPING = {
    "剧本创作.png": "tutorial-script.png",
    "镜头九宫格.png": "grid-storyboard.png",
    "成片导出.png": "export-final.png",
    "角色场景.png": "character-assets.png",
    "世界观.png": "world-building.png",
    "镜头与帧.png": "shots-keyframes.png",
    "镜头与帧1.png": "shots-keyframes2.png",
    "导演工作台.png": "director-desk.png",
    "导入整篇小说.png": "novel-import.png",
    "剧本与故事.png": "script-story.png",
    "CutOs剪辑.png": "cutos-editing.png",
    "项目管理.png": "project-management.png",
    "提示词管理.png": "prompt-management.png",
}

MAX_W = 1200

for src_name, dst_name in MAPPING.items():
    src_path = os.path.join(SRC, src_name)
    dst_path = os.path.join(DST, dst_name)
    img = Image.open(src_path)
    if img.mode in ("RGBA", "P", "LA"):
        img = img.convert("RGB")
    if img.width > MAX_W:
        ratio = MAX_W / img.width
        img = img.resize((MAX_W, int(img.height * ratio)), Image.LANCZOS)
    img.save(dst_path, "JPEG", quality=84, optimize=True, progressive=True)
    kb = os.path.getsize(dst_path) / 1024
    print(f"{src_name} -> {dst_name}: {img.width}x{img.height} {kb:.0f}KB")
