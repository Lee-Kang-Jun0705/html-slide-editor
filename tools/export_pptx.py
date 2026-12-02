#!/usr/bin/env python3
"""편집기 문서(JSON) → PowerPoint(.pptx). 장 1280×720px = 13.333×7.5인치(16:9).

stdin 으로 {doc, shots?, opts?} JSON 을 받아 --out 경로에 쓰고, stdout 에 {"warnings":[...]} 를 낸다.
글상자·도형·그림·표(병합)·묶음·메모는 PowerPoint 객체로, html 객체는 그림(shots)이나 글로 낸다.
"""
from __future__ import annotations

import argparse
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_common import (Req, base_style, cell_style, finish, html_text, image_plan, load_image, luminance,  # noqa: E402
                           need_msg, parse_text, px_pt, read_request, shot_bytes, table_cells)

try:
    from lxml import etree
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.dml import MSO_LINE
    from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
    from pptx.oxml.ns import qn
    from pptx.util import Emu, Pt
except ImportError as e:  # 윈도우 등에서 꾸러미가 없을 때 안내
    sys.stderr.write(need_msg('python-pptx') + f' ({e})\n')
    sys.exit(3)

EMU = 9525  # 1px
ALIGN = {'left': PP_ALIGN.LEFT, 'center': PP_ALIGN.CENTER, 'right': PP_ALIGN.RIGHT, 'justify': PP_ALIGN.JUSTIFY}
VALIGN = {'top': MSO_ANCHOR.TOP, 'middle': MSO_ANCHOR.MIDDLE, 'bottom': MSO_ANCHOR.BOTTOM}


def E(px: float) -> int:
    return int(round(px * EMU))


def sub(parent, tag: str, **attrs):
    el = etree.SubElement(parent, qn(tag))
    for k, v in attrs.items():
        el.set(k, str(v))
    return el


def add_alpha(color_el, alpha: float) -> None:
    if color_el is not None and alpha < 0.999:
        sub(color_el, 'a:alpha', val=int(round(max(0.0, alpha) * 100000)))


def solid(fill, hexcol: str, alpha: float = 1.0) -> None:
    fill.solid()
    fill.fore_color.rgb = RGBColor.from_string(hexcol)
    if alpha < 0.999:
        add_alpha(fill._xPr.find(qn('a:solidFill')).find(qn('a:srgbClr')), alpha)


def style_line(line, hexcol, alpha, width_px, dash=False) -> None:
    if not hexcol or not width_px:
        line.fill.background()
        return
    line.color.rgb = RGBColor.from_string(hexcol)
    line.width = Emu(E(width_px))
    if alpha < 0.999:
        add_alpha(line._ln.find(qn('a:solidFill')).find(qn('a:srgbClr')), alpha)
    if dash:
        line.dash_style = MSO_LINE.DASH


def add_shadow(shape, blur_px: float, mult: float = 1.0) -> None:
    """편집기 그림자 `0 s/2 px s px rgba(0,0,0,.28)` 에 맞춘 바깥 그림자."""
    sp = shape._element.spPr
    eff = etree.SubElement(sp, qn('a:effectLst'))
    sh = sub(eff, 'a:outerShdw', blurRad=E(blur_px), dist=E(blur_px / 2), dir=5400000, algn='t', rotWithShape=0)
    add_alpha(sub(sh, 'a:srgbClr', val='000000'), 0.28 * mult)


def drop_style(shape) -> None:
    """도형에 붙는 기본 테마 꾸밈(그림자·테두리 참조)을 걷어 문서 값만 보이게 한다."""
    st = shape._element.find(qn('p:style'))
    if st is not None:
        shape._element.remove(st)


