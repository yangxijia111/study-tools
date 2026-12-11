#!/usr/bin/env python3
"""检查参赛PPT结构、文本容量、引用关系及动画目标。"""
from __future__ import annotations
import json
import math
import re
import sys
import zipfile
from pathlib import Path
from PIL import ImageFont
from lxml import etree
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

ROOT=Path(__file__).resolve().parents[1]
PPT=ROOT/'deliverables'/'学习工作台_数智新技艺校内选拔赛介绍.pptx'
CACHE=ROOT/'.cache'/'competition-ppt'
sys.path.insert(0,str(ROOT/'ppt-master'/'skills'/'ppt-master'/'scripts'))
from pptx_animations import validate_pptx_animation_package

prs=Presentation(PPT)
ns={'p':'http://schemas.openxmlformats.org/presentationml/2006/main',
    'a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
font_cache={}
issues=[]
capacity=[]
texts=[]
counts={'slides':len(prs.slides),'text_shapes':0,'pictures':0,'charts':0,'groups':0,'notes':0,'transitions':0}


def width_pt(text,size,bold=False,face='Microsoft YaHei'):
    path='C:/Windows/Fonts/aptos.ttf' if face=='Aptos' else 'C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc'
    if not Path(path).exists(): path='C:/Windows/Fonts/msyh.ttc'
    if path not in font_cache: font_cache[path]=ImageFont.truetype(path,200)
    return font_cache[path].getlength(text)*size/200


def lines_for(text,width,size,bold,face):
    lines=1; current=''
    for ch in text:
        if ch=='\n': lines+=1;current='';continue
        if current and width_pt(current+ch,size,bold,face)>width:
            lines+=1;current=ch
        else: current+=ch
    return lines


def scan(shapes,slide_idx):
    for sh in shapes:
        if sh.shape_type==MSO_SHAPE_TYPE.GROUP:
            counts['groups']+=1
            scan(sh.shapes,slide_idx)
            continue
        if sh.shape_type==MSO_SHAPE_TYPE.PICTURE: counts['pictures']+=1
        if sh.has_chart: counts['charts']+=1
        if not sh.has_text_frame or not sh.text.strip(): continue
        counts['text_shapes']+=1
        texts.append(sh.text)
        if any(t in sh.text for t in ['TODO','lorem','Click to add','【待','待补充','undefined','NaN']):
            issues.append({'slide':slide_idx,'type':'placeholder','text':sh.text})
        tf=sh.text_frame
        avail_w=(sh.width-tf.margin_left-tf.margin_right)/12700
        avail_h=(sh.height-tf.margin_top-tf.margin_bottom)/12700
        height=0
        for p in tf.paragraphs:
            if not p.text: continue
            rr=[r for r in p.runs if r.text]
            size=max([r.font.size.pt if r.font.size else 18 for r in rr] or [18])
            face=rr[0].font.name if rr else 'Microsoft YaHei'
            bold=any(r.font.bold for r in rr)
            for r in rr:
                if not r.font.name or not r.font.size:
                    issues.append({'slide':slide_idx,'type':'implicit_font','text':r.text})
                if r.font.size and r.font.size.pt<12:
                    issues.append({'slide':slide_idx,'type':'small_font','text':r.text})
            n=lines_for(p.text,avail_w,size,bold,face)
            spacing=p.line_spacing if isinstance(p.line_spacing,float) else 1.15
            height+=n*size*spacing+(p.space_after.pt if p.space_after else 0)
        if height>avail_h*1.15+2:
            capacity.append({'slide':slide_idx,'text':sh.text,'box_height_pt':round(avail_h,1),
                             'estimated_height_pt':round(height,1),'width_pt':round(avail_w,1)})


assert 20<=len(prs.slides)<=30
for i,s in enumerate(prs.slides,1):
    scan(s.shapes,i)
    notes=s.notes_slide.notes_text_frame.text
    if '【讲述建议】' in notes and '【证据与口径】' in notes: counts['notes']+=1
    else: issues.append({'slide':i,'type':'missing_notes'})
    if s._element.find('p:transition',ns) is not None: counts['transitions']+=1
    for sh in s.shapes:
        if min(sh.left,sh.top)<-5000 or sh.left+sh.width>prs.slide_width+5000 or sh.top+sh.height>prs.slide_height+5000:
            issues.append({'slide':i,'type':'outside_canvas','shape':sh.name})

with zipfile.ZipFile(PPT) as z:
    names=set(z.namelist())
    for name in names:
        if name.endswith('.xml') or name.endswith('.rels'):
            etree.fromstring(z.read(name))
    for s in prs.slides:
        for rel in s.part.rels.values():
            if not rel.is_external:
                assert rel.target_part.blob,rel.target_ref
    chart_parts=[n for n in names if re.fullmatch(r'ppt/charts/chart\d+\.xml',n)]
    assert chart_parts,'缺少原生图表'
    assert any(n.startswith('ppt/embeddings/') for n in names),'缺少图表数据工作簿'

validate_pptx_animation_package(PPT,require_supported_effects=True)
assert counts['notes']==len(prs.slides)
assert counts['transitions']==len(prs.slides)
report={'file':str(PPT),'counts':counts,'errors':issues,'text_capacity_candidates':capacity,
        'size_bytes':PPT.stat().st_size,'animations':'valid','source_policy':'历史与当前增量统计分开，不等同学习效果实验'}
CACHE.mkdir(parents=True,exist_ok=True)
(CACHE/'structure-check.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False,indent=2))
if issues: raise SystemExit(1)
