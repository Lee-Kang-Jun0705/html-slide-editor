#!/usr/bin/env python3
"""편집기 문서(JSON) → Word(.docx). 장 하나가 가로 쪽 한 장이 된다(쪽 크기 = 장 크기).

stdin 으로 {doc, shots?, opts?} JSON 을 받아 --out 경로에 쓰고, stdout 에 {"warnings":[...]} 를 낸다.
장에서 가장 큰 글은 제목(Heading 1)으로, 나머지 객체는 위→아래·왼→오른 읽기 순서로 문단·표·그림으로 옮긴다.
같은 줄에 나란히 있던 객체는 테두리 없는 한 줄짜리 표 칸에 넣어 나란한 모양을 지킨다.
도형·선처럼 글이 없는 장식은 워드에 옮기지 않는다. 줄 묶기·제목 고르기는 export_common 과 함께 쓴다.
"""
from __future__ import annotations

import argparse
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_common import (Req, base_style, cell_style, cropped_bytes, finish, flatten, group_rows, html_text,  # noqa: E402
                           image_plan, light_text, load_image, luminance, need_msg, parse_text, pick_title, read_request,
                           shot_bytes, table_cells)

try:
    from docx import Document
    from docx.enum.section import WD_ORIENT
    from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor
except ImportError as e:  # 윈도우 등에서 꾸러미가 없을 때 안내
    sys.stderr.write(need_msg('python-docx') + f' ({e})\n')
    sys.exit(3)

PX = 0.75  # 1px = 0.75pt
ALIGN = {'left': WD_ALIGN_PARAGRAPH.LEFT, 'center': WD_ALIGN_PARAGRAPH.CENTER, 'right': WD_ALIGN_PARAGRAPH.RIGHT,
         'justify': WD_ALIGN_PARAGRAPH.JUSTIFY}
VALIGN = {'top': WD_CELL_VERTICAL_ALIGNMENT.TOP, 'middle': WD_CELL_VERTICAL_ALIGNMENT.CENTER, 'bottom': WD_CELL_VERTICAL_ALIGNMENT.BOTTOM}
MARGIN_PX = 48  # 쪽 가장자리 여백(px)


class Ctx:
    """한 장을 만드는 동안 쓰는 값: 요청, 어두운 바탕 색, 글 상자 안쪽 너비."""

    def __init__(self, req: Req):
        self.req = req
        self.shade: str | None = None  # 어두운 장 바탕이면 문단 음영으로 쓸 색


# ---- 작은 도구 ----
def shd(el_pr, fill: str) -> None:
    """문단(pPr)이나 칸(tcPr)에 배경 음영."""
    for old in el_pr.findall(qn('w:shd')):
        el_pr.remove(old)
    s = OxmlElement('w:shd')
    s.set(qn('w:val'), 'clear'); s.set(qn('w:color'), 'auto'); s.set(qn('w:fill'), fill)
    el_pr.append(s)


def set_run(run, r: dict) -> None:
    f = run.font
    f.name = r['font']
    rpr = run._r.get_or_add_rPr()
    rf = rpr.find(qn('w:rFonts'))
    for k in ('w:eastAsia', 'w:cs', 'w:hAnsi'):
        rf.set(qn(k), r['font'])
    f.size = Pt(round(r['size'] * PX * 2) / 2)
    f.bold, f.italic = bool(r['bold']), bool(r['italic'])
    f.underline, f.strike = bool(r['underline']), bool(r['strike'])
    f.subscript, f.superscript = bool(r.get('sub')), bool(r.get('sup'))
    if r.get('color'):
        f.color.rgb = RGBColor.from_string(r['color'])
    if r.get('spacing'):
        sp = OxmlElement('w:spacing'); sp.set(qn('w:val'), str(int(r['spacing'] * r['size'] * PX * 20))); rpr.append(sp)


def no_borders(tbl) -> None:
    pr = tbl._tbl.tblPr
    b = OxmlElement('w:tblBorders')
    for side in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        e = OxmlElement(f'w:{side}'); e.set(qn('w:val'), 'nil'); b.append(e)
    pr.append(b)


def line_borders(tbl, color: str, width_px: float, rows_only: bool = False) -> None:
    """표 테두리. rows_only(가로줄만)이면 왼쪽·오른쪽·칸 사이 세로선은 없음."""
    pr = tbl._tbl.tblPr
    b = OxmlElement('w:tblBorders')
    for side in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        e = OxmlElement(f'w:{side}')
        if rows_only and side in ('left', 'right', 'insideV'):
            e.set(qn('w:val'), 'none')
        else:
            e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), str(max(2, int(width_px * PX * 8)))); e.set(qn('w:color'), color)
        b.append(e)
    pr.append(b)