# ---- 글 ----
def set_run(run, r: dict, mult: float) -> None:
    f = run.font
    f.size = Pt(round(px_pt(r['size']) * 100) / 100)
    f.bold = bool(r.get('bold'))
    f.italic = bool(r.get('italic'))
    f.underline = bool(r.get('underline'))
    if r.get('color'):
        f.color.rgb = RGBColor.from_string(r['color'])
        add_alpha(run._r.rPr.find(qn('a:solidFill')).find(qn('a:srgbClr')), r.get('alpha', 1.0) * mult)
    f.name = r['font']
    rpr = run._r.get_or_add_rPr()
    prev = rpr.find(qn('a:latin'))
    for tag in ('a:ea', 'a:cs'):  # 한글 글자에도 같은 글꼴
        el = etree.Element(qn(tag))
        el.set('typeface', r['font'])
        prev.addnext(el)
        prev = el
    if r.get('strike'):
        rpr.set('strike', 'sngStrike')
    if r.get('sup'):
        rpr.set('baseline', '30000')
    elif r.get('sub'):
        rpr.set('baseline', '-25000')
    if r.get('spacing'):
        rpr.set('spc', str(int(round(r['spacing'] * px_pt(r['size']) * 100))))


def fill_paragraph(p, para: dict, base: dict, align: str, lh: float, mult: float) -> None:
    runs = [r for r in para['runs'] if not r.get('br')]
    size = max([r['size'] for r in runs] or [base['size']])
    p.alignment = ALIGN.get(para.get('align') or align, PP_ALIGN.LEFT)
    p.line_spacing = Pt(round(px_pt(size * (para.get('lh') or lh)) * 100) / 100)  # 줄 높이를 pt 로 고정해 브라우저와 맞춘다
    p.space_before = Pt(0)
    p.space_after = Pt(0)
    li = para.get('list')
    if li:
        ppr = p._p.get_or_add_pPr()
        ppr.set('marL', str(E(30 * (li['level'] + 1))))
        ppr.set('indent', str(-E(26)))
        if li['kind'] == 'ol':
            sub(ppr, 'a:buFont', typeface='+mj-lt')
            sub(ppr, 'a:buAutoNum', type='arabicPeriod', startAt=li['n'])
        else:
            sub(ppr, 'a:buFont', typeface='Arial')
            sub(ppr, 'a:buChar', char='•')
    for r in para['runs']:
        if r.get('br'):
            p.add_line_break()
        else:
            run = p.add_run()
            run.text = r['text']
            set_run(run, r, mult)


def fill_text(tf, html: str, req: Req, base: dict, o: dict, *, pre=True, mult=1.0, align='left') -> None:
    """글 상자 채우기: 문단·줄바꿈·글자 서식(굵게·색 구간)을 run 단위로."""
    s = o.get('style') or {}
    lh = float(s.get('lineHeight') or 1.4)
    paras = parse_text(req, html, base, pre) or [{'runs': [], 'align': None, 'lh': None, 'list': None}]
    for i, para in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        fill_paragraph(p, para, base, align, lh, mult)
        if not para['runs']:  # 빈 문단도 높이를 갖게
            p._p.get_or_add_endParaRPr().set('sz', str(int(px_pt(base['size']) * 100)))


def frame_setup(tf, o: dict, default_pad: int) -> None:
    s = o.get('style') or {}
    pad = E(s.get('padding') if s.get('padding') is not None else default_pad)
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = Emu(pad)
    tf.vertical_anchor = VALIGN[s.get('valign') or ('middle' if o['type'] == 'shape' else 'top')]


# ---- 객체 ----
def box_of(o: dict, ox: float, oy: float, inset: float = 0) -> tuple[int, int, int, int]:
    return E(ox + o['x'] + inset), E(oy + o['y'] + inset), max(1, E(o['w'] - 2 * inset)), max(1, E(o['h'] - 2 * inset))


