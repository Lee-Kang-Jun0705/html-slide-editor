#!/usr/bin/env python3
"""편집기 문서(JSON) → 한글(.hwpx). 장 하나가 가로 쪽 한 장이 된다(쪽 크기 = 장 크기).

stdin 으로 {doc, shots?, opts?} JSON 을 받아 --out 경로에 쓰고, stdout 에 {"warnings":[...]} 를 낸다.
틀(헤더·설정 등)은 tools/hwpx_base/ 에 들어 있어 윈도우에서도 ~/.claude 없이 돈다. 글자·문단·테두리 모양은
header.xml 에 필요한 만큼만 새 번호로 더하고, 본문(section0.xml)은 문자열로 짠다.
도형·선처럼 글이 없는 장식은 옮기지 않는다. 같은 줄 객체는 테두리 없는 표 칸으로 나란히 둔다.
"""
from __future__ import annotations

import argparse
import copy
import io
import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_common import (Req, base_style, cell_style, cropped_bytes, finish, flatten, group_rows, html_text,  # noqa: E402
                           image_plan, light_text, load_image, luminance, need_msg, parse_text, pick_title, read_request,
                           shot_bytes, table_cells)

try:
    from lxml import etree
except ImportError as e:  # 윈도우 등에서 꾸러미가 없을 때 안내
    sys.stderr.write(need_msg('lxml') + f' ({e})\n')
    sys.exit(3)

BASE = Path(__file__).resolve().parent / 'hwpx_base'
HU = 75            # 1px = 75 HWPUNIT (1/7200 인치, 1px = 1/96 인치)
MARGIN_PX = 48     # 쪽 좌우 여백(px)
NS_H = 'http://www.hancom.co.kr/hwpml/2011/head'
NS_C = 'http://www.hancom.co.kr/hwpml/2011/core'
LINE_MM = (0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1.0)  # 한글이 받는 선 굵기(mm)
ALIGN = {'left': 'LEFT', 'center': 'CENTER', 'right': 'RIGHT', 'justify': 'JUSTIFY'}
VALIGN = {'top': 'TOP', 'middle': 'CENTER', 'bottom': 'BOTTOM'}


def H(tag: str) -> str:
    return '{%s}%s' % (NS_H, tag)


def local(el) -> str:
    return etree.QName(el).localname


def hexc(c: str | None, default: str = '000000') -> str:
    return '#' + (c or default)


