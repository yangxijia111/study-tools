"""从 PDF 构建离线学习资料库，不修改源目录。

支持学科与输出目录：
  python -I scripts/import-c-library.py ".\\my-c-pdfs"                    # C 语言 -> .study-tools-data/c-library/catalog.json
  python -I scripts/import-c-library.py ".\\my-structure-pdfs" --subject 数据结构 --out artifacts/study-library-import/ds
输出目录内含 objects/<sha256>/<n>.webp 页图（按内容哈希跨学科共享）与 catalog.json（v2，带 subject）。
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile

import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / ".study-tools-data" / "c-library"
SUBJECTS = ("C 语言", "数据结构")


def check_path(path):
    if not path.resolve().is_relative_to(ROOT):
        raise ValueError(f"输出路径超出项目：{path}")
    for part in (path, *path.parents):
        if part == ROOT:
            break
        if part.is_symlink() or part.is_junction():
            raise ValueError(f"输出路径包含链接：{part}")
    return path


def date_key(file):
    match = re.fullmatch(r"\+?(\d+)\.(\d+)", file.stem)
    return tuple(map(int, match.groups())) if match else (0, 0)


def render_pdf(file, obj):
    with pymupdf.open(file) as pdf:
        if pdf.needs_pass or not pdf.page_count:
            raise ValueError(f"PDF 无法读取：{file.name}")
        pages = []
        with tempfile.TemporaryDirectory(prefix=".render-", dir=obj.parent) as temp:
            stage = Path(temp) / "pages"
            stage.mkdir()
            for number, page in enumerate(pdf, 1):
                rect = page.rect
                scale = min(1800 / rect.width, 2700 / rect.height, 4)
                pixels = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB)
                Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples).save(
                    stage / f"{number}.webp", quality=89, method=4
                )
                pages.append(page.get_text(sort=True).strip())
            (stage / "text.json").write_text(json.dumps(pages, ensure_ascii=False), encoding="utf-8")
            if not obj.exists():
                stage.rename(obj)
    return pages


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--subject", choices=SUBJECTS, default="C 语言", help="学科标签，写入 catalog.json")
    parser.add_argument("--out", type=Path, default=None,
                        help="输出目录（项目内）；缺省为 .study-tools-data/c-library，catalog 文件名为 catalog.json")
    args = parser.parse_args()
    folder = args.folder.resolve(strict=True)
    if args.out:
        library = check_path(args.out.resolve())
        catalog_name = "catalog.json"
    else:
        library = LIBRARY
        catalog_name = "catalog.json"
    sources = sorted(
        (file for file in folder.iterdir() if file.is_file() and file.suffix.lower() == ".pdf"),
        key=lambda file: (date_key(file), file.name),
    )
    if not sources:
        parser.error("所选目录没有 PDF")
    objects = check_path(library / "objects")
    objects.mkdir(parents=True, exist_ok=True)
    catalog = check_path(library / catalog_name)
    documents = []
    for file in sources:
        with file.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        obj = check_path(objects / digest)
        if obj.exists():
            pages = json.loads(check_path(obj / "text.json").read_text(encoding="utf-8"))
            for number in range(1, len(pages) + 1):
                if not check_path(obj / f"{number}.webp").is_file():
                    raise ValueError(f"已导入的页面缺失：{file.name} 第 {number} 页")
        else:
            pages = render_pdf(file, obj)
        documents.append({"name": file.name, "object": digest, "pages": pages})
        print(f"{args.subject} {file.name}: {len(pages)} 页", flush=True)
    with tempfile.TemporaryDirectory(prefix=".catalog-", dir=library) as temp:
        pending = Path(temp) / "catalog.json"
        pending.write_text(json.dumps({"version": 2, "subject": args.subject, "documents": documents}, ensure_ascii=False), encoding="utf-8")
        os.replace(pending, catalog)
    print(f"已导入 {args.subject} {len(documents)} 份资料，{sum(len(doc['pages']) for doc in documents)} 页 -> {catalog}")


if __name__ == "__main__":
    main()
