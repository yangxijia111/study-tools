"""把某学科目录下每份 PDF 的逐页去水印正文导出为 UTF-8 文本，供人工编目/复核。

只读源目录。用法：python -I scripts/study-library-dump-text.py --c ... --ds ... --subject 数据结构 [--out 目录]
"""
import argparse
import json
import re
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
WATERMARK = re.compile(r"公众号：像素时光机[\s\S]*?强哥计算机")
FOOTER = re.compile(r"第\s*\d+\s*页共\s*\d+\s*页")


def page_body(text):
    return re.sub(r"\s+", " ", WATERMARK.sub(" ", FOOTER.sub(" ", str(text)))).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--c", type=Path, required=True)
    parser.add_argument("--ds", type=Path, required=True)
    parser.add_argument("--subject", required=True, choices=["C 语言", "数据结构"])
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()
    folder = (args.c if args.subject == "C 语言" else args.ds).resolve(strict=True)
    out_dir = args.out or ROOT / "artifacts" / "study-library-pages" / ("c" if args.subject == "C 语言" else "ds")
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted((f for f in folder.iterdir() if f.suffix.lower() == ".pdf"),
                   key=lambda f: (f.stem.lstrip("+"), f.name))
    summary = []
    for file in files:
        with pymupdf.open(file) as pdf:
            chunks = []
            page_count = pdf.page_count
            for number, page in enumerate(pdf, 1):
                raw = page.get_text(sort=True)
                body = page_body(raw)
                footer = FOOTER.search(raw)
                printed = footer.group(0) if footer else "(无页脚)"
                chunks.append(f"----- 第 {number} 页（PDF 页序）｜页脚：{printed}｜正文 {len(body)} 字 -----\n{body}")
        target = out_dir / (file.stem + ".txt")
        target.write_text("\n\n".join(chunks), encoding="utf-8")
        summary.append({"name": file.name, "pages": page_count, "file": str(target)})
    print(json.dumps({"subject": args.subject, "out": str(out_dir), "files": len(summary)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
