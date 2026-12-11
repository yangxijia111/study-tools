#!/usr/bin/env python3
"""生成数智新技艺参赛项目介绍，原生对象、备注与轻量动画均可编辑。"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image
from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_DATA_LABEL_POSITION, XL_LEGEND_POSITION
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache' / 'competition-ppt'
OUT = ROOT / 'deliverables' / '学习工作台_数智新技艺校内选拔赛介绍.pptx'
TOOLS = ROOT / 'ppt-master' / 'skills' / 'ppt-master' / 'scripts'
sys.path.insert(0, str(TOOLS))
from pptx_animations import create_sequence_timing_xml, validate_pptx_animation_package
from pptx_transitions import create_transition_xml

W, H = 13.333333, 7.5
BG = 'FFFFFF'
PRIMARY = '137C72'
ACCENT = 'D69A2D'
TEXT = '142A2D'
MUTED = '53696C'
DARK = '101D24'
LIGHT = 'EAF4F1'
LINE = 'C8DAD5'
WHITE = 'FFFFFF'
SOFT = 'F4F8F6'
ON_DARK = 'B6CECA'
FONT, NUM = 'Microsoft YaHei', 'Aptos'
PNS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
ANS = 'http://schemas.openxmlformats.org/drawingml/2006/main'

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(W), Inches(H)
prs.core_properties.title = '学习工作台 · 2026年数智新技艺作品介绍'
prs.core_properties.subject = '自主研发应用类 · 项目介绍与演示'
prs.core_properties.author = 'Study Tools 项目团队'
prs.core_properties.keywords = '学习工作台,数智新技艺,可视化学习,本地优先'
prs.core_properties.comments = '基于2026-11-19工作区资料制作；学校及团队信息由参赛团队正式提交前核对。'
slides_meta = []
all_motion = []


def rgb(v):
    return RGBColor.from_string(v)


def font_run(run, size, color=TEXT, bold=False, face=FONT):
    run.font.name = face
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = rgb(color)
    rpr = run._r.get_or_add_rPr()
    for tag in ['a:latin', 'a:ea', 'a:cs']:
        item = rpr.find('{%s}%s' % (ANS, tag.split(':')[1]))
        if item is None:
            item = OxmlElement(tag)
            rpr.append(item)
        item.set('typeface', face)
    rpr.set('lang', 'zh-CN')


def txt(s, text, x, y, w, h, size=22, color=TEXT, bold=False,
        face=FONT, align=PP_ALIGN.LEFT, valign=MSO_ANCHOR.TOP):
    box = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    box.name = str(text).replace('\n', ' ')[:60]
    tf = box.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = valign
    for i, line_text in enumerate(str(text).split('\n')):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.space_before = Pt(0)
        p.space_after = Pt(3 if i else 0)
        p.line_spacing = 1.15
        run = p.add_run()
        run.text = line_text
        font_run(run, size, color, bold, face)
    return box


def rect(s, x, y, w, h, fill=LIGHT, line=None, radius=False):
    shp = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE,
                             Inches(x), Inches(y), Inches(w), Inches(h))
    shp.name = '信息面板'
    shp.fill.solid()
    shp.fill.fore_color.rgb = rgb(fill)
    shp.line.fill.background() if line is None else None
    shp._element.spPr.append(OxmlElement('a:effectLst'))
    if line:
        shp.line.color.rgb = rgb(line)
        shp.line.width = Pt(.8)
    if radius:
        shp.adjustments[0] = .04
    return shp


def line(s, x1, y1, x2, y2, color=LINE, width=1.1, arrow=False):
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(width)
    if arrow:
        ln = c._element.spPr.find('{%s}ln' % ANS)
        end = OxmlElement('a:tailEnd')
        end.set('type', 'triangle')
        end.set('w', 'med')
        end.set('len', 'med')
        ln.append(end)
    return c


def dot(s, x, y, d=.12, color=PRIMARY):
    p = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d))
    p.fill.solid()
    p.fill.fore_color.rgb = rgb(color)
    p.line.fill.background()
    return p


def chip(s, text, x, y, w=None, dark=False, accent=False):
    w = w or max(.7, len(text) * .16 + .28)
    rect(s, x, y, w, .37, ACCENT if accent else (PRIMARY if dark else LIGHT), radius=True)
    return txt(s, text, x + .10, y + .055, w - .20, .26, 13,
               DARK if accent else (WHITE if dark else PRIMARY), True)


def mark(s):
    return len(s.shapes)


def block(s, start, name):
    shapes = list(s.shapes)[start:]
    if not shapes:
        return None
    g = s.shapes.add_group_shape(shapes)
    g.name = name
    return g


def motion(s, groups):
    targets = []
    for i, g in enumerate(groups):
        if g is not None:
            targets.append({'shape_id': g.shape_id, 'delay_ms': 100 + i * 140,
                            'effect': 'entrance_fade', 'duration': .40,
                            'trigger': 'with-previous'})
    if targets:
        root = etree.fromstring((f'<root xmlns:p="{PNS}" xmlns:a="{ANS}" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' + create_sequence_timing_xml(targets, duration=.4) + '</root>').encode())[0]
        s._element.append(root)
    transition = etree.fromstring((f'<root xmlns:p="{PNS}" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' + create_transition_xml('fade', .45, advance_on_click=True) + '</root>').encode())[0]
    timing = s._element.find('{%s}timing' % PNS)
    if timing is not None:
        s._element.insert(list(s._element).index(timing), transition)
    else:
        s._element.append(transition)
    all_motion.append(targets)


def page(title, section, subtitle='', source='', dark=False):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = rgb(DARK if dark else BG)
    c, m = (WHITE, ON_DARK) if dark else (TEXT, MUTED)
    txt(s, section, .58, .30, 10, .27, 12, PRIMARY if not dark else ON_DARK, True)
    txt(s, title, .58, .83, 12.10, .69, 36, c, True)
    if subtitle:
        txt(s, subtitle, .60, 1.63, 12.05, .56, 19, m)
    num = len(prs.slides)
    txt(s, source or 'Study Tools · 项目介绍 · 2026-11-19', .60, 7.03, 11.60, .26, 12, m)
    txt(s, f'{num:02d}', 12.18, 7.00, .54, .29, 14, m, face=NUM, align=PP_ALIGN.RIGHT)
    slides_meta.append({'slide': num, 'title': title, 'section': section, 'source': source})
    return s


def notes(s, talk, sources, extra=''):
    s.notes_slide.notes_text_frame.text = (
        f'【讲述建议】\n{talk}\n\n【证据与口径】\n{sources}\n\n'
        f'【动画】\n淡化转场0.45秒，主要内容自动错峰淡入0.40秒，点击控制换页。'
        f'对象和图形均可继续编辑。\n\n{extra}'
    )


def image(s, path, x, y, w, h, crop=None):
    path = ROOT / path
    if crop:
        CACHE.mkdir(parents=True, exist_ok=True)
        out = CACHE / (path.stem + '-' + '-'.join(map(str, crop)) + '.png')
        with Image.open(path) as im:
            cw, ch = im.size
            im.crop(tuple(round(v * n) for v, n in zip(crop, (cw, ch, cw, ch)))).save(out)
        path = out
    with Image.open(path) as im:
        iw, ih = im.size
    scale = min(w / iw, h / ih)
    dw, dh = iw * scale, ih * scale
    pic = s.shapes.add_picture(str(path), Inches(x + (w-dw)/2), Inches(y + (h-dh)/2),
                               width=Inches(dw), height=Inches(dh))
    pic.name = f'真实界面：{path.stem}'
    return pic


def shot(s, path, x, y, w, h, caption, crop=None):
    h = min(h, 6.30-y)
    with Image.open(ROOT/path) as im:
        iw, ih = im.size
    if crop:
        iw *= crop[2]-crop[0]
        ih *= crop[3]-crop[1]
    scale = min(w/iw, h/ih)
    dw, dh = iw*scale, ih*scale
    dx, dy = x+(w-dw)/2, y+(h-dh)/2
    rect(s, dx-.035, dy-.035, dw+.07, dh+.07, SOFT, LINE)
    image(s, path, x, y, w, h, crop)
    txt(s, caption, x, y+h+.13, w, .36, 13, MUTED)


def rows(s, items, x, y, w, step=.98, dark=False):
    for i, (head, detail) in enumerate(items):
        yy = y + i * step
        txt(s, head, x, yy, w, .39, 23 if step > .9 else 20, WHITE if dark else TEXT, True)
        txt(s, detail, x, yy+.43, w, max(.30, step-.49), 17 if step > .9 else 16, ON_DARK if dark else MUTED)


def arrow_node(s, label, detail, x, y, w=2.3, h=1.15, dark=False, number=''):
    rect(s, x, y, w, h, PRIMARY if dark else LIGHT, radius=True)
    if number:
        txt(s, number, x+.16, y+.15, .48, .36, 18, ON_DARK if dark else PRIMARY, True, NUM)
    txt(s, label, x+.18+( .48 if number else 0), y+.16, w-.36-(.48 if number else 0), .40,
        23, WHITE if dark else TEXT, True)
    if detail:
        txt(s, detail, x+.18, y+.66, w-.36, .61, 16, ON_DARK if dark else MUTED)


def step_line(s, items, y=3.05, dark=False):
    groups = []
    n = len(items)
    gap = .32
    w = (12.10 - gap*(n-1))/n
    for i, (head, detail) in enumerate(items):
        x = .60 + i*(w+gap)
        a = mark(s)
        if i:
            line(s, x-gap+.03, y+.53, x-.03, y+.53, PRIMARY, 1.7, True)
        arrow_node(s, head, detail, x, y, w, 1.38, dark, f'{i+1:02d}')
        groups.append(block(s, a, f'步骤{i+1}：{head}'))
    return groups


def metric(s, value, label, x, y, w=3.4, dark=False, detail=''):
    txt(s, value, x, y, w, 1.03, 66, ACCENT if dark else PRIMARY, True, NUM)
    txt(s, label, x, y+1.17, w, .44, 22, WHITE if dark else TEXT, True)
    if detail:
        txt(s, detail, x, y+1.77, w, .63, 16, ON_DARK if dark else MUTED)


# 01 封面：芯片母题直接来自产品的模块集成机制。
s = page('学习工作台', '2026 数智新技艺 · 作品介绍', dark=True)
s.shapes[1].text_frame.clear()
a = mark(s)
txt(s, '学习工作台', .66, 1.55, 6.2, .94, 56, WHITE, True)
txt(s, 'Study Tools', .69, 2.62, 5.5, .57, 30, ON_DARK, face=NUM)
txt(s, '让理解、实践与复习\n在一个窗口中持续发生', .69, 3.55, 6.0, 1.33, 30, WHITE, True)
chip(s, '自主研发应用类', .69, 5.40, 2.12, dark=True)
chip(s, '可视化学习', 3.00, 5.40, 1.80, dark=True)
g1 = block(s, a, '封面标题')
a = mark(s)
rect(s, 8.05, 1.68, 3.35, 3.35, PRIMARY, radius=True)
rect(s, 8.29, 1.92, 2.87, 2.87, DARK, radius=True)
txt(s, 'St', 8.70, 2.37, 2.06, 1.25, 78, WHITE, True, NUM, PP_ALIGN.CENTER)
txt(s, 'LEARN · BUILD · REVIEW', 8.29, 4.22, 2.87, .30, 12, ON_DARK, face=NUM, align=PP_ALIGN.CENTER)
for i in range(6):
    yy = 2.05 + i*.49
    line(s, 7.45, yy, 8.05, yy, ON_DARK, 1.4)
    line(s, 11.40, yy, 12.0, yy, ON_DARK, 1.4)
    xx = 8.52+i*.49
    line(s, xx, 1.08, xx, 1.68, ON_DARK, 1.4)
    line(s, xx, 5.03, xx, 5.63, ON_DARK, 1.4)
txt(s, '10 个模块  /  5 类学习场景', 7.58, 6.06, 4.6, .40, 20, ON_DARK, align=PP_ALIGN.CENTER)
g2 = block(s, a, '模块化芯片')
notes(s, '开场先给出项目定位：这是把多学科工具、学习管理和AI辅助放在同一桌面窗口的学习工作台。后面沿真实使用路径展开。',
      'modules.json：10个模块、编程/数学/英语/政治/学习管理。学校、作者、指导教师未提供，本版没有虚构。')
motion(s, [g1, g2])

# 02 定位
s = page('一个窗口，连接学习的全过程', '01 / 项目定位',
         '面向自主学习与编程实践，把分散的学习动作组织在同一个桌面空间。', '依据：README.md、modules.json；当前源码工作区 2026-11-19')
a=mark(s)
shot(s, 'artifacts/overview-backgrounds/00-hub.png', 4.70, 2.35, 7.95, 4.02,
     '真实工作台总览 · Silicon Glass 界面', crop=(0, 0, 1, .79))
g1=block(s,a,'工作台总览')
a=mark(s)
metric(s,'10','完整模块入口',.66,2.42,3.5)
txt(s,'编程 / 数学 / 英语\n政治 / 学习管理',.68,4.65,3.75,.85,21,TEXT,True)
txt(s,'保留学习位置、代码与草稿\n数据随本机学习目录保存',.68,5.85,3.70,.78,17,MUTED)
g2=block(s,a,'项目定位数字')
notes(s,'先说明不是十个图标的链接集。各完整应用由独立视图承载，切换时保留页面状态；各模块的数据继续遵循自身存储规则。', 'README.md：功能入口、模块切换、学习数据；modules.json。总览截图为仓库已有验收素材，不代表最新所有文案。')
motion(s,[g1,g2])

# 03 问题
s=page('学习动作之间，常常缺少连接', '01 / 设计问题',
       '从个人学习场景出发，先解决工具切换和复习承接的问题。', '口径：产品设计问题陈述，非用户调研统计或效果实验')
items=[('知识难观察','执行、指针与函数变化\n只看结果，难理解过程'),('内容难积累','词句、代码与知识点\n分散在不同页面'),('复习难承接','记录后缺少下一步行动\n内容与计划相互脱节')]
gs=[]
for i,(h,d) in enumerate(items):
    a=mark(s); x=.66+i*4.18
    txt(s,f'0{i+1}',x,2.56,1.2,.80,48,PRIMARY,True,NUM)
    txt(s,h,x,3.66,3.70,.52,28,TEXT,True)
    txt(s,d,x,4.48,3.63,1.0,22,MUTED)
    if i<2: line(s,x+3.82,2.55,x+3.82,5.78,LINE,.8)
    gs.append(block(s,a,h))
notes(s,'这是设计假设与个人场景，不声称已完成大规模问卷。核心问题不是功能数量，而是观察、积累与行动之间的连接成本。','无外部用户数据。依据项目功能和个人学习流程提炼。')
motion(s,gs)

# 04 回应
s=page('把“入口统一”推进到“学习连续”', '01 / 产品回应',
       '统一桌面宿主，保留各模块的完整能力，再连接笔记、复习与计划。')
a=mark(s)
for i,(h,d) in enumerate([('统一入口','总览搜索、快捷入口、模块切换'),('保留现场','路由、代码、实验和草稿持续保留'),('承接行动','笔记关联内容，复习任务进入计划')]):
    yy=2.54+i*1.20
    txt(s,f'0{i+1}',.67,yy,.85,.50,27,PRIMARY,True,NUM)
    txt(s,h,1.67,yy,2.9,.50,27,TEXT,True)
    txt(s,d,4.72,yy+.04,7.8,.66,23,MUTED)
    if i<2: line(s,1.67,yy+.90,12.45,yy+.90,LINE,.8)
g=block(s,a,'产品三个回应')
notes(s,'对应上一页的三个问题，介绍三个层次：入口、状态、行动。状态保留不能泛化为任何设置都跨重启永久保存，具体范围以模块实现为准。','README.md：总览搜索、模块切换、笔记/计划说明；desktop/main.cjs。')
motion(s,[g])

# 05 闭环
s=page('学、练、记、复习与计划，构成一条路径', '02 / 学习闭环',
       '各模块提供学习能力，随心记与学习计划负责承接下一步行动。')
gs=step_line(s,[('学','课程 / 阅读'),('练','实验 / 判题'),('记','摘录 / 关联'),('复习','到期 / 自测'),('计划','目标 / 行动')],3.05)
a=mark(s)
line(s,11.44,4.64,11.44,5.48,PRIMARY,1.4)
line(s,11.44,5.48,1.76,5.48,PRIMARY,1.4)
line(s,1.76,5.48,1.76,4.64,PRIMARY,1.4,True)
txt(s,'学习的结果，成为下一次学习的起点',3.40,5.73,7.1,.58,26,PRIMARY,True)
gs.append(block(s,a,'循环反馈'))
notes(s,'按一条路径讲，不按功能清单读。说明闭环是产品组织方式：部分行为在模块内完成，跨模块计划创建有确认流程，不是所有模块自动汇总到同一复习算法。','modules.json；README.md；desktop/main.cjs 的笔记和计划桥接。')
motion(s,gs)

# 06 地图
s=page('十个模块，覆盖五类学习场景', '02 / 模块地图',
       '编程是深度实践主线，数学、语言与理论学习向外延展。', '来源：modules.json（10个注册模块）；学习资料库归入编程场景')
gs=[]
for i,(head,detail,count) in enumerate([
        ('编程','算法动画 / C执行可视化 / 编程练习 / C数据结构 / 资料库','5'),
        ('数学','二维函数 / 微积分实验 / 三维空间','1'),
        ('英语','文章阅读 / 词句摘录 / 间隔复习','1'),
        ('政治','来源与版本 / 闭卷回忆 / 专项练习','1'),
        ('学习管理','学习计划 / 随心记','2')]):
    a=mark(s); yy=2.45+i*.80
    txt(s,head,.82,yy,2.0,.43,23,TEXT,True)
    txt(s,detail,3.10,yy+.03,8.22,.43,19,MUTED)
    txt(s,count,11.78,yy-.04,.72,.53,29,PRIMARY,True,NUM,PP_ALIGN.RIGHT)
    if i<4: line(s,.82,yy+.62,12.50,yy+.62,LINE,.6)
    gs.append(block(s,a,head+'场景'))
notes(s,'十模块分成五类，但不声称所有学科都已完整覆盖。政治为两章试点；编程工具和学习管理相对更成熟。','modules.json，当前工作区2026-11-19。')
motion(s,gs)

# 07 编程路径
s=page('编程学习，从看懂过程走向独立实现', '03 / 编程实践',
       '动画理解、执行观察、真实练习和课程实验互相补充。')
gs=step_line(s,[('算法动画','先理解策略'),('C执行可视化','再观察过程'),('编程练习','动手实现与判题'),('C数据结构','课程与实验联动')],2.70)
a=mark(s)
rect(s,.66,4.75,11.98,1.40,SOFT)
txt(s,'C / C++ / Python',.92,5.03,4.1,.50,31,PRIMARY,True,NUM)
txt(s,'本地工具链执行，保留提交、错题与复习记录',5.10,5.13,7.10,.69,22,TEXT)
gs.append(block(s,a,'本地编程能力'))
notes(s,'四模块互相补充，使用者可按自身阶段选择入口。真实编译与判题需要安装对应工具链；C执行可视化用教学解释器，不能等同完整C语言编译器。','README.md 功能入口与运行依赖；modules.json 前四模块。')
motion(s,gs)

# 08 执行观察
s=page('把指针、变量与内存关系，变成可观察过程', '03 / C执行可视化',
       '运行、单步、回退和执行轨迹，让“为什么这样运行”有迹可循。')
a=mark(s)
shot(s,'artifacts/glass-ui/source/02-c-visualizer-dark.png',.67,2.37,7.24,4.24,'真实 C 执行可视化工作区')
g1=block(s,a,'C可视化真实界面')
a=mark(s)
chip(s,'指针关系示意',8.43,2.45,2.12)
txt(s,'int x = 42;\nint *p = &x;',8.48,3.10,3.78,.97,26,TEXT,face=NUM)
rect(s,8.45,4.47,1.35,.82,LIGHT,radius=True)
rect(s,10.95,4.47,1.35,.82,LIGHT,radius=True)
txt(s,'p',8.65,4.62,.92,.45,29,PRIMARY,True,NUM,PP_ALIGN.CENTER)
txt(s,'42',11.13,4.62,.98,.45,29,PRIMARY,True,NUM,PP_ALIGN.CENTER)
line(s,9.81,4.87,10.86,4.87,PRIMARY,2,True)
txt(s,'地址 / 指向',9.61,5.50,2.0,.43,18,MUTED)
g2=block(s,a,'指针示意')
notes(s,'先指向真实界面的代码、变量、内存与调用栈面板，再用右边的教学示意解释指针指向。该示意不是某次运行的截图。','modules.json C执行可视化；README.md 运行依赖说明。右侧为本PPT原生绘制的教学示意。')
motion(s,[g1,g2])

# 09 算法实验
s=page('观察一步变化，再解释背后的规则', '03 / 算法与数据结构',
       '播放控制与预测挑战用于理解；课程、实验与编程任务用于巩固。')
a=mark(s)
shot(s,'artifacts/glass-ui/source/01-algorithms-player.png',.67,2.32,7.48,4.46,'真实算法播放器：数据、伪代码与步骤同步')
g1=block(s,a,'算法播放器')
a=mark(s)
rows(s,[('算法动画','单步回看 / 多算法比较\n预测 / 测验 / 挑战'),('数据结构','14章课程 / 交互实验\n题库 / C编程判题')],8.65,2.65,3.95,1.52)
chip(s,'从观察到解释，再到实现',8.65,6.00,3.78)
g2=block(s,a,'算法与结构能力')
notes(s,'不是把动画当作观看视频：可以调输入、单步回看、预测下一步，再用编程和实验检验理解。数据结构14章是课程目录范围，不表示每种知识均有完整独立动画。','README.md；INTEGRATION_REPORT.md 数据结构14章课程与真实编程判题历史记录。')
motion(s,[g1,g2])

# 10 数学
s=page('拖动参数，让抽象数学有直观反馈', '04 / 数学实验室',
       '从章节引导进入二维实验，也可以在三维空间自由探索。')
a=mark(s)
shot(s,'artifacts/portable-full-update/module-acceptance/math-limit.png',.67,2.38,7.65,4.26,'真实极限实验：参数与函数曲线同步观察',crop=(0,.16,1,.92))
g1=block(s,a,'数学实验截图')
a=mark(s)
rows(s,[('二维','函数 / 参数曲线 / 自由参数'),('微积分','极限 / 导数 / 积分与几何实验'),('三维','曲面 / 空间点 / 向量')],8.79,2.56,3.84,1.12)
g2=block(s,a,'数学实验能力')
notes(s,'演示建议选择一个简单函数，拖动参数并解释图像变化。二维公式和视口有快照恢复，部分课程和三维控制仍按会话内保留，不承诺所有实验都跨重启恢复。','MATH_INTEGRATION_REPORT.md；README.md 数学实验室。')
motion(s,[g1,g2])

# 11 英语
s=page('把一次阅读，延伸成持续的词句复习', '04 / 英语阅读',
       '文章保留上下文，词句摘录保留来源，到期复习提供再次提取机会。')
a=mark(s)
shot(s,'artifacts/english-e2e/reader.png',.67,2.36,7.55,3.92,'真实英语阅读界面 · 本地文章与阅读进度')
g1=block(s,a,'英语阅读截图')
a=mark(s)
for i,(h,d) in enumerate([('读','粘贴 / 导入文章'),('查','词典 / 本句释义'),('记','摘录 / 原文定位'),('复习','到期 / 拼写自测')]):
    yy=2.48+i*.88
    txt(s,h,8.68,yy,.87,.48,25,PRIMARY,True)
    txt(s,d,9.71,yy+.03,2.83,.67,19,TEXT)
txt(s,'模型翻译与智能检查需要已配置连接',8.68,6.29,3.94,.48,15,MUTED)
g2=block(s,a,'英语阅读链路')
notes(s,'强调词句不是脱离文章保存，摘录可以回到原文。离线阅读与本地词典可用；模型补缺、翻译和智能检查依赖配置模型，远程服务需联网。','README.md 英语阅读；desktop/english-store.cjs、english-ai.cjs；artifacts/english-e2e/results.json。')
motion(s,[g1,g2])

# 12 政治
s=page('先闭卷回忆，再对照来源与结构', '04 / 政治理论试点',
       '从“看过”转向主动回忆；来源与版本状态同时可见。', '来源：modules.json；docs/zcode/GLM53_POLITICS_REPORT.md；当前为两章试点')
a=mark(s)
shot(s,'artifacts/politics-e2e/recall.png',.67,2.39,7.55,3.94,'真实闭卷回忆界面 · 先作答，再对照参考')
g1=block(s,a,'政治回忆截图')
a=mark(s)
metric(s,'2','已制作试点章节',8.69,2.44,3.72,detail='毛概：新民主主义革命理论\n习概：中国式现代化')
txt(s,'考点来源 / 客观辨析\n结构重建 / 材料训练',8.73,5.18,3.73,.87,22,TEXT,True)
chip(s,'内容仍需教师审校',8.73,6.27,3.02,accent=True)
g2=block(s,a,'政治试点范围')
notes(s,'明确两章试点。学习流程为先回答，再看参考和来源；不是直接记结论。练习不是当年真题，未取得教师审定，不宣传为权威考试答案或全课程。','modules.json；content/courses.js；GLM53_POLITICS_REPORT.md。')
motion(s,[g1,g2])

# 13 笔记
s=page('让 AI 生成的 Markdown，进入个人知识积累', '05 / 随心记',
       '导入、编辑、双栏预览与单篇导出，保留原始正文和学习关联。', '依据：随心记Markdown集成验收记录，2026-11-19；当前源码能力，未同步旧便携版')
a=mark(s)
shot(s,'artifacts/notes-e2e/markdown-08-split-live-input.png',.66,2.32,8.80,4.38,'真实双栏界面：修改原文，预览同步更新')
g1=block(s,a,'Markdown双栏')
a=mark(s)
rows(s,[('三态视图','编辑 / 双栏 / 预览'),('学习关联','模块 / 路由 / 复习任务'),('本地安全渲染','导入确认 / 自动保存')],9.89,2.56,2.77,1.10)
g2=block(s,a,'笔记核心机制')
notes(s,'AI在现有助手或外部工具生成Markdown，再粘贴或导入，不宣称随心记已有内嵌生成按钮。公式仍为文本块排版，Mermaid作为代码展示；相对/远程图片不自动加载。','docs/report/20261119171943690_随心记Markdown集成验收记录.md；Markdown 21/21桌面E2E，63项相关单元验证。')
motion(s,[g1,g2])

# 14 计划
s=page('把目标拆成今天能完成的一步', '05 / 学习计划',
       '目标、日期、优先级与四象限，帮助学习安排落到具体行动。')
a=mark(s)
shot(s,'artifacts/planner-integration/today.png',.67,2.35,8.16,4.21,'真实学习计划：今日任务与完成状态')
g1=block(s,a,'学习计划截图')
a=mark(s)
rows(s,[('拆目标','目标 / 截止日 / 子任务'),('排今天','今日待办 / 周期事项 / 四象限'),('保进度','图片备注 / 回收站 / 备份')],9.29,2.55,3.37,1.13)
g2=block(s,a,'计划机制')
notes(s,'以一个具体目标拆出今日任务作为演示。跨模块复习任务进入计划前有预览确认。退出时未提交任务或打开编辑面板会提示处理，避免草稿意外丢失。','README.md 学习计划；PLANNER_INTEGRATION_REPORT.md；desktop/planner-task-bridge.cjs。')
motion(s,[g1,g2])

# 15 资料库
s=page('从“找到文件”，走向“定位知识点”', '05 / 学习资料库',
       'C 语言与数据结构合并检索，专题条目可跳回资料原页。', '来源：PROGRAMMING_LIBRARY_REPORT.md，2026-11-16；资料为本地学习内容，不代表自有版权')
a=mark(s)
shot(s,'artifacts/c-library-data-regression/2026-11-16T13-57-02-957Z/recovered.png',.67,2.35,7.80,4.15,'真实资料阅读器：学科、目录、专题与原页')
g1=block(s,a,'资料库截图')
a=mark(s)
metric(s,'510','本地资料页',8.94,2.40,3.5)
txt(s,'57 份文档\n180 个专题\n492 条索引',8.98,4.45,3.4,1.33,24,TEXT,True)
txt(s,'7页仍需人工查看与复核',8.98,6.23,3.5,.40,15,MUTED)
g2=block(s,a,'资料规模')
notes(s,'数字是本地已安装资料的盘点结果，不是用户量。检索使用PDF文字层；图像资料仍可读，但搜索边界不同。专题指纹与摘录校验帮助识别资料变化，结构校验不能代替语义审校。','docs/zcode/PROGRAMMING_LIBRARY_REPORT.md：57份、510页、180专题、492索引。445页已编目、58页无实质正文、7页需人工查看。资料对外分发前须核验授权。')
motion(s,[g1,g2])

# 16 AI
s=page('AI 辅助围绕学习现场展开', '06 / cuin 学习助手',
       '携带当前学习上下文，多会话持续交流，模型连接由使用者选择。')
a=mark(s)
shot(s,'artifacts/assistant-providers/composer-picker.png',9.20,2.28,3.36,4.39,'真实模型选择器',crop=(0,.19,1,1))
g1=block(s,a,'助手模型选择器')
a=mark(s)
rows(s,[('看当前工作台','模块、页面文字、选中内容与代码可作上下文'),('持续学习对话','流式问答 / 多会话 / 性格与长期记忆'),('模型可配置','多供应商与独立模型参数，按能力使用图片')],.70,2.55,7.90,1.15)
txt(s,'截图先预览，点击发送后才上传；远程模型需要联网。',.71,6.33,8.00,.42,17,PRIMARY,True)
g2=block(s,a,'AI辅助边界')
notes(s,'AI是可选辅助，不是替代验证的答案源。看工作台会先预览，发送时上传；长期记忆启用后会随请求提供给模型。真实费用、能力和服务可用性取决于所选服务商。','README.md cuin助手；ASSISTANT_PROVIDERS_REPORT.md。截图可能包含测试模型列表，仅说明可配置能力，不代表合作或背书。')
motion(s,[g1,g2])

# 17 桌面体验
s=page('切换工具，保留学习现场', '06 / 桌面交互',
       '把导航、外观和保存行为放到统一宿主，减少学习过程中的重复操作。')
a=mark(s)
rect(s,.70,2.52,11.90,1.04,DARK,radius=True)
for i,label in enumerate(['总览','算法动画','C执行可视化','数学实验室','学习计划','随心记']):
    x=.97+i*1.92
    if i==3: rect(s,x-.08,2.74,1.76,.52,PRIMARY,radius=True)
    txt(s,label,x,2.85,1.63,.31,16,WHITE,i==3)
txt(s,'模块切换示意',10.77,3.79,1.84,.30,13,MUTED)
g1=block(s,a,'统一导航示意')
a=mark(s)
for i,(head,detail) in enumerate([('状态连续','页面与代码\n切换后继续'),('舒适可控','主题与文字尺寸\n减少动态效果'),('快捷可达','Alt+数字切模块\n统一前进与后退')]):
    xx=.82+i*4.20
    txt(s,head,xx,4.29,3.72,.49,28,TEXT,True)
    txt(s,detail,xx,5.12,3.72,1.02,22,MUTED)
g2=block(s,a,'桌面体验机制')
notes(s,'桌面体验的重点是任务连续。桌宠、开屏是可关闭的陪伴与视觉增强，不能掩盖学习主流程；系统减少动态效果时停用装饰动效。本页导航为原生示意，不是截图。','README.md 工作台设置、快捷键、状态保留；UI_REFRESH_REPORT.md。')
motion(s,[g1,g2])

# 18 联动
s=page('从一个摘录，延伸到下一次复习', '06 / 跨模块联动',
       '以英语词句或政治考点为例，把学习内容保留下来，再安排重访。')
gs=step_line(s,[('学习内容','词句 / 考点 / 位置'),('保存到笔记','保留原文与来源关联'),('创建复习任务','预览并确认任务'),('进入学习计划','按日期回到学习内容')],3.02)
a=mark(s)
txt(s,'内容、出处与行动，一起保留下来',1.11,5.41,11.20,.63,30,PRIMARY,True,align=PP_ALIGN.CENTER)
gs.append(block(s,a,'联动结论'))
notes(s,'这一页建议现场演示完整一条链：选中英语词句→保存随心记→创建复习任务→在计划中确认。讲清楚用户确认边界，不称所有模块自动同步。','desktop/main.cjs 笔记、英语、政治与planner桥；notes/english/politics各专项E2E。')
motion(s,gs)

# 19 架构
s=page('统一桌面宿主，模块保持独立', '07 / 技术架构',
       '用 WebContentsView 承载完整应用，减少框架、样式与路由互相干扰。',
       '依据：desktop/main.cjs、modules.json、README.md；架构示意',dark=True)
a=mark(s)
rect(s,.76,2.45,11.80,.82,PRIMARY,radius=True)
txt(s,'Electron 宿主：窗口 / 导航 / 设置 / 生命周期',1.06,2.65,11.20,.44,25,WHITE,True)
g1=block(s,a,'宿主层')
a=mark(s)
for i,(h,d) in enumerate([('编程工具','React / TypeScript'),('数学实验','Next.js 静态导出'),('学习管理与阅读','本地 HTML / JavaScript')]):
    x=.76+i*4.03
    rect(s,x,3.80,3.73,1.20,'1C363C',radius=True)
    txt(s,h,x+.22,4.00,3.28,.39,24,WHITE,True)
    txt(s,d,x+.22,4.55,3.28,.30,16,ON_DARK,face=FONT)
    line(s,x+1.86,3.28,x+1.86,3.72,ON_DARK,1.2,True)
g2=block(s,a,'独立模块视图')
a=mark(s)
rect(s,.76,5.58,11.80,.86,'1C363C',radius=True)
txt(s,'受限 preload / IPC',1.02,5.82,4.0,.40,23,WHITE,True)
txt(s,'本地数据 · SQLite / JSON / IndexedDB',5.10,5.85,7.0,.38,22,ON_DARK)
for x in [2.62,6.65,10.68]: line(s,x,5.01,x,5.51,ON_DARK,1.2,True)
g3=block(s,a,'桌面桥与数据层')
notes(s,'强调集成架构：各模块原实现完整保留，采用独立视图和study协议，不是在同一DOM里拼接所有框架。主进程做来源校验与文件访问，preload只暴露受限API。存储仍按模块设计，不宣称统一数据库。','desktop/main.cjs；modules.json；README.md 维护结构。模块框架为概括，具体编程模块构建栈以各package.json为准。')
motion(s,[g1,g2,g3])

# 20 数据
s=page('数据留在本机，恢复有明确路径', '07 / 数据与恢复',
       '分模块存储、导入预览确认、退出前排空写入，让“保存”可追踪。')
a=mark(s)
rect(s,.76,2.50,3.30,3.48,LIGHT,radius=True)
txt(s,'本机学习目录',1.02,2.89,2.83,.48,23,PRIMARY,True)
txt(s,'.study-tools-data/',1.02,3.54,2.83,.38,15,PRIMARY,True,NUM)
txt(s,'浏览器状态\nJSON / SQLite\n附件、导出与备份',1.02,4.20,2.78,1.45,19,TEXT)
g1=block(s,a,'本机数据目录')
a=mark(s)
for i,(h,d) in enumerate([('自动保存','模块写入按自身规则管理'),('导入确认','先预览，再决定新增或替换'),('关闭恢复','等待待保存操作，重启恢复已保存数据')]):
    yy=2.61+i*1.15
    dot(s,4.79,yy+.15,.14)
    txt(s,h,5.25,yy,2.05,.45,24,TEXT,True)
    txt(s,d,7.65,yy+.03,4.91,.69,20,MUTED)
g2=block(s,a,'保存恢复机制')
notes(s,'不要说绝不丢失。已有自动保存、串行写入、导入确认、故障恢复测试与备份路径，但使用者仍应定期备份。不同模块的备份语义不同，不能认为一个JSON覆盖整个项目。','README.md 学习数据；desktop/notes-store.cjs、english-store.cjs、politics-store.cjs；main.cjs关闭前写入收尾。')
motion(s,[g1,g2])

# 21 安全
s=page('把模型、内容与执行的边界说清楚', '07 / 可靠性边界',
       '可解释、可确认、可追溯，比没有边界的“全自动”更适合学习。')
a=mark(s)
rows(s,[('Markdown 渲染','本地解析与清洗，远程图片不自动加载'),
        ('模型调用','截图先预览，点击发送后才上传'),
        ('内容来源','来源与版本可回溯，试点内容待教师审校'),
        ('代码执行','依赖本机工具链，资源限制具有明确边界')],.85,2.48,7.50,1.02)
g1=block(s,a,'可靠性四个边界')
a=mark(s)
for i,(h,d) in enumerate([('外部内容','资料 / Markdown / 模型'),('受限入口','解析清洗 / 预览确认'),('学习工作区','本地保存 / 来源回溯')]):
    yy=2.55+i*1.16
    rect(s,9.10,yy,3.30,.88,LIGHT,radius=True)
    txt(s,h,9.30,yy+.10,2.90,.36,22,PRIMARY,True)
    txt(s,d,9.30,yy+.53,2.90,.29,14,MUTED)
    if i<2: line(s,10.75,yy+.89,10.75,yy+1.10,PRIMARY,1.4,True)
txt(s,'内容进入路径（示意）',9.10,6.30,3.30,.32,14,MUTED,align=PP_ALIGN.CENTER)
g2=block(s,a,'内容边界示意')
notes(s,'本页体现工程判断：安全不是一句话保证。原生执行器限制时间、资源等，但不是可执行任意恶意代码的安全沙箱。教材、人物与依赖授权应在公开参赛分发前再次核验。','README.md；THIRD_PARTY_NOTICES.md；随心记Markdown验收记录；20261119101144681_Study_Tools后续优化验收报告.md。')
motion(s,[g1,g2])

# 22 环境使用
s=page('本地启动，按模块开始学习', '08 / 运行环境与使用说明',
       '当前交付形态为 Windows 桌面应用；源码演示与便携包需区分版本。')
a=mark(s)
rect(s,.72,2.45,4.10,3.93,SOFT,radius=True)
txt(s,'运行环境',1.00,2.80,3.48,.51,28,PRIMARY,True)
rows(s,[('Windows x64','源码 / 便携目录两种入口'),('源码环境','Node.js、各模块锁定依赖'),('可选能力','编译器 / 解释器；已配置模型')],1.00,3.61,3.52,.75)
g1=block(s,a,'运行环境')
a=mark(s)
for i,(h,d) in enumerate([('启动','npm start / 经核验的便携包'),('选择','从总览搜索进入学习模块'),('学习','阅读、实验、练习与复习')]):
    yy=2.60+i*1.25
    txt(s,f'0{i+1}',5.43,yy,.70,.51,28,PRIMARY,True,NUM)
    txt(s,h,6.32,yy,1.1,.45,26,TEXT,True)
    txt(s,d,7.67,yy+.03,4.80,.80,20,MUTED)
txt(s,'换机演示应携带资料与数据目录，并提前检查工具链和模型。',5.43,6.28,7.06,.42,16,PRIMARY,True)
g2=block(s,a,'使用三步骤')
notes(s,'演示优先使用当前源码，当前新增Markdown未同步到旧release。编译练习要有对应编译器；离线文章和资料可本地阅读；AI远程服务需要联网。软件未实测最低硬件配置，不给出虚构的最低内存或CPU。','README.md 直接使用、源码环境、运行依赖与学习资料；package.json。')
motion(s,[g1,g2])

# 23 研发
s=page('2026 年持续迭代，形成可运行的桌面版本', '08 / 研发与版本历程',
       '用仓库验收记录标注关键阶段；本地运行与公开上线分开说明。',
       '日期来源：INTEGRATION_REPORT、PORTABLE_FULL_UPDATE_REPORT、PROGRAMMING_LIBRARY_REPORT、Markdown验收记录')
a=mark(s)
line(s,1.02,3.45,12.17,3.45,PRIMARY,1.7)
ms=[('10.22','桌面整合','四模块集成\n源码与EXE验收'),('10.28','便携更新','九模块运行资源\n整合打包记录'),('11.16','资料库合并','C语言 + 数据结构\n专题与检索联动'),('11.19','持续完善','保存 / 运行收尾\nMarkdown闭环')]
for i,(date,h,d) in enumerate(ms):
    x=.86+i*3.12
    dot(s,x+.07,3.36,.18,PRIMARY)
    txt(s,date,x,2.52,2.54,.65,39,PRIMARY,True,NUM)
    txt(s,h,x,3.94,2.77,.52,25,TEXT,True)
    txt(s,d,x,4.78,2.77,1.0,21,MUTED)
g=block(s,a,'研发里程碑')
notes(s,'日期均为仓库阶段验收/更新记录，不把目录日期当作公开发布日期。首次研发日期、首次公开上线日期未获团队确认；目前演示的是本地可运行桌面版本。正式表格填写时需由团队核实首发/重大更新日期及证明材料。','2026-10-22 INTEGRATION_REPORT.md；2026-10-28 PORTABLE_FULL_UPDATE_REPORT.md；2026-11-16 PROGRAMMING_LIBRARY_REPORT.md；2026-11-19 Markdown验收记录。','【提交提醒】通知要求2025—2026年发布或重大版本更新；现有记录可支撑2026年重大迭代，但正式申报应由团队确认研发/发布信息。')
motion(s,[g])

# 24 运营
s=page('先服务真实学习，再验证校内共创', '08 / 运营模式与推广',
       '当前是本地学习工具；校内试用、课程共创与持续维护为建议路径。')
a=mark(s)
chip(s,'当前形态',.80,2.44,1.52,dark=True)
txt(s,'本地使用与持续迭代',.81,3.10,5.3,.56,30,TEXT,True)
txt(s,'学习数据由使用者掌握\n模型与工具链按实际需要配置',.83,3.97,5.27,1.10,23,MUTED)
chip(s,'尚未提供商业化或用户规模数据',.83,5.72,5.25)
g1=block(s,a,'当前运营形态')
a=mark(s)
chip(s,'建议路径',7.00,2.44,1.52,accent=True)
rows(s,[('小范围试用','收集任务完成、导入和恢复问题'),('课程内容共创','邀请教师审校、完善来源与章节'),('持续版本维护','发布说明、数据迁移与回归验证')],7.00,3.14,5.46,.96)
g2=block(s,a,'建议运营路径')
notes(s,'这页直接回答通知的运营模式要求。只陈述当前本地使用形态；免费、收费、开源策略和校级部署均未获团队确认，因此不擅自作商业承诺。右边是未来建议，不是已有校内合作或运营成果。','README.md 本地运行与数据目录；推广路径为制作建议，无用户增长、营收或教育成效实测。')
motion(s,[g1,g2])

# 25 历史质量
s=page('工程成效，有可复现的验收记录', '09 / 历史工程验收',
       '覆盖原模块、整合层与真实桌面工作流；通过与跳过分别统计。',
       '来源：INTEGRATION_REPORT.md，2026-10-22历史版本；不代表当前工作区重新全量验收')
a=mark(s)
metric(s,'2,551','当时测试通过',.72,2.40,4.0,detail='另有56项按环境条件跳过\n不计入通过数')
txt(s,'22 / 22',.72,4.73,4.24,.78,50,PRIMARY,True,NUM)
txt(s,'源码 / 便携版各自工作流',.72,5.64,4.24,.50,22,TEXT,True)
txt(s,'真实桌面运行、判题、保存与恢复',.72,6.29,4.24,.49,16,MUTED)
g1=block(s,a,'历史验收数字')
a=mark(s)
cd=CategoryChartData()
cd.categories=['算法动画','C执行可视化','编程练习','C数据结构']
cd.add_series('通过用例',[982,547,556,462])
chart=s.shapes.add_chart(XL_CHART_TYPE.BAR_CLUSTERED,Inches(5.08),Inches(2.65),Inches(7.34),Inches(3.70),cd).chart
chart.has_legend=False
chart.chart_style=10
plot=chart.plots[0]
plot.gap_width=75
plot.has_data_labels=True
plot.data_labels.position=XL_DATA_LABEL_POSITION.OUTSIDE_END
plot.data_labels.font.name=NUM
plot.data_labels.font.size=Pt(16)
plot.data_labels.font.color.rgb=rgb(TEXT)
ser=chart.series[0]
ser.format.fill.solid();ser.format.fill.fore_color.rgb=rgb(PRIMARY)
ser.format.line.fill.background()
ca=chart.category_axis
ca.tick_labels.font.name=FONT; ca.tick_labels.font.size=Pt(17)
ca.tick_labels.font.color.rgb=rgb(TEXT)
ca.format.line.fill.background()
va=chart.value_axis
va.minimum_scale=0; va.maximum_scale=1100
va.tick_labels.font.name=NUM;va.tick_labels.font.size=Pt(12)
va.tick_labels.font.color.rgb=rgb(MUTED)
va.has_major_gridlines=True
va.major_gridlines.format.line.color.rgb=rgb(LINE)
va.major_gridlines.format.line.width=Pt(.5)
va.format.line.fill.background()
txt(s,'原四模块 2,547 项 + 整合层 4 项',5.25,6.48,7.10,.35,15,MUTED)
g2=block(s,a,'可编辑测试统计图')
notes(s,'数据是2026年10月22日历史验收，不等同当前版本全量测试。各模块982、547、556、462之和为2547，加整合层4为2551。环境跳过56单独列出。源码和便携版各22组真实桌面工作流，不能与单元用例相加。','INTEGRATION_REPORT.md 自动化验证。以上是工程质量证据，不是学习成效实验或用户规模数据。')
motion(s,[g1,g2])

# 26 增量
s=page('新增 Markdown，也完成了真实闭环验证', '09 / 当前增量验收',
       '导入确认、实时预览、保存重开、原文导出与重启恢复，都进入测试路径。',
       '来源：随心记Markdown集成验收记录，2026-11-19；本页引用已有结果，本次未重跑项目测试')
a=mark(s)
metric(s,'63','相关单元验证通过',.80,2.57,3.64,detail='0失败；多套件累计\n未重复计算Agent重跑')
metric(s,'21 / 21','真实桌面 E2E 通过',5.03,2.57,3.87,detail='导入 / 双栏 / 保存\n导出 / 重启 / 安全')
metric(s,'0','安全样本远程请求',9.20,2.57,3.30,detail='针对预览安全样本\n不代表所有联网功能')
g1=block(s,a,'增量验收指标')
a=mark(s)
rect(s,.80,5.72,11.76,.72,LIGHT,radius=True)
txt(s,'实际效果：可运行、可操作、可保存恢复；教育效果仍需真实试用验证。',1.03,5.91,11.31,.42,22,PRIMARY,True)
g2=block(s,a,'实际效果口径')
notes(s,'63是相关单元验证，21是E2E流程，不能相加说成与历史统计同一套指标。0请求是Markdown安全测试对远程资源的观察，不是整个应用永远不联网。当前功能未同步旧release。','docs/report/20261119171943690_随心记Markdown集成验收记录.md 第4节；artifacts/notes-e2e/results.json。')
motion(s,[g1,g2])

# 27 通知对照
s=page('按通知必含项组织证据，按真实边界继续迭代', '10 / 参赛对照与方向',
       '自主研发应用类：功能、技术、环境、时间、使用、运营与效果均有对应说明。',
       '来源：用户提供的校内选拔赛通知三（一）、五（三）；通知未给出评分权重')
a=mark(s)
rows(s,[('项目与技术','定位 / 功能演示 / 架构 / 编程语言与运行环境'),
        ('过程与效果','2026迭代记录 / 使用流程 / 工程验收证据'),
        ('运营与方向','本地使用形态 / 建议校内试用 / 内容共创与持续维护')],.79,2.50,11.73,1.01)
g1=block(s,a,'通知必含项映射')
a=mark(s)
rect(s,.80,5.87,11.76,.70,SOFT,radius=True)
txt(s,'下一阶段：教师审校内容 → 校内试用采集反馈 → 验证学习价值',1.04,6.05,11.28,.43,22,PRIMARY,True)
g2=block(s,a,'后续方向')
notes(s,'这是材料对照，不是官方评分表。未来方向为计划，不是已完成合作。提交前需要核实原创性、依赖许可、资料/人物素材授权、学校和团队身份，以及首次发布/重大更新时间。','通知三（一）自主研发应用的PPT必含项，五（三）材料命名与信息一致性。','【提交提醒】作者最多4人、教师最多2人；正式文件名为学校名称+作品名称。学院报送截止2026-11-24 17:00，学生向学院提交的更早时间未在通知中明确。两张推荐/汇总表需另行填写，本任务未代填。')
motion(s,[g1,g2])

# 28 收尾
s=page('让学习持续发生', 'Study Tools / 学习工作台',dark=True)
s.shapes[1].text_frame.clear()
a=mark(s)
txt(s,'让学习\n持续发生',.78,1.72,7.68,2.14,64,WHITE,True)
txt(s,'从看懂一个变化，到完成一次实践，\n再回到下一次有准备的学习。',.83,4.44,8.07,1.17,28,ON_DARK)
chip(s,'现场演示 / 交流提问',.83,6.05,3.36,dark=True)
g1=block(s,a,'收尾主张')
a=mark(s)
for i,(h,d) in enumerate([('学','理解'),('练','实践'),('记','积累'),('复','重访')]):
    xx=9.56+(i%2)*1.40; yy=2.25+(i//2)*1.58
    rect(s,xx,yy,1.10,1.10,PRIMARY,radius=True)
    txt(s,h,xx+.17,yy+.17,.76,.65,39,WHITE,True,align=PP_ALIGN.CENTER)
    txt(s,d,xx,yy+1.20,1.10,.33,17,ON_DARK,align=PP_ALIGN.CENTER)
g2=block(s,a,'学练记复')
notes(s,'结束时回到最初主张：学习工作台把理解、实践、积累和复习组织在一个桌面空间。若现场演示，优先选择算法单步或词句→笔记→计划的完整路径。','所有能力依据前述模块代码、README和验收记录；不声称已证明分数提升或广泛推广。')
motion(s,[g1,g2])

# 显式主题字体，避免中文在目标机依赖默认主题。
for part in prs.part.package.iter_parts():
    if str(part.partname).startswith('/ppt/theme/'):
        tree = etree.fromstring(part.blob)
        for tag in tree.findall('.//{%s}fontScheme' % ANS):
            for name in ['majorFont','minorFont']:
                node=tag.find('{%s}%s' % (ANS,name))
                for slot in ['latin','ea','cs']:
                    f=node.find('{%s}%s' % (ANS,slot))
                    if f is not None: f.set('typeface',FONT)
        part._blob=etree.tostring(tree,encoding='UTF-8',xml_declaration=True,standalone=True)

OUT.parent.mkdir(parents=True,exist_ok=True)
CACHE.mkdir(parents=True,exist_ok=True)
prs.save(OUT)
validate_pptx_animation_package(OUT,require_supported_effects=True)
manifest={'file':str(OUT),'slides':slides_meta,'animations':all_motion,
          'canvas_inches':[W,H],'fonts':[FONT,NUM],
          'palette':{'background':BG,'primary':PRIMARY,'accent':ACCENT,'text':TEXT,'dark':DARK}}
(CACHE/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'output':str(OUT),'slides':len(prs.slides),'size_bytes':OUT.stat().st_size,
                  'animation_groups':sum(map(len,all_motion))},ensure_ascii=False))