def fixed_layout(tbl, widths_px: list[float]) -> None:
    """열 너비를 고정(워드가 마음대로 늘리지 않게)."""
    tbl.autofit = False
    pr = tbl._tbl.tblPr
    lay = OxmlElement('w:tblLayout'); lay.set(qn('w:type'), 'fixed'); pr.append(lay)
    for i, w in enumerate(widths_px):
        tbl.columns[i].width = Pt(w * PX)
        for c in tbl.columns[i].cells:
            c.width = Pt(w * PX)


# ---- 글 ----
def fill_paragraph(p, para: dict, base: dict, ctx: Ctx, align: str, lh: float, fill: str | None) -> None:
    runs = [r for r in para['runs'] if not r.get('br')]
    size = max([r['size'] for r in runs] or [base['size']])
    pf = p.paragraph_format
    p.alignment = ALIGN.get(para.get('align') or align, WD_ALIGN_PARAGRAPH.LEFT)
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.line_spacing = Pt(round(size * (para.get('lh') or lh) * PX * 2) / 2)
    pf.space_before = pf.space_after = Pt(0)
    li = para.get('list')
    if li:
        pf.left_indent = Pt((li['level'] + 1) * 22); pf.first_line_indent = Pt(-20)
        mark = f"{li['n']}. " if li['kind'] == 'ol' else '• '
        set_run(p.add_run(mark), {**(runs[0] if runs else base), 'bold': False})
    for r in para['runs']:
        if r.get('br'):
            p.add_run().add_break()
        else:
            set_run(p.add_run(r['text']), r)
    use = fill or ctx.shade
    if use:
        shd(p._p.get_or_add_pPr(), use)


def add_text(cont, o: dict, ctx: Ctx, html: str, *, pre=True, heading=False, fill: str | None = None, first=None):
    """글 객체 하나를 문단들로. first 가 있으면 비어 있는 첫 문단(칸 안)을 재사용한다."""
    req = ctx.req
    s = o.get('style') or {}
    base = base_style(req, o)
    paras = parse_text(req, html, base, pre, 'drop') or [{'runs': [], 'align': None, 'lh': None, 'list': None}]
    out = []
    for i, para in enumerate(paras):
        p = first if (i == 0 and first is not None) else cont.add_paragraph()
        if heading and i == 0:
            p.style = 'Heading 1'
        fill_paragraph(p, para, base, ctx, s.get('align') or 'left', float(s.get('lineHeight') or 1.3), fill)
        out.append(p)
    return out


# ---- 그림·표 ----
def add_image(cont, o: dict, ctx: Ctx, maxw: float, info=None, first=None) -> bool:
    info = info or load_image(ctx.req, o.get('src') or '')
    if not info:
        return False
    plan = image_plan(o, info)
    data, _ = cropped_bytes(info, plan['crop'])
    w = plan['dw']
    if w > maxw:
        w = maxw
    h = plan['dh'] * (w / plan['dw'])
    p = first if first is not None else cont.add_paragraph()
    p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(0)
    p.alignment = ALIGN['left']
    p.add_run().add_picture(io.BytesIO(data), width=Pt(w * PX), height=Pt(h * PX))
    return True


def add_html(cont, o: dict, ctx: Ctx, maxw: float, slide_id: str, first=None) -> None:
    from PIL import Image
    data = shot_bytes(ctx.req, slide_id, o['id'])
    if data:
        img = Image.open(io.BytesIO(data)); img.load()
        info = {'bytes': data, 'ext': 'png', 'w': img.width, 'h': img.height, 'img': img}
        add_image(cont, {**o, 'fit': 'fill', 'crop': None, 'style': {}}, ctx, maxw, info=info, first=first)
        return
    ctx.req.warn('HTML 묶음은 그림으로 바꾸지 못해 안의 글만 문단으로 넣었습니다(서버에 Playwright가 있으면 그림으로 나갑니다)')
    txt = html_text(o.get('html') or '')
    color = '#FFFFFF' if ctx.shade else 'var:text'
    add_text(cont, {**o, 'type': 'text', 'style': {'size': 20, 'color': color}}, ctx, txt.replace('&', '&amp;').replace('<', '&lt;'), first=first)


