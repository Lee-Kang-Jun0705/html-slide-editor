#!/usr/bin/env python3
"""편집기 문서(JSON) → 한글(.hwpx) 「장 모양 그대로」 방식(opts.layout == 'slide').

장 하나가 쪽 하나다(쪽 크기 = 장 크기, 여백 0). 글상자·도형·선·그림·표·장 배경을 쪽(PAPER) 기준 절대 위치의
개체로 편집기 화면의 제자리·제 크기·제 색에 놓는다. 글은 글상자(hp:rect + hp:drawText)라 한글에서 고칠 수 있다.
글자·문단·테두리 모양 등록과 틀·묶기는 export_hwpx.py 의 Header·Writer·sec_pr·pack 을 그대로 쓴다.
"""
from __future__ import annotations

import io
import math
import re
from pathlib import Path

import export_hwpx as hx
from export_common import (
    Req,
    base_style,
    cropped_bytes,
    html_text,
    image_plan,
    load_image,
    luminance,
    shot_bytes,
    table_cells,
)
from hwpx_slide_text import paragraphs

HU = hx.HU
VALIGN = {'top': 'TOP', 'middle': 'CENTER', 'bottom': 'BOTTOM'}
ZERO_MARGIN = '<hp:margin header="0" footer="0" gutter="0" left="0" right="0" top="0" bottom="0"/>'
IDENT = 'e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"'
NO_SHADOW = '<hp:shadow type="NONE" color="#B2B2B2" offsetX="0" offsetY="0" alpha="0"/>'


def U(px: float) -> int:
    """px → HWPUNIT(1px = 75)."""
    return int(round(px * HU))


def mix(req: Req, v, mult: float, under: str | None) -> str | None:
    """색 값(투명도 포함)에 객체 불투명도를 곱해 바탕색과 섞은 단색 'RRGGBB'. 한글 개체 채우기에는 투명도를 쓰지 않는다."""
    col, a = req.color(v)
    a *= mult
    if not col or a <= 0.02:
        return None
    base = under or 'FFFFFF'
    return ''.join(f'{round(int(col[i:i + 2], 16) * a + int(base[i:i + 2], 16) * (1 - a)):02X}' for i in (0, 2, 4))


def rot_matrix(W: int, H: int, deg: float) -> str:
    """가운데를 축으로 deg 도(시계 방향) 돌리는 행렬."""
    if not deg:
        return IDENT
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    cx, cy = W / 2, H / 2
    return f'e1="{c:.6f}" e2="{-s:.6f}" e3="{cx - c * cx + s * cy:.4f}" e4="{s:.6f}" e5="{c:.6f}" e6="{cy - s * cx - c * cy:.4f}"'


def geo(W: int, H: int, rot: float, cur: bool = True) -> str:
    """개체 공통 머리: 처음 크기·지금 크기·뒤집기·회전."""
    cw, ch = (W, H) if cur else (0, 0)
    return (f'<hp:offset x="0" y="0"/><hp:orgSz width="{W}" height="{H}"/><hp:curSz width="{cw}" height="{ch}"/>'
            '<hp:flip horizontal="0" vertical="0"/>'
            f'<hp:rotationInfo angle="{int(round(rot))}" centerX="{W // 2}" centerY="{H // 2}" rotateimage="1"/>'
            f'<hp:renderingInfo><hc:transMatrix {IDENT}/><hc:scaMatrix {IDENT}/><hc:rotMatrix {rot_matrix(W, H, rot)}/>'
            '</hp:renderingInfo>')


def pos(x: float, y: float, W: int, H: int) -> str:
    """개체 크기와 쪽(PAPER) 기준 절대 위치. 본문을 밀지 않고 글 앞/뒤에 놓인다."""
    return (f'<hp:sz width="{W}" widthRelTo="ABSOLUTE" height="{H}" heightRelTo="ABSOLUTE" protect="0"/>'
            '<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="0" allowOverlap="1" holdAnchorAndSO="0" '
            f'vertRelTo="PAPER" horzRelTo="PAPER" vertAlign="TOP" horzAlign="LEFT" vertOffset="{U(y)}" horzOffset="{U(x)}"/>'
            '<hp:outMargin left="0" right="0" top="0" bottom="0"/>')


