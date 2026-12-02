"""편집기 문서(JSON) → Word(.docx) 「장 모양 그대로」(opts.layout == 'slide').

장 하나가 워드 쪽 하나(쪽 크기 = 장 크기, 여백 0)가 되고, 모든 개체는 쪽 기준 절대 위치의 떠 있는 개체다.
쪽마다 문단 하나가 개체를 붙들고 쪽 나눔을 맡는다.
"""
from __future__ import annotations

from pathlib import Path

from docx.oxml import parse_xml

from docx_slide_anchor import Page
from docx_slide_box import bg_rect
from docx_slide_expand import expand
from docx_slide_objs import obj_xml
from docx_slide_page import notes_para, setup_doc
from docx_slide_pic import pic_xml
from docx_slide_xml import NS
from export_common import load_image, luminance


def slide_xml(pg: Page, sd: dict, idx: int) -> str:
    req = pg.req
    bg, _ = req.color(sd.get('bg') or 'var:bg')
    pg.bg, pg.dark, pg.sid = bg or 'FFFFFF', bool(bg) and luminance(bg) < 0.4, sd.get('id')
    runs = [bg_rect(pg, bg)] if bg else []
    info = load_image(req, sd['bgImage']) if sd.get('bgImage') else None
    if info:
        full = {'x': 0, 'y': 0, 'w': req.size['w'], 'h': req.size['h'], 'fit': 'cover', 'style': {}}
        runs.append(pic_xml(pg, full, info, behind=True))
    runs += [obj_xml(pg, o) for o in expand(sd.get('objects') or [], req)]
    brk = '<w:pageBreakBefore/>' if idx else ''
    return (f'<w:p {NS}><w:pPr>{brk}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>'
            f'<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>{"".join(runs)}</w:p>')


def build_slide_doc(req, out: Path) -> None:
    doc = setup_doc(req)
    pg, body = Page(req, doc), doc.element.body
    for i, sd in enumerate(req.doc.get('slides') or []):
        body.insert(len(body) - 1, parse_xml(slide_xml(pg, sd, i)))
        if sd.get('notes'):
            body.insert(len(body) - 1, parse_xml(notes_para(sd['notes'])))
    req.warn('장 하나가 쪽 하나로, 글·도형·선·그림·표가 편집기 자리 그대로 떠 있는 개체로 들어갔습니다. 개체를 옮기면 자리가 바뀝니다')
    doc.core_properties.title = req.doc.get('title') or ''
    doc.save(str(out))