def add_box(shapes, o: dict, req: Req, ox: float, oy: float, mult: float):
    """text·shape(rect/ellipse): 채우기·테두리·모서리·그림자가 있으면 도형, 없으면 글상자."""
    s = o.get('style') or {}
    fill, falpha = req.color(s.get('fill'))
    line, lalpha = req.color(s.get('stroke'))
    sw = float(s.get('strokeWidth') or 0) if line else 0
    ellipse = o.get('shape') == 'ellipse'
    radius = float(s.get('radius') or 0)
    visual = bool(fill or sw or radius or s.get('shadow') or ellipse)
    x, y, w, h = box_of(o, ox, oy, sw / 2)
    if not visual and o['type'] == 'text':
        return shapes.add_textbox(x, y, w, h)
    kind = MSO_SHAPE.OVAL if ellipse else MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE
    sh = shapes.add_shape(kind, x, y, w, h)
    drop_style(sh)
    if radius and not ellipse:
        sh.adjustments[0] = min(0.5, radius / max(1.0, min(o['w'], o['h'])))
    if fill:
        solid(sh.fill, fill, falpha * mult)
    else:
        sh.fill.background()
    style_line(sh.line, line, lalpha * mult, sw, bool(s.get('dash')))
    if s.get('shadow'):
        add_shadow(sh, float(s['shadow']), mult)
    return sh


def add_text_obj(shapes, o, req, ox, oy, mult):
    sh = add_box(shapes, o, req, ox, oy, mult)
    s = o.get('style') or {}
    frame_setup(sh.text_frame, o, 12 if o['type'] == 'shape' else 4)
    fill_text(sh.text_frame, o.get('text') or '', req, base_style(req, o), o, mult=mult,
              align=s.get('align') or ('center' if o['type'] == 'shape' else 'left'))
    return sh


def add_line(shapes, o, req, ox, oy, mult):
    s = o.get('style') or {}
    col, al = req.color(s.get('stroke') or 'var:text')
    x, y, w, h = ox + o['x'], oy + o['y'], o['w'], o['h']
    c = shapes.add_connector(MSO_CONNECTOR.STRAIGHT, E(x), E(y), E(x + w), E(y + h))
    drop_style(c)
    style_line(c.line, col or '000000', al * mult, float(s.get('strokeWidth') or 3), bool(s.get('dash')))
    return c


def round_picture(pic, radius: float, w: float, h: float) -> None:
    pic.auto_shape_type = MSO_SHAPE.ROUNDED_RECTANGLE
    geom = pic._element.spPr.find(qn('a:prstGeom'))
    av = geom.find(qn('a:avLst'))
    if av is None:
        av = sub(geom, 'a:avLst')
    val = int(min(0.5, radius / max(1.0, min(w, h))) * 100000)
    sub(av, 'a:gd', name='adj', fmla=f'val {val}')


def add_image(shapes, o, req, ox, oy, mult, info=None):
    info = info or load_image(req, o.get('src') or '')
    if not info:
        return None
    plan = image_plan(o, info)
    s = o.get('style') or {}
    x, y = ox + o['x'] + plan['dx'], oy + o['y'] + plan['dy']
    pic = shapes.add_picture(io.BytesIO(info['bytes']), E(x), E(y), E(plan['dw']), E(plan['dh']))
    pic.crop_left, pic.crop_top, pic.crop_right, pic.crop_bottom = plan['crop']
    if s.get('radius'):
        round_picture(pic, float(s['radius']), plan['dw'], plan['dh'])
    line, lalpha = req.color(s.get('stroke'))
    if line and s.get('strokeWidth'):
        style_line(pic.line, line, lalpha * mult, float(s['strokeWidth']))
    if s.get('shadow'):
        add_shadow(pic, float(s['shadow']), mult)
    if mult < 0.999:
        sub(pic._element.find('.//' + qn('a:blip')), 'a:alphaModFix', amt=int(mult * 100000))
    return pic


def set_borders(tc, req: Req, o: dict) -> None:
    s = o.get('style') or {}
    col, al = req.color(s.get('stroke') or 'var:line')
    w = s.get('strokeWidth') if s.get('strokeWidth') is not None else 1
    tcpr = tc.get_or_add_tcPr()
    rows_only = s.get('border') == 'rows'  # 가로줄만: 칸 좌우 선은 긋지 않는다(편집기 render.js 와 같은 규칙)
    for i, tag in enumerate(('a:lnL', 'a:lnR', 'a:lnT', 'a:lnB')):
        ln = etree.Element(qn(tag))
        if col and w and not (rows_only and tag in ('a:lnL', 'a:lnR')):
            for k, v in (('w', E(float(w))), ('cap', 'flat'), ('cmpd', 'sng'), ('algn', 'ctr')):
                ln.set(k, str(v))
            add_alpha(sub(sub(ln, 'a:solidFill'), 'a:srgbClr', val=col), al)
            sub(ln, 'a:prstDash', val='solid')
        else:
            ln.set('w', '0')
            sub(ln, 'a:noFill')
        tcpr.insert(i, ln)