def line_shape(col: str | None, width_px: float, dash: bool = False) -> str:
    """테두리(선) 모양. 색이나 굵기가 없으면 선 없음."""
    on = bool(col and width_px)
    style = ('DASH' if dash else 'SOLID') if on else 'NONE'
    return (f'<hp:lineShape color="#{col if on else "000000"}" width="{U(width_px) if on else 0}" style="{style}" endCap="FLAT" '
            'headStyle="NORMAL" tailStyle="NORMAL" headfill="1" tailfill="1" headSz="MEDIUM_MEDIUM" tailSz="MEDIUM_MEDIUM" '
            'outlineStyle="NORMAL" alpha="0"/>')


def fill_brush(col: str | None) -> str:
    if not col:
        return ''
    return f'<hc:fillBrush><hc:winBrush faceColor="#{col}" hatchColor="#000000" alpha="0"/></hc:fillBrush>'


def corners(W: int, H: int) -> str:
    return f'<hc:pt0 x="0" y="0"/><hc:pt1 x="{W}" y="0"/><hc:pt2 x="{W}" y="{H}"/><hc:pt3 x="0" y="{H}"/>'


def place(objs: list, ox: float = 0.0, oy: float = 0.0, mult: float = 1.0) -> list[dict]:
    """묶음을 풀어 쪽 기준 좌표로. 묶음 회전은 안 객체의 자리·각도에, 불투명도는 _mult 에 곱해 넣는다."""
    out: list[dict] = []
    for o in objs or []:
        if o.get('hidden'):
            continue
        m = mult * (1.0 if o.get('opacity') is None else float(o['opacity']))
        x, y = float(o['x']) + ox, float(o['y']) + oy
        if o.get('type') == 'group':
            kids = place(o.get('children') or [], x, y, m)
            if o.get('rot'):
                spin(kids, x + float(o['w']) / 2, y + float(o['h']) / 2, float(o['rot']))
            out += kids
        else:
            out.append({**o, 'x': x, 'y': y, 'w': float(o['w']), 'h': float(o['h']), '_mult': m})
    return out


def spin(objs: list[dict], cx: float, cy: float, deg: float) -> None:
    """묶음 회전: 안 객체의 가운데를 묶음 가운데 둘레로 돌리고, 객체 각도에 묶음 각도를 더한다."""
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    for o in objs:
        mx, my = o['x'] + o['w'] / 2 - cx, o['y'] + o['h'] / 2 - cy
        o['x'] = cx + c * mx - s * my - o['w'] / 2
        o['y'] = cy + s * mx + c * my - o['h'] / 2
        o['rot'] = float(o.get('rot') or 0) + deg


