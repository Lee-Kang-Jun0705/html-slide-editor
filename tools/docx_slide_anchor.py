"""워드 「장 모양 그대로」용 떠 있는 개체(wp:anchor) 조립과 문서 만드는 동안의 상태."""
from __future__ import annotations

from xml.sax.saxutils import escape

from docx_slide_shape import WPS, Ids
from docx_slide_xml import emu

PIC_URI = 'http://schemas.openxmlformats.org/drawingml/2006/picture'


class Page:
    """문서를 만드는 동안 쓰는 값: 요청, 워드 문서, 개체 번호표, 지금 장의 바탕색·id."""

    def __init__(self, req, doc) -> None:
        self.req, self.doc, self.ids = req, doc, Ids()
        self.bg, self.dark, self.sid = 'FFFFFF', False, ''


def graphic(uri: str, inner: str) -> str:
    return f'<a:graphic><a:graphicData uri="{uri}">{inner}</a:graphicData></a:graphic>'


def wsp(cnv: str, sp_pr: str, txbx: str, body: str) -> str:
    """도형(wps:wsp) 그래픽. 순서: 종류·모양·글상자·글 속성."""
    return graphic(WPS, f'<wps:wsp>{cnv}<wps:spPr>{sp_pr}</wps:spPr>{txbx}{body}</wps:wsp>')


def anchor(pg: Page, gfx: str, x: float, y: float, w: float, h: float, name: str,
           behind: bool = False, shape: bool = True) -> str:
    """쪽 기준 절대 위치로 글 흐름과 상관없이 떠 있는 개체(w:r). 도형은 mc 로 감싸 워드 2010 이상이 읽게 한다."""
    n, z = pg.ids.next()

    def pos(axis: str, v: float) -> str:
        return f'<wp:position{axis} relativeFrom="page"><wp:posOffset>{emu(v)}</wp:posOffset></wp:position{axis}>'
    anc = (f'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{z}" '
           f'behindDoc="{int(behind)}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
           f'{pos("H", x)}{pos("V", y)}<wp:extent cx="{emu(w)}" cy="{emu(h)}"/>'
           '<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
           f'<wp:docPr id="{n}" name="{escape(name)} {n}"/><wp:cNvGraphicFramePr/>{gfx}</wp:anchor>')
    d = f'<w:drawing>{anc}</w:drawing>'
    if not shape:
        return f'<w:r>{d}</w:r>'
    return f'<w:r><mc:AlternateContent><mc:Choice Requires="wps">{d}</mc:Choice></mc:AlternateContent></w:r>'