def fill_cell(cell, ctx: Ctx, o: dict, r: int, c: dict) -> None:
    st = cell_style(o, r, c)
    s = o.get('style') or {}
    fake = {'type': 'text', 'style': {'size': st['size'], 'color': st['color'], 'font': s.get('font'),
                                      'weight': 700 if st['bold'] else 0, 'lineHeight': 1.3, 'align': st['align']}}
    fill = ctx.req.solid(st['fill'], ctx.shade)
    fill = fill or ctx.shade  # 어두운 장에서 칸 바탕이 없으면 장 바탕색을 칸에 깐다
    cell.vertical_alignment = VALIGN.get(st['valign'], WD_CELL_VERTICAL_ALIGNMENT.CENTER)
    if fill:
        shd(cell._tc.get_or_add_tcPr(), fill)
    pad = Pt((s.get('padding') if s.get('padding') is not None else 8) * PX)
    mar = OxmlElement('w:tcMar')
    for side in ('top', 'left', 'bottom', 'right'):
        e = OxmlElement(f'w:{side}'); e.set(qn('w:w'), str(int(pad.pt * 20))); e.set(qn('w:type'), 'dxa'); mar.append(e)
    cell._tc.get_or_add_tcPr().append(mar)
    add_text(cell, fake, ctx, c.get('text') or '', pre=False, fill=fill, first=cell.paragraphs[0])


def add_table(cont, o: dict, ctx: Ctx, maxw: float) -> None:
    rows, colw, rowh = table_cells(o)
    if not rows or not colw:
        return
    k = min(1.0, maxw / sum(colw))
    colw = [w * k for w in colw]
    tbl = cont.add_table(rows=len(rows), cols=len(colw))
    s = o.get('style') or {}
    col, _ = ctx.req.color(s.get('stroke') or 'var:line')
    sw = s.get('strokeWidth') if s.get('strokeWidth') is not None else 1
    line_borders(tbl, col, float(sw), s.get('border') == 'rows') if col and sw else no_borders(tbl)
    fixed_layout(tbl, colw)
    for r, row in enumerate(rows):
        if rowh[r]:
            tbl.rows[r].height = Pt(rowh[r] * PX)
        for c, cell in enumerate(row[:len(colw)]):
            if cell and not cell.get('hidden'):
                fill_cell(tbl.cell(r, c), ctx, o, r, cell)
    for r, row in enumerate(rows):  # 병합은 칸을 다 채운 뒤에(합치면 안의 글이 이어 붙는다)
        for c, cell in enumerate(row[:len(colw)]):
            rs, cs = int(cell.get('rs') or 1), int(cell.get('cs') or 1)
            if cell and not cell.get('hidden') and (rs > 1 or cs > 1):
                tbl.cell(r, c).merge(tbl.cell(min(len(rows) - 1, r + rs - 1), min(len(colw) - 1, c + cs - 1)))
    cont.add_paragraph().paragraph_format.space_after = Pt(0)


# ---- 객체 → 문서 ----
def emit(cont, o: dict, ctx: Ctx, maxw: float, slide_id: str, first=None) -> bool:
    """객체 하나를 cont(문서나 표 칸)에 옮긴다. 옮겼으면 True, 장식이라 건너뛰면 False."""
    t = o['type']
    s = o.get('style') or {}
    if t == 'table':
        add_table(cont, o, ctx, maxw)
    elif t == 'image':
        return add_image(cont, o, ctx, maxw, first=first)
    elif t == 'html':
        add_html(cont, o, ctx, maxw, slide_id, first=first)
    elif t in ('text', 'shape') and (o.get('text') or '').strip():
        fill = ctx.req.solid(s.get('fill'), ctx.shade)
        add_text(cont, o, ctx, o['text'], fill=fill, first=first)
    else:
        return False
    return True


