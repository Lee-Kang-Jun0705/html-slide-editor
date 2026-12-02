"""워드용 객체 하나를 종류별로 갈라 XML 로: 표(글상자 안 표)·html·그림·글·도형·선."""
from __future__ import annotations

from docx_slide_anchor import anchor, wsp
from docx_slide_box import box_xml, line_xml_obj
from docx_slide_pic import html_obj, pic_xml
from docx_slide_shape import body_xml, geom_xml, xfrm_xml
from docx_slide_table import table_xml


def table_obj(pg, o: dict) -> str:
    """표는 글상자 안에 넣어 쪽 위치에 놓는다(워드·LibreOffice 둘 다 자리가 맞는 쪽)."""
    got = table_xml(pg.req, o, float(o.get('mult', 1.0)), pg.bg)
    if not got:
        return ''
    xml, w, h = got
    sp = xfrm_xml(w, h + 2) + geom_xml('rect') + '<a:noFill/><a:ln><a:noFill/></a:ln>'
    txbx = f'<wps:txbx><w:txbxContent>{xml}</w:txbxContent></wps:txbx>'
    return anchor(pg, wsp('<wps:cNvSpPr txBox="1"/>', sp, txbx, body_xml(0, 'top')), o['x'], o['y'], w, h + 2, '표')


def obj_xml(pg, o: dict) -> str:
    t = o['type']
    if t == 'table':
        return table_obj(pg, o)
    if t == 'image':
        return pic_xml(pg, o)
    if t == 'html':
        return html_obj(pg, o)
    if t == 'shape' and o.get('shape') == 'line':
        return line_xml_obj(pg, o)
    if t in ('text', 'shape'):
        return box_xml(pg, o)
    pg.req.warn(f'알 수 없는 객체 종류({t})는 건너뛰었습니다')
    return ''