# ---- header.xml: 글꼴·글자·테두리·문단 모양을 필요한 만큼 더한다 ----
class Header:
    def __init__(self, raw: bytes):
        self.root = etree.fromstring(raw)
        rl = self.root.find(H('refList'))
        self.fonts, self.borders = rl.find(H('fontfaces')), rl.find(H('borderFills'))
        self.chars, self.paras = rl.find(H('charProperties')), rl.find(H('paraProperties'))
        self.cache: dict = {}

    @staticmethod
    def _next(parent) -> int:
        return max(int(c.get('id')) for c in parent) + 1

    def font(self, face: str) -> int:
        key = ('font', face)
        if key not in self.cache:
            first = self.fonts[0]
            found = [f for f in first if f.get('face') == face]
            if found:
                self.cache[key] = int(found[0].get('id'))
            else:
                new = self._next(first)
                for ff in self.fonts:
                    f = copy.deepcopy(ff[0]); f.set('id', str(new)); f.set('face', face)
                    ff.append(f); ff.set('fontCnt', str(len(ff)))
                self.cache[key] = new
        return self.cache[key]

    def border(self, fill: str | None = None, line: str | None = None, width_px: float = 1.0, rows_only: bool = False) -> int:
        """칸·문단 바탕과 테두리. 아무것도 없으면 틀의 「없음」(2번)."""
        if not fill and not line:
            return 2
        key = ('bf', fill, line, round(width_px, 2), rows_only)
        if key not in self.cache:
            el = copy.deepcopy([b for b in self.borders if b.get('id') == '2'][0])
            el.set('id', str(self._next(self.borders)))
            mm = min(LINE_MM, key=lambda m: abs(m - width_px * 0.2646))
            for side in ('topBorder', 'bottomBorder') if rows_only else ('leftBorder', 'rightBorder', 'topBorder', 'bottomBorder'):
                b = el.find(H(side))
                if line:
                    b.set('type', 'SOLID'); b.set('width', f'{mm} mm'); b.set('color', hexc(line))
            if fill:
                el.find('.//{%s}winBrush' % NS_C).set('faceColor', hexc(fill))
            self.borders.append(el)
            self.cache[key] = int(el.get('id'))
        return self.cache[key]

    def char(self, r: dict) -> int:
        key = ('ch', round(r['size'], 1), bool(r['bold']), bool(r['italic']), bool(r['underline']), bool(r['strike']),
               r.get('color'), r['font'], bool(r.get('sub')), bool(r.get('sup')), round(r.get('spacing') or 0, 3))
        if key not in self.cache:
            el = copy.deepcopy(self.chars[0])
            el.set('id', str(self._next(self.chars)))
            el.set('height', str(int(round(r['size'] * HU)))); el.set('textColor', hexc(r.get('color')))
            fid = str(self.font(r['font']))
            ref, sp = el.find(H('fontRef')), el.find(H('spacing'))
            for k in ref.keys():
                ref.set(k, fid)
            for k in sp.keys():
                sp.set(k, str(int(round((r.get('spacing') or 0) * 100))))
            self._char_flags(el, r)
            self.chars.append(el)
            self.cache[key] = int(el.get('id'))
        return self.cache[key]

    @staticmethod
    def _char_flags(el, r: dict) -> None:
        pos = list(el).index(el.find(H('offset'))) + 1
        for tag in ('italic', 'bold'):  # 한글 파일 순서: offset 다음에 italic, bold
            if r[tag]:
                el.insert(pos, etree.Element(H(tag))); pos += 1
        if r['underline']:
            el.find(H('underline')).set('type', 'BOTTOM')
        if r['strike']:
            el.find(H('strikeout')).set('shape', 'SOLID')
        for flag, tag in (('sup', 'supscript'), ('sub', 'subscript')):
            if r.get(flag):
                el.append(etree.Element(H(tag)))

    def para(self, align: str = 'LEFT', lh: float = 1.3, left: int = 0, indent: int = 0, border: int = 2) -> int:
        key = ('pp', align, round(lh, 2), left, indent, border)
        if key not in self.cache:
            el = copy.deepcopy(self.paras[0])
            el.set('id', str(self._next(self.paras)))
            el.find(H('align')).set('horizontal', align)
            for node in el.iter():
                n = local(node)
                if n == 'lineSpacing':
                    node.set('type', 'PERCENT'); node.set('value', str(int(round(lh * 100))))
                elif n in ('intent', 'left'):
                    node.set('value', str(indent if n == 'intent' else left))
            el.find(H('border')).set('borderFillIDRef', str(border))
            self.paras.append(el)
            self.cache[key] = int(el.get('id'))
        return self.cache[key]

    def dump(self) -> bytes:
        for parent in (self.borders, self.chars, self.paras):
            parent.set('itemCnt', str(len(parent)))
        return etree.tostring(self.root, xml_declaration=True, encoding='UTF-8')


