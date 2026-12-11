"""只读提取指定 PDF，派生资料仅写入本工作区。

用法：python -I scripts/read-ds-notes.py "./my-structure-pdfs" [--render]
"""
import argparse
from pathlib import Path
import hashlib
import json
import re
import pdfplumber

ROOT = Path(__file__).resolve().parent.parent
DEST = ROOT / 'artifacts' / 'course-alignment-20261023' / 'notes'
FILES = ['+10.8.pdf', '+10.9.pdf', '+10.10.pdf', '+10.13.pdf', '+10.14.pdf', '10.15.pdf', '10.16.pdf', '10.19.pdf', '10.20.pdf', '10.21.pdf', '10.22.pdf', '10.23.pdf']

def target(path):
    resolved = path.resolve()
    if not resolved.is_relative_to(ROOT):
        raise RuntimeError(f'Output outside workspace: {resolved}')
    return resolved

def extract(source_folder):
    target(DEST).mkdir(parents=True, exist_ok=True)
    manifest = []
    for name in FILES:
        source = source_folder / name
        pages = []
        with pdfplumber.open(source) as pdf:
            for i, page in enumerate(pdf.pages):
                text = page.extract_text() or ''
                pages.append({'page': i + 1, 'width': page.width, 'height': page.height, 'characters': len(text.strip()), 'images': len(page.images), 'text': text})
        record = {'name': name, 'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'pages': pages}
        slug = name.lstrip('+').removesuffix('.pdf')
        target(DEST / f'{slug}.json').write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
        target(DEST / f'{slug}.txt').write_text('\n\n'.join(f'=== Page {p["page"]} ===\n{p["text"]}' for p in pages), encoding='utf-8')
        summary = {k: v for k, v in record.items() if k != 'pages'}
        summary.update(pageCount=len(pages), characters=sum(p['characters'] for p in pages), scannedPages=[p['page'] for p in pages if p['characters'] < 50])
        manifest.append(summary)
        print(json.dumps(summary, ensure_ascii=False))
    target(DEST / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')

def render(source_folder):
    import pypdfium2 as pdfium
    from PIL import Image, ImageDraw
    for name in FILES:
        slug = name.lstrip('+').removesuffix('.pdf')
        pdf = pdfium.PdfDocument(str(source_folder / name))
        thumbs = []
        for i in range(len(pdf)):
            page = pdf[i]
            bitmap = page.render(scale=1.25)
            image = bitmap.to_pil().convert('RGB')
            path = target(DEST / f'{slug}-p{i+1:02d}.png')
            image.save(path)
            image.thumbnail((560, 740))
            thumb = Image.new('RGB', (580, 780), 'white')
            thumb.paste(image, ((580-image.width)//2, 28))
            ImageDraw.Draw(thumb).text((12, 6), f'{slug} / p{i+1}', fill='black')
            thumbs.append(thumb)
            page.close()
        for offset in range(0, len(thumbs), 8):
            group = thumbs[offset:offset+8]
            sheet = Image.new('RGB', (580*min(4, len(group)), 780*((len(group)+3)//4)), '#d8dde5')
            for j, thumb in enumerate(group):
                sheet.paste(thumb, ((j % 4)*580, (j//4)*780))
            sheet.save(target(DEST / f'{slug}-sheet-{offset//8+1}.png'))
        pdf.close()
        print(f'Rendered {slug}: {len(thumbs)} pages')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, help='包含待处理 PDF 的目录')
    parser.add_argument('--render', action='store_true', help='生成页图而非提取文字')
    args = parser.parse_args()
    source_folder = args.folder.resolve(strict=True)
    if args.render:
        render(source_folder)
    else:
        extract(source_folder)