def emit_row(doc, row: list[dict], ctx: Ctx, maxw: float, slide_id: str) -> None:
    if len(row) == 1:
        emit(doc, row[0], ctx, maxw, slide_id)
        return
    tot = sum(float(o['w']) for o in row) or 1
    k = min(1.0, maxw / tot)
    widths = [float(o['w']) * k for o in row]
    tbl = doc.add_table(rows=1, cols=len(row))
    no_borders(tbl)
    fixed_layout(tbl, widths)
    for i, o in enumerate(row):
        cell = tbl.cell(0, i)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
        emit(cell, o, ctx, widths[i], slide_id, first=cell.paragraphs[0])
        if ctx.shade:
            shd(cell._tc.get_or_add_tcPr(), ctx.shade)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def build_slide(doc, sd: dict, idx: int, req: Req) -> None:
    ctx = Ctx(req)
    bg, _ = req.color(sd.get('bg') or 'var:bg')
    ctx.shade = bg if bg and luminance(bg) < 0.4 else None
    if ctx.shade:
        req.warn('어두운 바탕 장은 글자가 보이도록 문단마다 바탕색 음영을 넣었습니다(쪽 전체 배경은 워드가 인쇄하지 않아 넣지 않았습니다)')
    if sd.get('bgImage'):
        info = load_image(req, sd['bgImage'])
        avg = '%02X%02X%02X' % info['img'].convert('RGB').resize((1, 1)).getpixel((0, 0)) if info else None
        if avg and (luminance(avg) < 0.4 or light_text(sd, req)):
            ctx.shade = avg  # 어두운 그림이거나 흰 글자가 있으면 그림 평균 색을 바탕 음영으로 대신한다
        req.warn('장 배경 그림은 워드에 넣지 않았습니다(어두운 그림이면 평균 색을 문단 바탕으로 썼습니다)')
    objs = flatten(sd.get('objects') or [])
    maxw = req.size['w'] - 2 * MARGIN_PX
    title = pick_title(objs)
    first = doc.add_paragraph()
    first.paragraph_format.page_break_before = idx > 0
    if title:
        objs = [o for o in objs if o is not title]
        fill = req.solid((title.get('style') or {}).get('fill'), ctx.shade)
        add_text(doc, title, ctx, title['text'], heading=True, fill=fill, first=first)
        first.paragraph_format.keep_with_next = False
    else:
        first.add_run().font.size = Pt(1)
    for row in group_rows(objs):
        emit_row(doc, row, ctx, maxw, sd.get('id'))
    if sd.get('notes'):
        p = doc.add_paragraph()
        set_run(p.add_run('메모: ' + sd['notes']), {'font': req.font('var:body'), 'size': 14, 'bold': False, 'italic': True,
                                                  'underline': False, 'strike': False, 'color': '666666'})


def setup_doc(req: Req):
    doc = Document()
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width, sec.page_height = Pt(req.size['w'] * PX), Pt(req.size['h'] * PX)
    sec.left_margin = sec.right_margin = Pt(MARGIN_PX * PX)
    sec.top_margin = sec.bottom_margin = Pt(MARGIN_PX * PX * 0.7)
    sec.header_distance = sec.footer_distance = Pt(0)
    normal = doc.styles['Normal']
    normal.font.name = req.font('var:body')
    normal.element.rPr.rFonts.set(qn('w:eastAsia'), req.font('var:body'))
    normal.paragraph_format.space_after = Pt(0)
    h1 = doc.styles['Heading 1']  # 제목 틀: 색·크기는 글자마다 직접 정하므로 틀의 장식만 비운다
    h1.paragraph_format.space_before = h1.paragraph_format.space_after = Pt(0)
    h1.font.color.rgb = None
    return doc


def build(req: Req, out: Path) -> None:
    if req.opts.get('layout') == 'slide':  # 장 모양 그대로(쪽 = 장, 떠 있는 개체)
        from docx_slide import build_slide_doc
        build_slide_doc(req, out)
        return
    doc = setup_doc(req)
    for i, s in enumerate(req.doc.get('slides') or []):
        build_slide(doc, s, i, req)
    doc.core_properties.title = req.doc.get('title') or ''
    doc.save(str(out))


def main() -> None:
    ap = argparse.ArgumentParser(description='편집기 문서(JSON, stdin) → .docx')
    ap.add_argument('--out', required=True, help='저장할 .docx 경로')
    a = ap.parse_args()
    req = read_request()
    build(req, Path(a.out))
    if {req.font('var:heading'), req.font('var:body')} & {'Pretendard', 'Pretendard Variable'}:
        req.warn('글꼴 Pretendard 가 받는 쪽 컴퓨터에 없으면 워드가 다른 글꼴로 바꿔 보여 줄 수 있습니다')
    if req.opts.get('layout') != 'slide':
        req.warn('도형·선·장식 그림은 워드에 옮기지 않았고, 객체는 위→아래·왼→오른 순서로 이어 붙였습니다')
    finish(req)


if __name__ == '__main__':
    main()