def fill_cell(pc, req, o, r, cell, mult) -> None:
    st = cell_style(o, r, cell)
    s = o.get('style') or {}
    col, al = req.color(st['fill'])
    if col:
        solid(pc.fill, col, al * mult)
    else:
        pc.fill.background()
    pad = E(s.get('padding') if s.get('padding') is not None else 8)
    pc.margin_left = pc.margin_right = pc.margin_top = pc.margin_bottom = Emu(pad)
    pc.vertical_anchor = VALIGN.get(st['valign'], MSO_ANCHOR.MIDDLE)
    fake = {'type': 'text', 'style': {'size': st['size'], 'color': st['color'], 'font': s.get('font'),
                                      'weight': 700 if st['bold'] else 0, 'lineHeight': 1.3}}
    pc.text_frame.word_wrap = True
    fill_text(pc.text_frame, cell.get('text') or '', req, base_style(req, fake, 20), fake, pre=False, mult=mult, align=st['align'])
    set_borders(pc._tc, req, o)


def add_table(shapes, o, req, ox, oy, mult):
    rows, colw, rowh = table_cells(o)
    if not rows or not colw:
        return None
    nr, nc = len(rows), len(colw)
    known = sum(h for h in rowh if h)
    free = [i for i, h in enumerate(rowh) if not h]
    each = max(24.0, (o['h'] - known) / len(free)) if free else 0
    heights = [h if h else each for h in rowh]
    gf = shapes.add_table(nr, nc, E(ox + o['x']), E(oy + o['y']), E(sum(colw)), E(sum(heights)))
    tbl = gf.table
    tbl.first_row = False
    tbl.horz_banding = False
    for i, w in enumerate(colw):
        tbl.columns[i].width = Emu(E(w))
    for i, h in enumerate(heights):
        tbl.rows[i].height = Emu(E(h))
    for r, row in enumerate(rows):
        for c, cell in enumerate(row[:nc]):
            if not cell or cell.get('hidden'):
                continue
            fill_cell(tbl.cell(r, c), req, o, r, cell, mult)
            rs, cs = int(cell.get('rs') or 1), int(cell.get('cs') or 1)
            if rs > 1 or cs > 1:
                tbl.cell(r, c).merge(tbl.cell(min(nr - 1, r + rs - 1), min(nc - 1, c + cs - 1)))
    return gf


def add_html(shapes, o, req, ox, oy, mult, slide_id):
    data = shot_bytes(req, slide_id, o['id'])
    if data:
        from PIL import Image
        img = Image.open(io.BytesIO(data))
        img.load()
        info = {'bytes': data, 'ext': 'png', 'w': img.width, 'h': img.height, 'img': img}
        return add_image(shapes, {**o, 'fit': 'fill', 'crop': None, 'style': {}}, req, ox, oy, mult, info=info)
    req.warn('HTML 묶음은 그림으로 바꾸지 못해 안의 글만 글상자로 넣었습니다(서버에 Playwright가 있으면 그림으로 나갑니다)')
    txt = html_text(o.get('html') or '').replace('&', '&amp;').replace('<', '&lt;')
    color = '#FFFFFF' if getattr(req, 'dark_bg', False) else 'var:text'  # 어두운 장 바탕이면 흰 글씨로
    fake = {**o, 'type': 'text', 'style': {'size': 20, 'color': color}}
    sh = shapes.add_textbox(*box_of(fake, ox, oy))
    frame_setup(sh.text_frame, fake, 4)
    fill_text(sh.text_frame, txt, req, base_style(req, fake, 20), fake, mult=mult)
    return sh