class Slide:
    """한 장의 개체를 겹침 순서(zOrder)대로 짠다. 모두 쪽 기준 절대 위치이고 본문을 밀지 않는다."""

    def __init__(self, w: hx.Writer, sd: dict):
        self.w, self.req, self.sid, self.z = w, w.req, sd.get('id'), 0
        self.out: list[str] = []
        self.bg, _ = self.req.color(sd.get('bg') or 'var:bg')
        self.dark = bool(self.bg) and luminance(self.bg) < 0.4
        self.bgimg = None  # 배경 그림(장 크기, RGB). 반투명 색을 섞을 바탕으로 쓴다

    def open(self, tag: str, wrap: str = 'IN_FRONT_OF_TEXT', extra: str = '', kind: str = 'PICTURE') -> str:
        w = self.w
        self.z += 1
        return (f'<hp:{tag} id="{w.nid()}" zOrder="{self.z}" numberingType="{kind}" textWrap="{wrap}" textFlow="BOTH_SIDES" '
                f'lock="0" dropcapstyle="None" href="" groupLevel="0" instid="{w.nid()}"{extra}>')

    def add(self, o: dict) -> None:
        t = o['type']
        if o.get('rot') and t == 'table':
            self.req.warn('기울인 표는 한글에서 돌리지 않고 바로 세워 넣었습니다')
        if t == 'table':
            self.table(o)
        elif t == 'image':
            self.image(o)
        elif t == 'html':
            self.html(o)
        elif t == 'shape' and o.get('shape') == 'line':
            self.line(o)
        elif t in ('text', 'shape'):
            self.box(o)
        else:
            self.req.warn(f'알 수 없는 객체 종류({t})는 건너뛰었습니다')
        if (o.get('style') or {}).get('shadow'):
            self.req.warn('그림자는 한글에 넣지 않았습니다')

    def background(self, sd: dict) -> None:
        """장 배경색은 쪽 크기 네모, 배경 그림은 쪽 크기 그림으로 글 뒤에 깐다."""
        sz = self.req.size
        if self.bg:
            W, H = U(sz['w']), U(sz['h'])
            self.out.append(self.open('rect', 'BEHIND_TEXT', ' ratio="0"') + geo(W, H, 0, cur=False) + line_shape(None, 0)
                            + fill_brush(self.bg) + NO_SHADOW + corners(W, H) + pos(0, 0, W, H) + '<hp:shapeComment/></hp:rect>')
        if sd.get('bgImage'):
            info = load_image(self.req, sd['bgImage'])
            if info:
                full = {'x': 0, 'y': 0, 'w': float(sz['w']), 'h': float(sz['h']), 'fit': 'cover', 'style': {}, '_mult': 1.0}
                self.image(full, info, wrap='BEHIND_TEXT')
                plan = image_plan(full, info)
                img = info['img'].convert('RGB')
                cl, ct, cr, cb = plan['crop']
                img = img.crop((round(img.width * cl), round(img.height * ct), round(img.width * (1 - cr)), round(img.height * (1 - cb))))
                self.bgimg = img.resize((int(sz['w']), int(sz['h'])))
                self.dark = luminance(self.under(full)) < 0.4

    def under(self, o: dict) -> str | None:
        """객체 밑 바탕색: 배경 그림이 있으면 그 자리의 평균 색, 없으면 장 배경색."""
        if self.bgimg is None:
            return self.bg
        from PIL import ImageStat
        x0, y0 = max(0, int(o['x'])), max(0, int(o['y']))
        x1, y1 = min(self.bgimg.width, int(o['x'] + o['w'])), min(self.bgimg.height, int(o['y'] + o['h']))
        if x1 <= x0 or y1 <= y0:
            return self.bg
        return '%02X%02X%02X' % tuple(int(round(v)) for v in ImageStat.Stat(self.bgimg.crop((x0, y0, x1, y1))).mean[:3])

    def box(self, o: dict) -> None:
        """글·네모·타원: 채움·테두리·모서리 둥글기와 글상자(drawText). 보이는 것이 없으면 넣지 않는다."""
        s, m, under = o.get('style') or {}, o['_mult'], self.under(o)
        fill = mix(self.req, s.get('fill'), m, under)
        line = mix(self.req, s.get('stroke'), m, under)
        sw = float(s.get('strokeWidth') or 0) if line else 0
        text = bool((o.get('text') or '').strip())
        if not (fill or sw or text):
            return
        x, y, W, H = o['x'] + sw / 2, o['y'] + sw / 2, U(max(1.0, o['w'] - sw)), U(max(1.0, o['h'] - sw))
        body = (geo(W, H, float(o.get('rot') or 0), cur=False) + line_shape(line, sw, bool(s.get('dash')))
                + fill_brush(fill) + NO_SHADOW + (self.draw_text(o, max(1.0, o['w'] - sw)) if text else ''))
        if o.get('shape') == 'ellipse':
            tag, extra = 'ellipse', ' intervalDirty="0" hasArcPr="0" arcType="NORMAL"'
            body += (f'<hc:center x="{W // 2}" y="{H // 2}"/><hc:ax1 x="{W}" y="{H // 2}"/><hc:ax2 x="{W // 2}" y="0"/>'
                     + ''.join(f'<hc:{k} x="0" y="0"/>' for k in ('start1', 'end1', 'start2', 'end2')))
        else:
            radius = float(s.get('radius') or 0)
            ratio = min(50, int(round(100 * radius / max(1.0, min(o['w'], o['h']))))) if radius else 0
            tag, extra = 'rect', f' ratio="{ratio}"'
            body += corners(W, H)
        self.out.append(self.open(tag, extra=extra) + body + pos(x, y, W, H) + f'<hp:shapeComment/></hp:{tag}>')

    def draw_text(self, o: dict, w: float) -> str:
        """도형 안 글(글상자). 맞춤·줄 간격·안쪽 여백·세로 맞춤 기본값은 편집기 render.js 와 같다."""
        s = o.get('style') or {}
        shape = o['type'] == 'shape'
        st = {**s, 'lineHeight': s.get('lineHeight') or 1.4, 'align': s.get('align') or ('center' if shape else 'left')}
        pad = float(s['padding'] if s.get('padding') is not None else (12 if shape else 4))
        back = mix(self.req, s.get('fill'), o['_mult'], self.under(o)) or self.under(o) or 'FFFFFF'  # 숨김 글자를 칠할 바탕색
        paras, lead = paragraphs(self.w, {**o, 'style': st}, o.get('text') or '', w - 2 * pad, back)
        va = VALIGN.get(s.get('valign') or ('middle' if shape else 'top'), 'TOP')
        top = U(pad) + (lead if va == 'TOP' else 0)  # 브라우저는 줄 간격을 글 위아래로 나눠 두고, 한글은 줄 아래에 둔다
        pad = U(pad)
        return (f'<hp:drawText lastWidth="{U(w)}" name="" editable="0"><hp:subList id="" textDirection="HORIZONTAL" '
                f'lineWrap="BREAK" vertAlign="{va}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" '
                f'hasTextRef="0" hasNumRef="0">{paras}</hp:subList>'
                f'<hp:textMargin left="{pad}" right="{pad}" top="{top}" bottom="{pad}"/></hp:drawText>')

    def line(self, o: dict) -> None:
        """선: (x, y) 에서 (x+w, y+h) 까지. 거꾸로 그은 선도 상자 안 시작·끝 점으로 맞춘다."""
        s = o.get('style') or {}
        col = mix(self.req, s.get('stroke') or 'var:text', o['_mult'], self.under(o)) or '000000'
        x0, y0, x1, y1 = o['x'], o['y'], o['x'] + o['w'], o['y'] + o['h']
        left, top = min(x0, x1), min(y0, y1)
        W, H = U(abs(o['w'])), U(abs(o['h']))
        ends = f'<hc:startPt x="{U(x0 - left)}" y="{U(y0 - top)}"/><hc:endPt x="{U(x1 - left)}" y="{U(y1 - top)}"/>'
        body = (geo(W, H, float(o.get('rot') or 0)) + line_shape(col, float(s.get('strokeWidth') or 3), bool(s.get('dash')))
                + NO_SHADOW + ends)
        self.out.append(self.open('line', extra=' isReverseHV="0"') + body + pos(left, top, W, H) + '<hp:shapeComment/></hp:line>')

    def pic(self, data: bytes, ext: str, box: tuple, rot: float = 0, wrap: str = 'IN_FRONT_OF_TEXT') -> None:
        """그림 한 장을 BinData 에 넣고 쪽 위 (x, y, w, h) 자리에 놓는다."""
        from PIL import Image
        x, y, w, h = box
        img = Image.open(io.BytesIO(data))
        name = 'BIN%04d' % (len(self.w.images) + 1)
        self.w.images.append((name, data, ext))
        W, H, dw, dh = U(w), U(h), U(img.width), U(img.height)
        body = (geo(W, H, rot) + f'<hp:imgRect>{corners(W, H)}</hp:imgRect>'
                f'<hp:imgClip left="0" right="{dw}" top="0" bottom="{dh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>'
                f'<hp:imgDim dimwidth="{dw}" dimheight="{dh}"/>'
                f'<hc:img binaryItemIDRef="{name}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>')
        self.out.append(self.open('pic', wrap, ' reverse="0"') + body + pos(x, y, W, H) + '<hp:shapeComment/></hp:pic>')

    def image(self, o: dict, info: dict | None = None, wrap: str = 'IN_FRONT_OF_TEXT') -> None:
        """그림 객체: 맞춤·자르기는 미리 잘라 넣고, 둥근 모서리·불투명도는 그림 자체에 굽는다. 테두리는 위에 빈 네모로."""
        info = info or load_image(self.req, o.get('src') or '')
        if not info:
            return
        s = o.get('style') or {}
        plan = image_plan(o, info)
        data, ext = cropped_bytes(info, plan['crop'])
        if s.get('radius') or o['_mult'] < 0.999:
            frame = (-plan['dx'], -plan['dy'], o['w'] - plan['dx'], o['h'] - plan['dy'])  # 둥근 모서리는 그림이 아니라 틀에
            data, ext = bake(data, float(s.get('radius') or 0), o['_mult'], frame, plan['dw']), 'png'
        rot = float(o.get('rot') or 0)
        self.pic(data, ext, (o['x'] + plan['dx'], o['y'] + plan['dy'], plan['dw'], plan['dh']), rot, wrap)
        if s.get('stroke') and s.get('strokeWidth'):
            frame = {'type': 'shape', 'shape': 'rect', 'x': o['x'], 'y': o['y'], 'w': o['w'], 'h': o['h'], 'rot': rot,
                     '_mult': o['_mult'], 'style': {'stroke': s['stroke'], 'strokeWidth': s['strokeWidth'], 'radius': s.get('radius')}}
            self.box(frame)

    def html(self, o: dict) -> None:
        """html 객체: 서버가 찍은 그림(shots)이 있으면 그림, 없으면 안의 글만 글상자로."""
        data = shot_bytes(self.req, self.sid, o['id'])
        if data:
            from PIL import Image
            img = Image.open(io.BytesIO(data))
            img.load()
            info = {'bytes': data, 'ext': 'png', 'w': img.width, 'h': img.height, 'img': img}
            self.image({**o, 'fit': 'fill', 'crop': None, 'style': {}}, info)
            return
        self.req.warn('HTML 묶음은 그림으로 바꾸지 못해 안의 글만 글상자로 넣었습니다(서버에 Playwright가 있으면 그림으로 나갑니다)')
        txt = html_text(o.get('html') or '').replace('&', '&amp;').replace('<', '&lt;')
        color = '#FFFFFF' if self.dark else 'var:text'
        self.box({**o, 'type': 'text', 'text': txt, 'style': {'size': 20, 'color': color}})

    def table(self, o: dict) -> None:
        """표: 칸 짜기는 export_hwpx 의 Writer.cell 을 그대로 쓰고, 표 자리만 쪽 기준 절대 위치로."""
        rows, colw, rowh = table_cells(o)
        if not rows or not colw:
            return
        known = sum(h for h in rowh if h)
        free = [i for i, h in enumerate(rowh) if not h]
        each = max(24.0, (o['h'] - known) / len(free)) if free else 0
        heights = [h if h else each for h in rowh]
        pad = (o.get('style') or {}).get('padding')
        mw = U(8 if pad is None else pad)
        w = self.w
        w.shade = None
        trs = ''.join('<hp:tr>' + ''.join(w.cell(o, r, c, cell, colw, heights, mw) for c, cell in enumerate(row[:len(colw)])
                                          if cell and not cell.get('hidden')) + '</hp:tr>' for r, row in enumerate(rows))
        W, H = U(sum(colw)), U(sum(heights))
        head = self.open('tbl', kind='TABLE', extra=f' pageBreak="CELL" repeatHeader="0" rowCnt="{len(rows)}" '
                         f'colCnt="{len(colw)}" cellSpacing="0" borderFillIDRef="2" noAdjust="0"')
        self.out.append(head + pos(o['x'], o['y'], W, H) + '<hp:inMargin left="510" right="510" top="141" bottom="141"/>'
                        + trs + '</hp:tbl>')


