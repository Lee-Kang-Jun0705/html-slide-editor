"""워드용 그림 개체: 맞춤·자르기·둥근 모서리·테두리·그림자·투명도."""
from __future__ import annotations

import io

from docx_slide_anchor import PIC_URI, anchor, graphic
from docx_slide_box import box_xml
from docx_slide_shape import geom_xml, xfrm_xml
from docx_slide_xml import line_xml, shadow_xml
from export_common import html_text, image_plan, load_image, shot_bytes


def pic_xml(pg, o: dict, info: dict | None = None, behind: bool = False) -> str:
    """그림 객체 하나를 떠 있는 그림(pic)으로. 자르기는 원본을 그대로 두고 srcRect 로 둔다."""
    req = pg.req
    info = info or load_image(req, o.get('src') or '')
    if not info:
        return ''
    plan, s, mult = image_plan(o, info), o.get('style') or {}, float(o.get('mult', 1.0))
    w, h = plan['dw'], plan['dh']
    rid, _ = pg.doc.part.get_or_add_image(io.BytesIO(info['bytes']))
    cl, ct, cr, cb = (int(v * 100000) for v in plan['crop'])
    src = f'<a:srcRect l="{cl}" t="{ct}" r="{cr}" b="{cb}"/>' if any((cl, ct, cr, cb)) else ''
    am = f'<a:alphaModFix amt="{int(mult * 100000)}"/>' if mult < 0.999 else ''
    geom = geom_xml('roundRect', float(s['radius']), w, h) if s.get('radius') else geom_xml('rect')
    line, la = req.color(s.get('stroke'))
    ln = line_xml(line, la * mult, float(s['strokeWidth'])) if line and s.get('strokeWidth') else ''
    fx = shadow_xml(float(s['shadow']), mult) if s.get('shadow') else ''
    inner = ('<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name=""/><pic:cNvPicPr/></pic:nvPicPr>'
             f'<pic:blipFill><a:blip r:embed="{rid}">{am}</a:blip>{src}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
             f'<pic:spPr>{xfrm_xml(w, h, float(o.get("rot") or 0))}{geom}{ln}{fx}</pic:spPr></pic:pic>')
    return anchor(pg, graphic(PIC_URI, inner), o['x'] + plan['dx'], o['y'] + plan['dy'], w, h, '그림', behind, shape=False)


def html_obj(pg, o: dict) -> str:
    """html 묶음: 서버가 찍은 그림이 있으면 그림, 없으면 안의 글만 글상자로."""
    data = shot_bytes(pg.req, pg.sid, o['id'])
    if data:
        from PIL import Image
        img = Image.open(io.BytesIO(data))
        img.load()
        info = {'bytes': data, 'ext': 'png', 'w': img.width, 'h': img.height, 'img': img}
        return pic_xml(pg, {**o, 'fit': 'fill', 'crop': None, 'style': {}}, info)
    pg.req.warn('HTML 묶음은 그림으로 바꾸지 못해 안의 글만 글상자로 넣었습니다(서버에 Playwright가 있으면 그림으로 나갑니다)')
    txt = html_text(o.get('html') or '').replace('&', '&amp;').replace('<', '&lt;')
    style = {'size': 20, 'color': '#FFFFFF' if pg.dark else 'var:text'}
    return box_xml(pg, {**o, 'type': 'text', 'text': txt, 'style': style})