# ---- section0.xml: 문단·표·그림을 문자열로 짠다 ----
class Writer:
    def __init__(self, req: Req, hdr: Header):
        self.req, self.hdr = req, hdr
        self.uid = 1000000000
        self.images: list[tuple[str, bytes, str]] = []  # (BIN 이름, 바이트, 확장자)
        self.shade: str | None = None

    def nid(self) -> int:
        self.uid += 1
        return self.uid

    @staticmethod
    def esc(s: str) -> str:
        return escape(re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', s))

    # -- 문단 --
    def p(self, runs: str, pr: int, *, style: int = 0, brk: bool = False) -> str:
        return (f'<hp:p id="{self.nid()}" paraPrIDRef="{pr}" styleIDRef="{style}" pageBreak="{int(brk)}" columnBreak="0" merged="0">'
                f'{runs}</hp:p>')

    def runs(self, para: dict, base: dict) -> str:
        items = list(para['runs'])
        li = para.get('list')
        if li:  # 글머리는 글자로 앞에 붙인다(번호는 원래 번호 그대로)
            first = next((r for r in items if not r.get('br')), base)
            items.insert(0, {**first, 'text': (f"{li['n']}. " if li['kind'] == 'ol' else '• '), 'bold': False})
        out = []
        for r in items:
            if r.get('br'):
                out.append(f'<hp:run charPrIDRef="{self.hdr.char(base)}"><hp:t><hp:lineBreak/></hp:t></hp:run>')
            else:
                out.append(f'<hp:run charPrIDRef="{self.hdr.char(r)}"><hp:t>{self.esc(r["text"])}</hp:t></hp:run>')
        return ''.join(out)

    def text(self, o: dict, html: str, *, pre=True, heading=False, fill: str | None = None, brk=False) -> str:
        base = base_style(self.req, o)
        s = o.get('style') or {}
        paras = parse_text(self.req, html, base, pre, 'drop') or [{'runs': [], 'align': None, 'lh': None, 'list': None}]
        shade = fill or self.shade
        out = []
        for i, para in enumerate(paras):
            li = para.get('list')
            pr = self.hdr.para(ALIGN.get(para.get('align') or s.get('align') or 'left', 'LEFT'),
                               float(para.get('lh') or s.get('lineHeight') or 1.3),
                               left=(li['level'] + 1) * 22 * HU if li else 0, indent=-20 * HU if li else 0,
                               border=self.hdr.border(shade) if shade else 2)
            runs = self.runs(para, base) or f'<hp:run charPrIDRef="{self.hdr.char(base)}"><hp:t/></hp:run>'
            out.append(self.p(runs, pr, style=2 if heading and i == 0 else 0, brk=brk and i == 0))
        return ''.join(out)

    # -- 그림 --
    def pic_xml(self, data: bytes, ext: str, w: float, h: float) -> str:
        name = 'BIN%04d' % (len(self.images) + 1)
        self.images.append((name, data, ext))
        W, Hh = int(round(w * HU)), int(round(h * HU))
        return (f'<hp:run charPrIDRef="0"><hp:pic reverse="0" id="{self.nid()}" zOrder="0" numberingType="PICTURE" '
                f'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="{self.nid()}">'
                f'<hp:offset x="0" y="0"/><hp:orgSz width="{W}" height="{Hh}"/><hp:curSz width="{W}" height="{Hh}"/>'
                '<hp:flip horizontal="0" vertical="0"/>'
                f'<hp:rotationInfo angle="0" centerX="{W // 2}" centerY="{Hh // 2}" rotateimage="1"/>'
                '<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'
                '<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>'
                f'<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="{W}" y="0"/><hc:pt2 x="{W}" y="{Hh}"/><hc:pt3 x="0" y="{Hh}"/></hp:imgRect>'
                f'<hp:imgClip left="0" right="{W}" top="0" bottom="{Hh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>'
                f'<hp:imgDim dimwidth="{W}" dimheight="{Hh}"/><hc:img binaryItemIDRef="{name}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>'
                f'<hp:effects/><hp:sz width="{W}" widthRelTo="ABSOLUTE" height="{Hh}" heightRelTo="ABSOLUTE" protect="0"/>'
                '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" '
                'horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
                '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment/></hp:pic><hp:t/></hp:run>')

    def image(self, o: dict, maxw: float, info=None) -> str:
        info = info or load_image(self.req, o.get('src') or '')
        if not info:
            return ''
        plan = image_plan(o, info)
        data, ext = cropped_bytes(info, plan['crop'])
        w = min(plan['dw'], maxw)
        h = plan['dh'] * (w / plan['dw'])
        pr = self.hdr.para('LEFT', 1.0, border=self.hdr.border(self.shade) if self.shade else 2)
        return self.p(self.pic_xml(data, ext, w, h), pr)

    def html(self, o: dict, maxw: float, slide_id: str) -> str:
        data = shot_bytes(self.req, slide_id, o['id'])
        if data:
            from PIL import Image
            img = Image.open(io.BytesIO(data)); img.load()
            info = {'bytes': data, 'ext': 'png', 'w': img.width, 'h': img.height, 'img': img}
            return self.image({**o, 'fit': 'fill', 'crop': None, 'style': {}}, maxw, info=info)
        self.req.warn('HTML 묶음은 그림으로 바꾸지 못해 안의 글만 문단으로 넣었습니다(서버에 Playwright가 있으면 그림으로 나갑니다)')
        color = '#FFFFFF' if self.shade else 'var:text'
        return self.text({**o, 'type': 'text', 'style': {'size': 20, 'color': color}}, escape(html_text(o.get('html') or '')))

    # -- 표 --
    def tc(self, bf: int, valign: str, paras: str, addr: tuple, size: tuple, mw: int) -> str:
        r, c, rs, cs = addr
        return (f'<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="{bf}">'
                f'<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="{valign}" linkListIDRef="0" '
                f'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">{paras}</hp:subList>'
                f'<hp:cellAddr colAddr="{c}" rowAddr="{r}"/><hp:cellSpan colSpan="{cs}" rowSpan="{rs}"/>'
                f'<hp:cellSz width="{int(size[0] * HU)}" height="{int(size[1] * HU)}"/>'
                f'<hp:cellMargin left="{mw}" right="{mw}" top="{mw // 2}" bottom="{mw // 2}"/></hp:tc>')

    def cell(self, o: dict, r: int, c: int, cell: dict, widths: list[float], heights: list[float], mw: int) -> str:
        st = cell_style(o, r, cell)
        s = o.get('style') or {}
        fill = self.req.solid(st['fill'], self.shade)
        fill = fill or self.shade
        line, _ = self.req.color(s.get('stroke') or 'var:line')
        sw = s.get('strokeWidth') if s.get('strokeWidth') is not None else 1
        bf = self.hdr.border(fill, line if sw else None, float(sw or 1), s.get('border') == 'rows')
        rs, cs = int(cell.get('rs') or 1), int(cell.get('cs') or 1)
        fake = {'type': 'text', 'style': {'size': st['size'], 'color': st['color'], 'font': s.get('font'),
                                          'weight': 700 if st['bold'] else 0, 'lineHeight': 1.3, 'align': st['align']}}
        old, self.shade = self.shade, fill
        paras = self.text(fake, cell.get('text') or '', pre=False, fill=fill)
        self.shade = old
        return self.tc(bf, VALIGN.get(st['valign'], 'CENTER'), paras, (r, c, rs, cs),
                       (sum(widths[c:c + cs]), sum(heights[r:r + rs])), mw)

    def tbl(self, rows_xml: list[str], ncol: int, w: float, h: float, bf: int = 2) -> str:
        pr = self.hdr.para('LEFT', 1.0)
        return self.p(
            f'<hp:run charPrIDRef="0"><hp:tbl id="{self.nid()}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" '
            f'textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="{len(rows_xml)}" '
            f'colCnt="{ncol}" cellSpacing="0" borderFillIDRef="{bf}" noAdjust="0"><hp:sz width="{int(w * HU)}" widthRelTo="ABSOLUTE" '
            f'height="{int(h * HU)}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" '
            'allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" '
            'vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/>'
            '<hp:inMargin left="510" right="510" top="141" bottom="141"/>'
            + ''.join(f'<hp:tr>{r}</hp:tr>' for r in rows_xml) + '</hp:tbl><hp:t/></hp:run>', pr)

    def table(self, o: dict, maxw: float) -> str:
        rows, colw, rowh = table_cells(o)
        if not rows or not colw:
            return ''
        colw = [w * min(1.0, maxw / sum(colw)) for w in colw]
        known = sum(h for h in rowh if h)
        free = [i for i, h in enumerate(rowh) if not h]
        each = max(24.0, (o['h'] - known) / len(free)) if free else 0
        heights = [h if h else each for h in rowh]
        pad = (o.get('style') or {}).get('padding')
        mw = int((8 if pad is None else pad) * HU)
        out = [''.join(self.cell(o, r, c, cell, colw, heights, mw)
                       for c, cell in enumerate(row[:len(colw)]) if cell and not cell.get('hidden'))
               for r, row in enumerate(rows)]
        return self.tbl(out, len(colw), sum(colw), sum(heights))

    # -- 객체·줄 --
    def emit(self, o: dict, maxw: float, slide_id: str) -> str:
        t, s = o['type'], o.get('style') or {}
        if t == 'table':
            return self.table(o, maxw)
        if t == 'image':
            return self.image(o, maxw)
        if t == 'html':
            return self.html(o, maxw, slide_id)
        if t in ('text', 'shape') and (o.get('text') or '').strip():
            fill = self.req.solid(s.get('fill'), self.shade)
            return self.text(o, o['text'], fill=fill)
        return ''

    def row(self, objs: list[dict], maxw: float, slide_id: str) -> str:
        if len(objs) == 1:
            return self.emit(objs[0], maxw, slide_id)
        k = min(1.0, maxw / (sum(float(o['w']) for o in objs) or 1))
        widths = [float(o['w']) * k for o in objs]
        cells = []
        for i, o in enumerate(objs):
            body = self.emit(o, widths[i], slide_id) or self.p('<hp:run charPrIDRef="0"><hp:t/></hp:run>', self.hdr.para())
            bf = self.hdr.border(self.shade) if self.shade else 2
            cells.append(self.tc(bf, 'TOP', body, (0, i, 1, 1), (widths[i], 24), 0))
        return self.tbl([''.join(cells)], len(objs), sum(widths), 24)


# ---- 문서 ----
def slide_shade(w: Writer, sd: dict) -> None:
    """어두운 장이면 글자가 보이도록 문단 바탕색을 정한다(쪽 전체 배경은 한글이 인쇄하지 않아 쓰지 않는다)."""
    req = w.req
    bg, _ = req.color(sd.get('bg') or 'var:bg')
    w.shade = bg if bg and luminance(bg) < 0.4 else None
    if w.shade:
        req.warn('어두운 바탕 장은 글자가 보이도록 문단마다 바탕색을 넣었습니다(쪽 전체 배경은 넣지 않았습니다)')
    if sd.get('bgImage'):
        info = load_image(req, sd['bgImage'])
        avg = '%02X%02X%02X' % info['img'].convert('RGB').resize((1, 1)).getpixel((0, 0)) if info else None
        if avg and (luminance(avg) < 0.4 or light_text(sd, req)):
            w.shade = avg
        req.warn('장 배경 그림은 한글에 넣지 않았습니다(어두운 그림이면 평균 색을 문단 바탕으로 썼습니다)')


def slide_xml(w: Writer, sd: dict, idx: int) -> str:
    req = w.req
    slide_shade(w, sd)
    objs = flatten(sd.get('objects') or [])
    title = pick_title(objs)
    brk = idx > 0
    if title:
        objs = [o for o in objs if o is not title]
        fill = req.solid((title.get('style') or {}).get('fill'), w.shade)
        out = [w.text(title, title['text'], heading=True, fill=fill, brk=brk)]
    else:
        tiny = w.hdr.char({**base_style(req, {}), 'size': 1})
        out = [w.p(f'<hp:run charPrIDRef="{tiny}"><hp:t/></hp:run>', w.hdr.para(), brk=brk)]
    maxw = req.size['w'] - 2 * MARGIN_PX
    out += [w.row(r, maxw, sd.get('id')) for r in group_rows(objs)]
    if sd.get('notes'):
        n = {'type': 'text', 'style': {'size': 14, 'color': '#666666', 'italic': True}}
        out.append(w.text(n, escape('메모: ' + sd['notes'])))
    return ''.join(out)


def sec_pr(raw: str, req: Req) -> tuple[str, str, str]:
    """틀의 첫 문단에서 root 시작 태그, 쪽 설정(secPr)과 단 설정(ctrl)을 꺼내 쪽 크기를 장 크기로 바꾼다."""
    root = re.search(r'<hs:sec [^>]*>', raw).group(0)
    sec = re.search(r'<hp:secPr .*?</hp:secPr>', raw, re.S).group(0)
    ctrl = re.search(r'<hp:ctrl>.*?</hp:ctrl>', raw, re.S).group(0)
    W, Hh = int(req.size['w'] * HU), int(req.size['h'] * HU)
    land = W >= Hh  # 가로 쪽은 한글이 세로 크기로 적고 landscape=NARROWLY 로 눕힌다
    page = (f'<hp:pagePr landscape="{"NARROWLY" if land else "WIDELY"}" width="{min(W, Hh) if land else W}" '
            f'height="{max(W, Hh) if land else Hh}" gutterType="LEFT_ONLY">')
    sec = re.sub(r'<hp:pagePr [^>]*>', page, sec)
    m = MARGIN_PX * HU
    mg = f'<hp:margin header="4252" footer="4252" gutter="0" left="{m}" right="{m}" top="{int(m * 0.7)}" bottom="{int(m * 0.7)}"/>'
    return root, re.sub(r'<hp:margin [^>]*/>', mg, sec, count=1), ctrl


def pack(files: dict[str, bytes], out: Path) -> None:
    order = ['mimetype', 'version.xml', 'settings.xml', 'Contents/content.hpf', 'Contents/header.xml', 'Contents/section0.xml']
    rest = sorted(k for k in files if k not in order)
    with zipfile.ZipFile(out, 'w') as z:
        for name in order + rest:
            stored = name == 'mimetype'  # mimetype 은 첫 항목, 압축 없이
            z.writestr(name, files[name], compress_type=zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED)


def add_images(files: dict[str, bytes], w: Writer, title: str) -> None:
    hpf = files['Contents/content.hpf'].decode('utf-8').replace('<opf:title/>', f'<opf:title>{escape(title)}</opf:title>')
    items = ''
    for name, data, ext in w.images:
        files[f'BinData/{name}.{ext}'] = data
        items += f'<opf:item id="{name}" href="BinData/{name}.{ext}" media-type="image/{"jpeg" if ext == "jpg" else ext}" isEmbeded="1"/>'
    files['Contents/content.hpf'] = hpf.replace('</opf:manifest>', items + '</opf:manifest>').encode('utf-8')


def build(req: Req, out: Path) -> None:
    if req.opts.get('layout') == 'slide':  # 장 모양 그대로: 개체를 쪽 위 제자리에 놓는다(hwpx_slide.py)
        import hwpx_slide
        hwpx_slide.build(req, out)
        return
    files = {str(p.relative_to(BASE)).replace('\\', '/'): p.read_bytes() for p in BASE.rglob('*') if p.is_file()}
    hdr = Header(files['Contents/header.xml'])
    w = Writer(req, hdr)
    root, sec, ctrl = sec_pr(files['Contents/section0.xml'].decode('utf-8'), req)
    body = ''.join(slide_xml(w, s, i) for i, s in enumerate(req.doc.get('slides') or []))
    head_run = f'<hp:run charPrIDRef="0">{sec}{ctrl}</hp:run>'  # 쪽 설정은 문서 첫 문단의 첫 run 에 둔다
    body = re.sub(r'(<hp:p [^>]*>)', lambda m: m.group(1) + head_run, body, count=1)
    files['Contents/section0.xml'] = f"<?xml version='1.0' encoding='UTF-8'?>\n{root}{body}</hs:sec>".encode('utf-8')
    files['Contents/header.xml'] = hdr.dump()
    files['Preview/PrvText.txt'] = (req.doc.get('title') or '').encode('utf-8')
    add_images(files, w, req.doc.get('title') or '')
    pack(files, out)


def main() -> None:
    ap = argparse.ArgumentParser(description='편집기 문서(JSON, stdin) → .hwpx')
    ap.add_argument('--out', required=True, help='저장할 .hwpx 경로')
    a = ap.parse_args()
    req = read_request()
    build(req, Path(a.out))
    if {req.font('var:heading'), req.font('var:body')} & {'Pretendard', 'Pretendard Variable'}:
        req.warn('글꼴 Pretendard 가 받는 쪽 컴퓨터에 없으면 한글이 다른 글꼴로 바꿔 보여 줄 수 있습니다')
    if req.opts.get('layout') != 'slide':
        req.warn('도형·선·장식 그림은 한글에 옮기지 않았고, 객체는 위→아래·왼→오른 순서로 이어 붙였습니다')
    finish(req)


if __name__ == '__main__':
    main()