def bake(data: bytes, radius: float, mult: float, frame: tuple, shown_w: float) -> bytes:
    """그림에 둥근 모서리(바깥은 투명)와 불투명도를 미리 입혀 PNG 로. 한글 그림 개체는 둘 다 따로 받지 않는다.
    frame = 둥근 모서리를 씌울 틀(그림 왼쪽 위 기준 px). 「안에 맞춤」이면 틀이 그림보다 커서 모서리가 덜 깎인다(편집기와 같음)."""
    from PIL import Image, ImageChops, ImageDraw
    img = Image.open(io.BytesIO(data)).convert('RGBA')
    mask = Image.new('L', img.size, int(round(255 * max(0.0, min(1.0, mult)))))
    if radius > 0:
        k = img.width / max(1.0, shown_w)  # 쪽 px → 그림 px
        x0, y0, x1, y1 = (v * k for v in frame)
        shape = Image.new('L', img.size, 0)
        ImageDraw.Draw(shape).rounded_rectangle((x0, y0, x1 - 1, y1 - 1), radius=radius * k, fill=255)
        mask = ImageChops.multiply(mask, shape)
    img.putalpha(ImageChops.multiply(img.getchannel('A'), mask))
    buf = io.BytesIO()
    img.save(buf, 'PNG')
    return buf.getvalue()