def add_group(shapes, o, req, ox, oy, mult, slide_id, slide_shapes):
    g = shapes.add_group_shape()
    gx, gy = ox + o['x'], oy + o['y']
    if o.get('rot'):  # 묶음 상자 크기를 고정해 회전 중심이 화면과 같게(투명 틀)
        a = g.shapes.add_shape(MSO_SHAPE.RECTANGLE, E(gx), E(gy), E(o['w']), E(o['h']))
        drop_style(a)
        a.fill.background()
        a.line.fill.background()
    for c in o.get('children') or []:
        add_obj(g.shapes, c, req, gx, gy, mult, slide_id, slide_shapes)
    if o.get('rot'):
        g.rotation = float(o['rot'])
    return g


def add_obj(shapes, o, req, ox, oy, mult, slide_id, slide_shapes):
    if o.get('hidden'):
        return None
    mult = mult * (1.0 if o.get('opacity') is None else float(o['opacity']))
    t = o['type']
    if t == 'group':
        return add_group(shapes, o, req, ox, oy, mult, slide_id, slide_shapes)
    if t == 'table':
        if shapes is not slide_shapes:
            req.warn('묶음 안의 표는 PowerPoint 규칙상 묶음 밖으로 꺼내 넣었습니다')
        sh = add_table(slide_shapes, o, req, ox, oy, mult)
    elif t == 'image':
        sh = add_image(shapes, o, req, ox, oy, mult)
    elif t == 'html':
        sh = add_html(shapes, o, req, ox, oy, mult, slide_id)
    elif t == 'shape' and o.get('shape') == 'line':
        sh = add_line(shapes, o, req, ox, oy, mult)
    elif t in ('text', 'shape'):
        sh = add_text_obj(shapes, o, req, ox, oy, mult)
    else:
        req.warn(f'알 수 없는 객체 종류({t})는 건너뛰었습니다')
        return None
    if sh is not None and o.get('rot') and t != 'table':
        sh.rotation = float(o['rot'])
    return sh


# ---- 장·문서 ----
def build_slide(prs, slide_def: dict, req: Req) -> None:
    sl = prs.slides.add_slide(prs.slide_layouts[6])
    bg, _ = req.color(slide_def.get('bg') or 'var:bg')
    req.dark_bg = bool(bg) and luminance(bg) < 0.4
    if bg:
        solid(sl.background.fill, bg)
    if slide_def.get('bgImage'):
        info = load_image(req, slide_def['bgImage'])
        if info:
            full = {'x': 0, 'y': 0, 'w': req.size['w'], 'h': req.size['h'], 'fit': 'cover', 'style': {}}
            add_image(sl.shapes, full, req, 0, 0, 1.0, info=info)
    for o in slide_def.get('objects') or []:
        add_obj(sl.shapes, o, req, 0, 0, 1.0, slide_def.get('id'), sl.shapes)
    if slide_def.get('notes'):
        sl.notes_slide.notes_text_frame.text = slide_def['notes']


def build(req: Req, out: Path) -> None:
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(E(req.size['w'])), Emu(E(req.size['h']))
    for s in req.doc.get('slides') or []:
        build_slide(prs, s, req)
    prs.core_properties.title = req.doc.get('title') or ''
    prs.save(str(out))


def main() -> None:
    ap = argparse.ArgumentParser(description='편집기 문서(JSON, stdin) → .pptx')
    ap.add_argument('--out', required=True, help='저장할 .pptx 경로')
    a = ap.parse_args()
    req = read_request()
    build(req, Path(a.out))
    fonts = {req.font('var:heading'), req.font('var:body')}
    if fonts & {'Pretendard', 'Pretendard Variable'}:
        req.warn('글꼴 Pretendard 가 받는 쪽 컴퓨터에 없으면 PowerPoint 가 다른 글꼴로 바꿔 보여 줄 수 있습니다')
    finish(req)


if __name__ == '__main__':
    main()
