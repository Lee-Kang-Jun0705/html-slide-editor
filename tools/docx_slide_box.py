"""워드용 글상자·도형·선·장 배경 개체(wps)."""
from __future__ import annotations

from docx_slide_anchor import anchor, wsp
from docx_slide_para import TINY_P, text_body
from docx_slide_shape import body_xml, geom_xml, xfrm_xml
from docx_slide_xml import fill_xml, line_xml, shadow_xml
from export_common import base_style


def box_xml(pg, o: dict) -> str:
    """text·shape(rect/ellipse): 채움·테두리·모서리·그림자가 있으면 도형, 없으면 글상자. 안의 글은 고칠 수 있다."""
    req, s, mult = pg.req, o.get('style') or {}, float(o.get('mult', 1.0))
    fill, fa = req.color(s.get('fill'))
    line, la = req.color(s.get('stroke'))
    sw = float(s.get('strokeWidth') or 0) if line else 0
    ellipse, radius, is_shape = o.get('shape') == 'ellipse', float(s.get('radius') or 0), o['type'] == 'shape'
    visual = bool(fill or sw or radius or s.get('shadow') or ellipse)
    w, h = max(1.0, o['w'] - sw), max(1.0, o['h'] - sw)  # 테두리는 선 가운데로 그려지므로 반 굵기만큼 안으로
    kind = 'ellipse' if ellipse else 'roundRect' if radius else 'rect'
    fx = shadow_xml(float(s['shadow']), mult) if s.get('shadow') else ''
    sp = (xfrm_xml(w, h, float(o.get('rot') or 0)) + geom_xml(kind, radius, o['w'], o['h']) + fill_xml(fill, fa * mult)
          + line_xml(line if sw else None, la * mult, sw, bool(s.get('dash'))) + fx)
    txbx, html = f'<wps:txbx><w:txbxContent>{TINY_P}</w:txbxContent></wps:txbx>', o.get('text') or ''  # 글 없어도 글상자를 둔다
    if html.strip():
        under = req.solid(s.get('fill'), pg.bg) or pg.bg
        paras = text_body(req, html, base_style(req, o), float(s.get('lineHeight') or 1.4),
                          s.get('align') or ('center' if is_shape else 'left'), mult, under)
        txbx = f'<wps:txbx><w:txbxContent>{paras}</w:txbxContent></wps:txbx>'
    pad = (float(s['padding']) if s.get('padding') is not None else (12 if is_shape else 4)) if html.strip() else 0
    body = body_xml(pad, s.get('valign') or ('middle' if is_shape else 'top'))
    cnv = '<wps:cNvSpPr/>' if visual or is_shape else '<wps:cNvSpPr txBox="1"/>'
    return anchor(pg, wsp(cnv, sp, txbx, body), o['x'] + sw / 2, o['y'] + sw / 2, w, h, '도형' if visual else '글상자')


def line_xml_obj(pg, o: dict) -> str:
    """선: 왼쪽 위에서 오른쪽 아래로 그어지는 한 줄."""
    s, mult = o.get('style') or {}, float(o.get('mult', 1.0))
    col, al = pg.req.color(s.get('stroke') or 'var:text')
    sp = (xfrm_xml(o['w'], o['h'], float(o.get('rot') or 0)) + geom_xml('line')
          + line_xml(col or '000000', al * mult, float(s.get('strokeWidth') or 3), bool(s.get('dash'))))
    return anchor(pg, wsp('<wps:cNvCnPr/>', sp, '', '<wps:bodyPr/>'), o['x'], o['y'], o['w'], o['h'], '선')


def bg_rect(pg, hexcol: str) -> str:
    """장 배경색: 쪽 크기 사각형을 글 뒤(behindDoc)에 깐다."""
    w, h = pg.req.size['w'], pg.req.size['h']
    sp = xfrm_xml(w, h) + geom_xml('rect') + fill_xml(hexcol) + line_xml(None, 1, 0)
    return anchor(pg, wsp('<wps:cNvSpPr/>', sp, '', '<wps:bodyPr/>'), 0, 0, w, h, '장 배경', behind=True)