def slide_para(w: hx.Writer, sd: dict, idx: int, head: str) -> str:
    """장 하나 = 문단 하나(둘째 장부터 쪽 나눔). 개체는 모두 이 문단에 붙고 자리는 쪽 기준이다."""
    sl = Slide(w, sd)
    sl.background(sd)
    for o in place(sd.get('objects') or []):
        sl.add(o)
    if sd.get('notes'):
        w.req.warn('발표자 메모는 쪽 모양에 보이지 않으므로 한글 파일에 넣지 않았습니다')
    tiny = w.hdr.char({**base_style(w.req, {}), 'size': 2})
    run = f'<hp:run charPrIDRef="{tiny}">{head}{"".join(sl.out)}<hp:t/></hp:run>'
    return w.p(run, w.hdr.para('LEFT', 1.0), brk=idx > 0)


def build(req: Req, out: Path) -> None:
    """export_hwpx.build 와 같은 틀·묶기에, 본문만 「장 = 쪽, 개체 = 제자리」로 짠다."""
    files = {str(p.relative_to(hx.BASE)).replace('\\', '/'): p.read_bytes() for p in hx.BASE.rglob('*') if p.is_file()}
    hdr = hx.Header(files['Contents/header.xml'])
    w = hx.Writer(req, hdr)
    root, sec, ctrl = hx.sec_pr(files['Contents/section0.xml'].decode('utf-8'), req)
    sec = re.sub(r'<hp:margin [^>]*/>', ZERO_MARGIN, sec, count=1)
    body = ''.join(slide_para(w, sd, i, sec + ctrl if i == 0 else '') for i, sd in enumerate(req.doc.get('slides') or []))
    files['Contents/section0.xml'] = f"<?xml version='1.0' encoding='UTF-8'?>\n{root}{body}</hs:sec>".encode()
    for bs in hdr.root.iter('{%s}breakSetting' % hx.NS_H):  # 한글도 편집기처럼 한글 어절 단위로 줄을 바꾸게
        bs.set('breakNonLatinWord', 'KEEP_WORD')
    files['Contents/header.xml'] = hdr.dump()
    files['Preview/PrvText.txt'] = (req.doc.get('title') or '').encode('utf-8')
    hx.add_images(files, w, req.doc.get('title') or '')
    hx.pack(files, out)
