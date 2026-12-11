"""按学科+文件名+页码打印去水印后的正文，供人工取证编目问题。

只读。输出写入 artifacts/study-library-pages/ 下的 UTF-8 文件（Windows 控制台为 GBK，直接打印会乱码/报错）。
用法：python -I scripts/study-library-page-text.py --c "./my-c-pdfs" --ds "./my-structure-pdfs" "+10.10.pdf" 4 --subject "C 语言"
"""
import argparse
import json
import re
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "artifacts" / "study-library-pages"
WATERMARK = re.compile(r"公众号：像素时光机[\s\S]*?强哥计算机")
FOOTER = re.compile(r"第\s*\d+\s*页共\s*\d+\s*页")


def page_body(text):
    return re.sub(r"\s+", " ", WATERMARK.sub(" ", FOOTER.sub(" ", str(text)))).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--c", type=Path, required=True)
    parser.add_argument("--ds", type=Path, required=True)
    parser.add_argument("name")
    parser.add_argument("page", type=int)
    parser.add_argument("--subject", default=None)
    args = parser.parse_args()
    folders = []
    if args.subject in (None, "C 语言"):
        folders.append(args.c.resolve(strict=True))
    if args.subject in (None, "数据结构"):
        folders.append(args.ds.resolve(strict=True))
    out = []
    found = False
    for folder in folders:
        file = folder / args.name
        if not file.is_file():
            continue
        found = True
        with pymupdf.open(file) as pdf:
            raw = pdf[args.page - 1].get_text(sort=True)
        out.append(f"=== {file} 第 {args.page} 页 原文 ===")
        out.append(raw)
        out.append(f"=== 去水印正文（{len(page_body(raw))} 字） ===")
        out.append(page_body(raw))
    if not found:
        parser.error(f"找不到 {args.name}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stem = re.sub(r"[^\w.+-]", "_", args.name.replace(".pdf", ""))
    target = OUT_DIR / f"{stem}-p{args.page}.txt"
    target.write_text("\n".join(out), encoding="utf-8")
    print(str(target))


if __name__ == "__main__":
    main()
