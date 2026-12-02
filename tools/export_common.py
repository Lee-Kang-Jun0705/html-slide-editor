"""내보내기 공통 도구: 요청 읽기, 테마 색·글꼴 풀기, 글 HTML 쪼개기, 그림 풀기·맞춤 계산, 표·묶음 펼치기.

pptx·docx·hwpx 내보내기 스크립트가 함께 쓴다. 맥·윈도우 어디서나 python 표준 라이브러리와
pillow 만으로 돌고, svg 그림은 PyMuPDF(fitz)가 있을 때만 그림으로 바꾼다.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import sys
import urllib.parse
from html.parser import HTMLParser

NAMED = {'black': '000000', 'white': 'FFFFFF', 'red': 'FF0000', 'green': '008000', 'blue': '0000FF', 'yellow': 'FFFF00',
         'orange': 'FFA500', 'gray': '808080', 'grey': '808080', 'purple': '800080', 'navy': '000080'}
FONT_DEFAULT = 'Pretendard'


class Req:
    """stdin 으로 받은 요청: doc(문서 JSON), shots(html 객체 그림), warnings(보낼 경고)."""

    def __init__(self, data: dict):
        self.doc = data['doc']
        self.shots = data.get('shots') or {}
        self.svgs = data.get('svgs') or {}  # foreignObject svg 를 서버가 브라우저로 그려 보낸 PNG {주소 sha1: dataURL}
        self.svg_blank = 0  # 그리지 못해 빈 그림이 된 foreignObject svg 개수
        self.opts = data.get('opts') or {}
        self.warnings: list[str] = []
        t = self.doc.get('theme') or {}
        self.colors = t.get('colors') or {}
        self.fonts = t.get('fonts') or {}
        self.size = self.doc.get('size') or {'w': 1280, 'h': 720}
        self.assets = self.doc.get('assets') or {}
        self._seen_warn: set[str] = set()
        self._img_cache: dict[str, dict | None] = {}

    def warn(self, msg: str) -> None:
        if msg not in self._seen_warn:
            self._seen_warn.add(msg)
            self.warnings.append(msg)

    # ---- 색·글꼴 ----
    def color(self, v) -> tuple[str | None, float]:
        """색 값 → ('RRGGBB' 또는 None, 투명도 0~1). 'var:이름'은 테마 색으로 푼다."""
        if not v or not isinstance(v, str):
            return None, 1.0
        v = v.strip()
        if v.startswith('var:'):
            return self.color(self.colors.get(v[4:]))
        low = v.lower()
        if low in ('transparent', 'none'):
            return None, 1.0
        if low in NAMED:
            return NAMED[low], 1.0
        m = re.fullmatch(r'#([0-9a-f]{3,8})', low)
        if m:
            h = m.group(1)
            if len(h) in (3, 4):
                h = ''.join(c * 2 for c in h)
            a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
            return h[:6].upper(), a
        m = re.fullmatch(r'rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)', low)
        if m:
            r, g, b = (max(0, min(255, round(float(x)))) for x in m.groups()[:3])
            a = m.group(4)
            alpha = (float(a[:-1]) / 100 if a.endswith('%') else float(a)) if a else 1.0
            return f'{r:02X}{g:02X}{b:02X}', alpha
        return None, 1.0

    def solid(self, v, under: str | None = None) -> str | None:
        """색 값을 단색 'RRGGBB' 로. 투명도가 있으면 바탕색(없으면 흰색)과 섞는다. 워드·한글 음영은 투명도를 못 쓴다."""
        hexcol, alpha = self.color(v)
        if not hexcol or alpha <= 0.02:
            return None
        if alpha >= 0.98:
            return hexcol
        base = under or 'FFFFFF'
        mix = (round(int(hexcol[i:i + 2], 16) * alpha + int(base[i:i + 2], 16) * (1 - alpha)) for i in (0, 2, 4))
        return ''.join(f'{c:02X}' for c in mix)

    def font(self, v) -> str:
        if not v:
            v = 'var:body'
        if v.startswith('var:'):
            return self.fonts.get(v[4:]) or FONT_DEFAULT
        return str(v).strip("'\" ") or FONT_DEFAULT


def read_request() -> Req:
    raw = sys.stdin.buffer.read().decode('utf-8')
    return Req(json.loads(raw))


def finish(req: Req, extra: dict | None = None) -> None:
    """결과를 stdout 한 줄 JSON 으로 알린다(서버가 읽는다)."""
    out = {'warnings': req.warnings + ([f'그라데이션 바탕 그림 {req.svg_blank}개를 그리지 못해 투명으로 들어갔습니다(브라우저로 그리는 Playwright 가 있는 컴퓨터에서 내보내면 그려집니다)'] if req.svg_blank else [])}
    out.update(extra or {})
    sys.stdout.write(json.dumps(out, ensure_ascii=False))


def px_pt(px: float) -> float:
    return px * 0.75


# ---- 글 HTML 쪼개기 ----
INLINE_BLOCK = ('b', 'strong', 'i', 'em', 'u', 's', 'sub', 'sup', 'font', 'span', 'a', 'div', 'p', 'ul', 'ol', 'li')


class _Parser(HTMLParser):
    """편집기 글 HTML(b i u s br div p span ul ol li sub sup a)을 문단·조각으로 나눈다."""
    BLOCK = {'div', 'p', 'li', 'ul', 'ol'}

    def __init__(self, req: Req, base: dict, pre: bool):
        super().__init__(convert_charrefs=True)
        self.req, self.base, self.pre = req, base, pre
        self.paras: list[dict] = []
        self.cur: dict | None = None
        self.stack: list[dict] = [dict(base)]      # 글자 서식 쌓기
        self.pstack: list[dict] = [{}]             # 문단 서식 쌓기(맞춤·줄 간격)
        self.tags: list[str] = []                  # 열린 태그 이름(짝 맞추기)
        self.lists: list[list] = []                # [종류, 번호]

    def _para(self) -> dict:
        if self.cur is None:
            self.cur = {'runs': [], 'align': self.pstack[-1].get('align'), 'lh': self.pstack[-1].get('lh'), 'list': None}
        return self.cur

    def _end_para(self) -> None:
        p = self.cur
        self.cur = None
        if p is None:
            return
        runs = p['runs']
        while runs and runs[-1].get('br'):
            runs.pop()
        if runs:
            self.paras.append(p)

    def _style(self, tag: str, attrs: dict) -> tuple[dict, dict]:
        s, ps = dict(self.stack[-1]), dict(self.pstack[-1])
        flag = {'b': 'bold', 'strong': 'bold', 'i': 'italic', 'em': 'italic', 'u': 'underline', 's': 'strike', 'sub': 'sub', 'sup': 'sup'}.get(tag)
        if flag:
            s[flag] = True
        elif tag == 'font' and attrs.get('color'):
            s['color'], s['alpha'] = self.req.color(attrs['color'])
        for d in (attrs.get('style') or '').split(';'):
            if ':' in d:
                k, v = d.split(':', 1)
                self._css(k.strip().lower(), v.strip(), s, ps)
        return s, ps

    def _css(self, k: str, v: str, s: dict, ps: dict) -> None:
        if k == 'color' and v.lower() == 'transparent':
            s['alpha'] = 0.0  # 자리만 차지하는 숨김 글자: 색은 두고 투명도만 0
        elif k == 'color':
            s['color'], s['alpha'] = self.req.color(v)
        elif k == 'font-size':
            m = re.fullmatch(r'([\d.]+)(px|pt|em|%)', v)
            if m:
                n, u = float(m.group(1)), m.group(2)
                s['size'] = n if u == 'px' else n * 4 / 3 if u == 'pt' else s['size'] * n if u == 'em' else s['size'] * n / 100
        elif k == 'font-weight':
            s['bold'] = v in ('bold', 'bolder') or (v.isdigit() and int(v) >= 600)
        elif k == 'font-style':
            s['italic'] = v in ('italic', 'oblique')
        elif k == 'text-decoration':
            s['underline'] = s['underline'] or 'underline' in v
            s['strike'] = s['strike'] or 'line-through' in v
        elif k == 'font-family':
            s['font'] = v.split(',')[0].strip("'\" ") or s['font']
        elif k == 'text-align' and v in ('left', 'right', 'center', 'justify'):
            ps['align'] = v
        elif k == 'line-height':
            ps['lh'] = _line_height(v, s['size'])
        elif k == 'letter-spacing':
            m = re.fullmatch(r'([\d.-]+)em', v)
            if m:
                s['spacing'] = float(m.group(1))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'br':
            self._para()['runs'].append({'br': True})
            return
        if tag in self.BLOCK:
            self._end_para()
        s, ps = self._style(tag, a)
        if tag not in INLINE_BLOCK:       # 모르는 태그는 서식 없이 안의 글만 살린다
            s, ps = self.stack[-1], self.pstack[-1]
        self.stack.append(s); self.pstack.append(ps); self.tags.append(tag)
        if tag in ('ul', 'ol'):
            self.lists.append([tag, 0])
        elif tag == 'li':
            kind = self.lists[-1] if self.lists else ['ul', 0]
            kind[1] += 1
            self._para()['list'] = {'kind': kind[0], 'n': kind[1], 'level': max(0, len(self.lists) - 1)}

    def handle_endtag(self, tag):
        if tag not in self.tags:
            return
        while self.tags:                  # 짝이 안 맞는 태그는 건너뛰며 닫는다
            t = self.tags.pop(); self.stack.pop(); self.pstack.pop()
            if t in self.BLOCK:
                self._end_para()
            if t in ('ul', 'ol') and self.lists:
                self.lists.pop()
            if t == tag:
                break

    def handle_data(self, data):
        if not self.pre:
            data = re.sub(r'\s+', ' ', data)
            if not data.strip() and self.cur is None:
                return
        parts = data.split('\n') if self.pre else [data]
        for i, part in enumerate(parts):
            if i:
                self._para()['runs'].append({'br': True})
            if part:
                r = dict(self.stack[-1]); r['text'] = part
                self._para()['runs'].append(r)

    def close(self):
        super().close()
        self._end_para()


def _line_height(v: str, size: float):
    try:
        if re.fullmatch(r'[\d.]+', v):
            return float(v)
        if v.endswith('%'):
            return float(v[:-1]) / 100
        if v.endswith('px'):
            return float(v[:-2]) / size
    except ValueError:
        pass
    return None


def _clear(paras: list[dict], clear: str) -> list[dict]:
    """보이지 않는 글자(투명도 0) 정리. clear 가 'drop' 이면 빼고, 색('RRGGBB')이면 그 바탕색으로 칠해 자리를 지킨다."""
    for p in paras:
        runs = []
        for r in p['runs']:
            if r.get('br') or r.get('alpha', 1.0) > 0.02:
                runs.append(r)
            elif clear != 'drop':
                runs.append({**r, 'color': clear, 'alpha': 1.0})
        p['runs'] = runs
    return [p for p in paras if p['runs']]


def parse_text(req: Req, html: str, base: dict, pre: bool = True, clear: str | None = None) -> list[dict]:
    """글 HTML → 문단 목록. 각 문단 {runs:[{text,size,bold,…}|{br}], align, lh, list}. 글자 서식은 base 위에 덮어 풀어 둔다.
    clear: 숨김 글자(투명 색) 처리. None 이면 투명도 0 으로 두고, 'drop'·바탕색이면 _clear 대로 정리한다."""
    p = _Parser(req, base, pre)
    p.feed(str(html or ''))
    p.close()
    if not pre:
        for para in p.paras:
            rs = para['runs']
            if rs and rs[0].get('text'):
                rs[0]['text'] = rs[0]['text'].lstrip()
            if rs and rs[-1].get('text'):
                rs[-1]['text'] = rs[-1]['text'].rstrip()
    return _clear(p.paras, clear) if clear else p.paras


def plain_text(html: str, pre: bool = True) -> str:
    """글 HTML → 순수 글(문단은 줄바꿈으로). 시험에서 글 일치율을 잴 때도 쓴다."""
    base = {'size': 24, 'bold': False, 'italic': False, 'underline': False, 'strike': False, 'color': None, 'alpha': 1.0, 'font': 'x'}
    out = []
    for p in parse_text(Req({'doc': {}}), html, base, pre):
        out.append(''.join('\n' if r.get('br') else r['text'] for r in p['runs']))
    return '\n'.join(out)


def base_style(req: Req, o: dict, default_size: int = 24) -> dict:
    """객체 style 에서 글 기본 서식을 푼다(렌더러 기본값과 같게)."""
    s = o.get('style') or {}
    col, alpha = req.color(s.get('color') or 'var:text')
    return {
        'size': float(s.get('size') or default_size), 'bold': bool(s.get('weight') and int(s['weight']) >= 600),
        'italic': bool(s.get('italic')), 'underline': bool(s.get('underline')), 'strike': False,
        'color': col, 'alpha': alpha, 'font': req.font(s.get('font') or 'var:body'),
        'spacing': float(s.get('letterSpacing') or 0), 'sub': False, 'sup': False,
    }


class _TextOnly(HTMLParser):
    SKIP = ('script', 'style', 'head', 'title')
    LINE = ('br', 'p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'button')

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []; self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag in self.LINE:
            self.out.append('\n')

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        elif tag in self.LINE:
            self.out.append('\n')

    def handle_data(self, d):
        if not self.skip:
            self.out.append(d)


def html_text(html: str) -> str:
    """html 객체 안의 보이는 글만 뽑는다(스크립트·스타일 제외). 줄마다 정리."""
    p = _TextOnly(); p.feed(html or '')
    lines = [re.sub(r'\s+', ' ', x).strip() for x in ''.join(p.out).split('\n')]
    return '\n'.join(x for x in lines if x)


# ---- 그림 ----
def _data_bytes(url: str) -> tuple[bytes, str] | None:
    # 매개변수(;charset=utf-8 등)가 붙은 data 주소도 받는다
    m = re.match(r'data:([\w/+.-]+)(?:;(?!base64[;,])[\w.+-]+=[^;,]*)*(;base64)?,(.*)', url, re.S)
    if not m:
        return None
    mime, b64, body = m.groups()
    try:
        raw = base64.b64decode(body) if b64 else urllib.parse.unquote_to_bytes(body)
    except ValueError:
        return None
    return raw, mime


def load_image(req: Req, src: str) -> dict | None:
    """그림 자료 풀기 → {bytes, ext, w, h, img(PIL)}. 못 풀면 None 과 경고."""
    if src not in req._img_cache:
        req._img_cache[src] = _load_image(req, src)
    return req._img_cache[src]


def _load_image(req: Req, src: str) -> dict | None:
    from PIL import Image
    url = req.assets.get(src[6:]) if src.startswith('asset:') else src
    got = _data_bytes(url or '')
    if not got:
        req.warn('인터넷 주소로 건 그림은 넣지 못했습니다(그림을 파일로 넣으면 내보내집니다)' if url and url.startswith('http') else '그림 자료를 찾지 못한 그림이 있습니다')
        return None
    raw, mime = got
    try:
        if 'svg' in mime:
            raw, mime = _svg_png(req, url, raw), 'image/png'
        img = Image.open(io.BytesIO(raw)); img.load()
    except Exception as e:  # 깨진 그림 하나 때문에 전체가 멈추지 않게
        req.warn(f'그림 하나를 읽지 못했습니다({str(e)[:40]})')
        return None
    ext = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg'}.get(mime)
    if ext is None or img.format not in ('PNG', 'JPEG'):
        buf = io.BytesIO(); img.convert('RGBA').save(buf, 'PNG'); raw, ext = buf.getvalue(), 'png'
    return {'bytes': raw, 'ext': ext, 'w': img.width, 'h': img.height, 'img': img}


def _svg_png(req: Req, url: str, raw: bytes) -> bytes:
    """svg → PNG. foreignObject(그라데이션 바탕 등)는 fitz 가 못 그리므로 서버가 브라우저로 그려 보낸 PNG 를 쓴다."""
    pre = _data_bytes(req.svgs.get(hashlib.sha1(url.encode('utf-8')).hexdigest()) or '')
    if pre:
        return pre[0]
    if re.search(rb'foreignobject', raw, re.I):
        req.svg_blank += 1
    return _svg_to_png(raw)


def _svg_to_png(raw: bytes) -> bytes:
    import fitz  # PyMuPDF: 없으면 ImportError → 위에서 경고로 바뀐다
    fitz.set_messages(fd=2)  # MuPDF 메시지를 표준오류로(표준출력은 서버가 읽는 결과 JSON 자리)
    doc = fitz.open(stream=raw, filetype='svg')
    return doc[0].get_pixmap(matrix=fitz.Matrix(2, 2), alpha=True).tobytes('png')


def image_plan(o: dict, info: dict) -> dict:
    """그림 객체의 맞춤(fit)·자르기(crop)를 풀어 상자 안 그림 위치·크기(px)와 원본 자르기 비율을 돌려준다."""
    w, h = float(o['w']), float(o['h'])
    c = o.get('crop') or {}
    cl, ct, cr, cb = (float(c.get(k) or 0) for k in ('l', 't', 'r', 'b'))
    full = {'dx': 0, 'dy': 0, 'dw': w, 'dh': h}
    if cl or ct or cr or cb:
        return {**full, 'crop': (cl, ct, cr, cb)}
    fit = o.get('fit') or 'cover'
    sa, ba = info['w'] / info['h'], (w / h if h else 1)
    if fit == 'fill':
        return {**full, 'crop': (0, 0, 0, 0)}
    if fit == 'contain':
        dw, dh = (w, w / sa) if sa > ba else (h * sa, h)
        return {'dx': (w - dw) / 2, 'dy': (h - dh) / 2, 'dw': dw, 'dh': dh, 'crop': (0, 0, 0, 0)}
    if sa > ba:  # 원본이 더 넓음: 양옆을 자른다
        m = (1 - ba / sa) / 2
        return {**full, 'crop': (m, 0, m, 0)}
    m = (1 - sa / ba) / 2
    return {**full, 'crop': (0, m, 0, m)}


def cropped_bytes(info: dict, crop: tuple, max_px: int = 2400) -> tuple[bytes, str]:
    """워드·한글처럼 자르기 속성이 약한 곳용: 미리 잘라 새 그림 바이트를 만든다."""
    img = info['img']
    l, t, r, b = crop
    if l or t or r or b:
        img = img.crop((round(img.width * l), round(img.height * t), round(img.width * (1 - r)), round(img.height * (1 - b))))
    if max(img.size) > max_px:
        k = max_px / max(img.size)
        img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))))
    buf = io.BytesIO()
    if info['ext'] == 'jpg' and img.mode in ('RGB', 'L'):
        img.convert('RGB').save(buf, 'JPEG', quality=90)
        return buf.getvalue(), 'jpg'
    img.convert('RGBA').save(buf, 'PNG')
    return buf.getvalue(), 'png'


def shot_bytes(req: Req, slide_id: str, obj_id: str) -> bytes | None:
    """html 객체를 찍은 그림(PNG dataURL 또는 base64)을 바이트로."""
    v = (req.shots.get(slide_id) or {}).get(obj_id)
    if not v:
        return None
    got = _data_bytes(v) if v.startswith('data:') else None
    if got:
        return got[0]
    try:
        return base64.b64decode(v)
    except ValueError:
        return None


# ---- 표 ----
def table_cells(o: dict) -> tuple[list[list[dict]], list[float], list[float | None]]:
    """표 객체 → (행 목록, 열 너비 px, 행 높이 px|None). 열 너비는 비율을 객체 폭에 맞춰 푼다."""
    tb = o.get('table') or {}
    rows = tb.get('rows') or []
    ncol = max((len(r) for r in rows), default=0)
    ratio = (list(tb.get('colW') or []) + [1] * ncol)[:ncol]
    tot = sum(ratio) or 1
    colw = [float(o['w']) * x / tot for x in ratio]
    rh = list(tb.get('rowH') or [])
    rowh = [(float(rh[i]) if i < len(rh) and rh[i] else None) for i in range(len(rows))]
    return rows, colw, rowh


def cell_style(o: dict, r: int, cell: dict) -> dict:
    """셀 하나의 모양: 렌더러와 같은 규칙(머리글 줄·객체 기본값·셀 값 순서)."""
    s, cs = o.get('style') or {}, cell.get('style') or {}
    head = r == 0 and bool(s.get('headerFill'))
    return {
        'fill': cs.get('fill') or (s.get('headerFill') if head else None),
        'color': cs.get('color') or (s.get('headerColor') if head and s.get('headerColor') else None) or s.get('color') or 'var:text',
        'bold': bool(cs.get('weight') and int(cs['weight']) >= 600) or (head and not cs.get('weight')),
        'size': cs.get('size') or s.get('size') or 20,
        'align': cs.get('align') or s.get('align') or 'left',
        'valign': cs.get('valign') or 'middle',
    }


# ---- 객체 펼치기(워드·한글용) ----
def flatten(objs: list[dict], ox: float = 0, oy: float = 0) -> list[dict]:
    """묶음을 풀어 절대 좌표 객체 목록으로. 숨김 객체는 뺀다. 원본은 고치지 않는다."""
    out = []
    for o in objs or []:
        if o.get('hidden'):
            continue
        if o.get('type') == 'group':
            out += flatten(o.get('children') or [], ox + float(o['x']), oy + float(o['y']))
        else:
            c = dict(o); c['x'] = float(o['x']) + ox; c['y'] = float(o['y']) + oy
            out.append(c)
    return out


def reading_order(objs: list[dict]) -> list[dict]:
    """위→아래, 같은 줄이면 왼→오른 순서. 세로로 많이 겹치면 같은 줄로 본다."""
    rows: list[list[dict]] = []
    for o in sorted(objs, key=lambda o: (o['y'], o['x'])):
        for row in rows:
            top = max(x['y'] for x in row); bot = min(x['y'] + x['h'] for x in row)
            ov = min(bot, o['y'] + o['h']) - max(top, o['y'])
            if ov > 0.5 * min(o['h'], min(x['h'] for x in row)):
                row.append(o); break
        else:
            rows.append([o])
    return [o for row in rows for o in sorted(row, key=lambda o: o['x'])]


def luminance(hexcol: str | None) -> float:
    if not hexcol:
        return 1.0
    r, g, b = (int(hexcol[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def need_msg(pkg: str) -> str:
    return f'파이썬 꾸러미 {pkg}가 없습니다. 터미널에서 「pip install -r tools/requirements.txt」를 실행해 주세요.'

def group_rows(objs: list[dict]) -> list[list[dict]]:
    """위→아래로 줄을 만든다. 세로로 절반 넘게 겹치면 같은 줄이다. 줄 안은 왼→오른."""
    rows: list[list[dict]] = []
    for o in sorted(objs, key=lambda o: (o['y'], o['x'])):
        for row in rows:
            top = max(x['y'] for x in row); bot = min(x['y'] + x['h'] for x in row)
            ov = min(bot, o['y'] + o['h']) - max(top, o['y'])
            if ov > 0.5 * min(o['h'], min(x['h'] for x in row)):
                row.append(o); break
        else:
            rows.append([o])
    return [sorted(r, key=lambda o: o['x']) for r in rows]

def pick_title(objs: list[dict]) -> dict | None:
    """장에서 글자가 가장 큰 글 객체(같으면 위쪽)를 제목으로 한다."""
    best, bs = None, 0.0
    for o in objs:
        if o['type'] == 'text' and (o.get('text') or '').strip():
            size = float((o.get('style') or {}).get('size') or 24)
            if size > bs or (size == bs and best and o['y'] < best['y']):
                best, bs = o, size
    return best

def light_text(sd: dict, req: Req) -> bool:
    """장에 거의 흰 글자(밝기 0.8 이상) 객체가 있는지."""
    for o in flatten(sd.get('objects') or []):
        col, _ = req.color((o.get('style') or {}).get('color'))
        if col and luminance(col) > 0.8:
            return True
    return False
