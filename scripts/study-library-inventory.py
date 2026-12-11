"""两科学习资料清点：逐份记录 SHA-256、页数与每页文字状态，输出 JSON 清单。

只读源目录，输出写入项目内 artifacts/ 目录。
用法：python -I scripts/study-library-inventory.py --c "./my-c-pdfs" --ds "./my-structure-pdfs"
"""
import argparse
import hashlib
import json
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "artifacts" / "study-library-inventory"


def date_key(name):
    stem = Path(name).stem
    digits = stem.lstrip("+").split(".")
    if len(digits) == 2 and all(part.isdigit() for part in digits):
        return (int(digits[0]), int(digits[1]))
    return (99, 99)


def scan(folder, subject):
    files = sorted((f for f in folder.iterdir() if f.is_file() and f.suffix.lower() == ".pdf"),
                   key=lambda f: (date_key(f.name), f.name))
    records = []
    for file in files:
        with file.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        with pymupdf.open(file) as pdf:
            if pdf.needs_pass or not pdf.page_count:
                raise ValueError(f"PDF 无法读取：{file.name}")
            page_count = pdf.page_count
            pages = [page.get_text(sort=True) for page in pdf]
        records.append({
            "subject": subject,
            "name": file.name,
            "sha256": digest,
            "pages": page_count,
            "pageChars": [len(text.strip()) for text in pages],
            "emptyPages": [i + 1 for i, text in enumerate(pages) if not text.strip()],
        })
        print(f"{subject} {file.name}: {page_count} 页 sha256={digest[:12]}", flush=True)
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--c", type=Path, required=True)
    parser.add_argument("--ds", type=Path, required=True)
    args = parser.parse_args()
    c_records = scan(args.c.resolve(strict=True), "C 语言")
    ds_records = scan(args.ds.resolve(strict=True), "数据结构")

    by_name = {}
    for record in c_records + ds_records:
        by_name.setdefault(record["name"], []).append(record)
    same_name_diff_hash = []
    for name, records in sorted(by_name.items()):
        if len(records) > 1:
            same_name_diff_hash.append({
                "name": name,
                "subjects": [r["subject"] for r in records],
                "sha256": [r["sha256"] for r in records],
                "identical": len({r["sha256"] for r in records}) == 1,
            })
    by_hash = {}
    for record in c_records + ds_records:
        by_hash.setdefault(record["sha256"], []).append(record)
    same_content = [
        {"sha256": digest, "documents": [f'{r["subject"]}/{r["name"]}' for r in records]}
        for digest, records in sorted(by_hash.items()) if len(records) > 1
    ]

    report = {
        "subjects": {
            "C 语言": {
                "documents": len(c_records),
                "pages": sum(r["pages"] for r in c_records),
                "emptyTextPages": sum(len(r["emptyPages"]) for r in c_records),
            },
            "数据结构": {
                "documents": len(ds_records),
                "pages": sum(r["pages"] for r in ds_records),
                "emptyTextPages": sum(len(r["emptyPages"]) for r in ds_records),
            },
        },
        "sameNameDifferentHash": same_name_diff_hash,
        "sameContent": same_content,
        "records": c_records + ds_records,
    }
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUT_DIR / "inventory.json"
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "out": str(target),
        "subjects": report["subjects"],
        "sameNameDifferentHash": same_name_diff_hash,
        "sameContent": same_content,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
