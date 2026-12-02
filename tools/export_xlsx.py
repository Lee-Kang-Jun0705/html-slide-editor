#!/usr/bin/env python3
"""편집기 문서(JSON) → 엑셀(.xlsx). 장 하나가 시트 하나가 된다.

stdin 으로 {doc, shots?, opts?} JSON 을 받아 --out 경로에 쓰고, stdout 에 {"warnings":[...]} 를 낸다.
시트 맨 위에 장 제목을 굵게 두고, 글은 위→아래·왼→오른 읽기 순서로 칸에 넣는다(같은 줄 글은 옆 칸).
표는 엑셀 칸 그대로(병합·채움·테두리·열 너비 비율), 숫자만 있는 칸은 숫자로 넣는다.
그림은 글·표 아래에 원래 비율로, 발표자 메모는 맨 끝 「메모」 줄로 넣는다.
도형·선·장 배경처럼 칸에 담기 어려운 것은 옮기지 않고 경고로 알린다.
"""
from __future__ import annotations

import argparse
import html as htmllib
import io
import math
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_common import (Req, base_style, cell_style, cropped_bytes, finish, flatten, group_rows, html_text,  # noqa: E402
                           image_plan, light_text, load_image, luminance, need_msg, parse_text, pick_title, plain_text,
                           read_request, shot_bytes, table_cells)

try:
    from openpyxl import Workbook
    from openpyxl.cell.rich_text import CellRichText, TextBlock
    from openpyxl.cell.text import InlineFont
    from openpyxl.drawing.image import Image as XlImage
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.properties import PageSetupProperties
except ImportError as e:  # 꾸러미가 없을 때 안내
    sys.stderr.write(need_msg('openpyxl') + f' ({e})\n')
    sys.exit(3)

PX = 0.75           # 1px = 0.75pt
CHAR_PX = 6.5       # 열 너비 1칸(글자 한 개) ≈ 6.5px
LEAD = '=+-@\t\r'    # 이 글자로 시작하면 엑셀이 수식으로 읽을 수 있다
MAX_CELL = 32000    # 한 칸에 들어가는 글자 수 한도(엑셀 32767)
IMG_MAX = (640, 480)  # 그림을 넣는 최대 크기(px)
HALIGN = {'left': 'left', 'center': 'center', 'right': 'right', 'justify': 'justify'}
VALIGN = {'top': 'top', 'middle': 'center', 'bottom': 'bottom'}
NUM = re.compile(r'-?(?:0|[1-9]\d{0,14})(?:\.\d{1,10})?')
NUM_COMMA = re.compile(r'-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,10})?')

# ---- 글 → 칸 ----
def skey(r: dict) -> tuple:
    return (r['size'], r['bold'], r['italic'], r['underline'], r['strike'], r['color'], r['font'], bool(r.get('sub')), bool(r.get('sup')))


def make_font(r: dict, bold: bool = False) -> Font:
    return Font(name=r['font'], size=round(r['size'] * PX * 2) / 2, bold=bool(r['bold']) or bold, italic=bool(r['italic']),
                underline='single' if r['underline'] else None, strike=bool(r['strike']), color=r.get('color'))


def inline_font(r: dict, bold: bool = False) -> InlineFont:
    va = 'subscript' if r.get('sub') else 'superscript' if r.get('sup') else None
    return InlineFont(rFont=r['font'], sz=round(r['size'] * PX * 2) / 2, b=bool(r['bold']) or bold, i=bool(r['italic']),
                      u='single' if r['underline'] else None, strike=bool(r['strike']), color=r.get('color'), vertAlign=va)


def pieces(paras: list[dict], base: dict) -> list[tuple[str, dict]]:
    """문단 목록 → (글, 서식) 조각 목록. 문단 사이는 줄바꿈, 목록은 앞에 기호를 붙인다."""
    out: list[tuple[str, dict]] = []
    for i, p in enumerate(paras):
        runs = p['runs']
        st0 = next((r for r in runs if not r.get('br')), base)
        if i:
            out.append(('\n', st0))
        li = p.get('list')
        if li:
            out.append(('  ' * li['level'] + (f"{li['n']}. " if li['kind'] == 'ol' else '• '), st0))
        for r in runs:
            out.append(('\n', st0) if r.get('br') else (r['text'], r))
    return out


def cut(req: Req, pcs: list[tuple[str, dict]]) -> list[tuple[str, dict]]:
    """한 칸 글자 수 한도를 넘으면 잘라 내고 경고한다."""
    out, n = [], 0
    for t, s in pcs:
        if n + len(t) > MAX_CELL:
            req.warn('한 칸에 들어가는 글자 수(약 3만 2천 자)를 넘는 글은 잘라 넣었습니다')
            out.append((t[:MAX_CELL - n], s))
            break
        out.append((t, s)); n += len(t)
    return out


def put_text(req: Req, c, pcs: list[tuple[str, dict]], bold: bool = False) -> None:
    """칸에 글을 반드시 글(문자열)로 넣는다. 서식이 섞이면 칸 안 서식(리치 텍스트)으로."""
    pcs = cut(req, pcs)
    text = ''.join(t for t, _ in pcs)
    first = next((s for t, s in pcs if t.strip()), pcs[0][1])
    if len({skey(s) for t, s in pcs if t.strip()}) <= 1:
        c.value = text
    else:
        c.value = CellRichText(*[TextBlock(inline_font(s, bold), t) for t, s in pcs])
    c.data_type = 's'            # 「=」로 시작해도 수식이 되지 않게 글 칸으로 못 박는다
    if text and text[0] in LEAD:
        c.quotePrefix = True     # 엑셀에서 칸을 고쳐 다시 넣어도 수식이 되지 않게
    c.font = make_font(first, bold)


def wide(ch: str) -> int:
    return 2 if ord(ch) >= 0x1100 else 1   # 한글·한자는 영문 두 글자 너비


def est_pt(pcs: list[tuple[str, dict]], width_chars: float) -> float:
    """칸 너비(글자 수)에 글이 줄바꿈되는 줄 수를 어림해 필요한 줄 높이(pt)를 돌려준다."""
    size = max([s['size'] for t, s in pcs if t.strip()] or [20]) * PX
    cap = max(1.0, (width_chars - 1) * 11 / size)
    lines = sum(max(1, math.ceil(sum(wide(ch) for ch in ln) / cap)) for ln in ''.join(t for t, _ in pcs).split('\n'))
    return min(409.0, lines * size * 1.4 + 4)


def sheet_name(idx: int, title: str, used: set[str]) -> str:
    """시트 이름: 「번호 제목」, 31자 이하, 엑셀이 금지한 글자 제외, 겹치지 않게."""
    t = re.sub(r'[\[\]:*?/\\]', ' ', re.sub(r'<[^>]+>', '', title or ''))
    name = re.sub(r'\s+', ' ', f'{idx + 1} {t}').strip().strip("'")[:31].strip().strip("'")
    base, n = name, 2
    while name.lower() in used:
        name = f'{base[:28]} {n}'; n += 1
    used.add(name.lower())
    return name

# ---- 장 → 띠(글 줄·표) 나누기 ----
def text_entry(req: Req, o: dict, html: str | None = None) -> dict | None:
    """글 객체 → {o, pcs}. 보이는 글이 없으면 None."""
    base = base_style(req, o)
    paras = parse_text(req, html if html is not None else (o.get('text') or ''), base, True, 'drop')
    pcs = pieces(paras, base) if paras else []
    return {'o': o, 'pcs': pcs} if any(t.strip() for t, _ in pcs) else None


def collect(req: Req, sd: dict, objs: list[dict], dark: bool) -> tuple[list, list]:
    """객체를 읽는 순서로 훑어 띠 목록 [('text', [글...]) | ('table', 객체)] 과 그림 목록으로 나눈다."""
    bands: list = []
    images: list = []
    for row in group_rows(objs):
        run: list = []
        for o in row:
            t = o['type']
            if t == 'table':
                if run:
                    bands.append(('text', run)); run = []
                bands.append(('table', o))
            elif t == 'image' or (t == 'html' and shot_bytes(req, sd.get('id'), o['id'])):
                images.append(o)
            elif t == 'html':
                fake = {**o, 'style': {'size': 20, 'color': '#FFFFFF' if dark else 'var:text'}}
                req.warn('HTML 묶음은 그림으로 바꾸지 못해 안의 글만 칸에 넣었습니다(서버에 Playwright가 있으면 그림으로 나갑니다)')
                run += [e for e in [text_entry(req, fake, htmllib.escape(html_text(o.get('html') or ''), quote=False))] if e]
            elif t in ('text', 'shape'):
                run += [e for e in [text_entry(req, o)] if e]
                if t == 'shape':
                    req.warn('도형·선의 모양은 엑셀에 옮기지 않았고, 도형 안에 글이 있으면 글만 칸에 넣었습니다')
            else:
                req.warn(f'엑셀에 옮기지 않은 객체({t})가 있습니다')
        if run:
            bands.append(('text', run))
    return bands, images


def plan_widths(bands: list) -> list[float]:
    """시트의 열 너비(글자 수). 표가 있으면 표의 열 너비 비율대로, 없으면 글 줄 칸 수에 맞춘다."""
    tws = [table_cells(d)[1] for k, d in bands if k == 'table']
    n = max([len(w) for w in tws] + [len(d) for k, d in bands if k == 'text'] + [1])
    out = []
    for j in range(n):
        cands = [w[j] / CHAR_PX for w in tws if j < len(w)]
        out.append(min(60.0, max(8.0, max(cands))) if cands else (90.0 if n == 1 else max(24.0, 100.0 / n)))
    if tws and sum(out) < 60:
        out = [w * 60 / sum(out) for w in out]
    return out


def shade_of(req: Req, sd: dict) -> str | None:
    """어두운 장이면 흰 글자가 보이도록 글 칸에 깔 바탕색(없으면 None)."""
    bg, _ = req.color(sd.get('bg') or 'var:bg')
    shade = bg if bg and luminance(bg) < 0.4 else None
    if sd.get('bgImage'):
        info = load_image(req, sd['bgImage'])
        avg = '%02X%02X%02X' % info['img'].convert('RGB').resize((1, 1)).getpixel((0, 0)) if info else None
        if avg and (luminance(avg) < 0.4 or light_text(sd, req)):
            shade = avg
    if shade:
        req.warn('어두운 바탕 장은 글자가 보이도록 글·표 칸에 바탕색을 넣었습니다(장 배경 자체는 옮기지 않았습니다)')
    elif sd.get('bgImage'):
        req.warn('장 배경 그림은 엑셀에 옮기지 않았습니다')
    return shade

# ---- 시트 쓰기 ----
class Sheet:
    """시트 하나를 위에서부터 채워 내려간다(self.row 가 다음에 쓸 줄)."""

    def __init__(self, req: Req, ws, widths: list[float], shade: str | None):
        self.req, self.ws, self.w, self.shade, self.row = req, ws, widths, shade, 1
        for j, w in enumerate(widths):
            ws.column_dimensions[get_column_letter(j + 1)].width = round(w, 1)

    def span(self, a: int, b: int) -> float:
        return sum(self.w[a:b])

    def paint(self, r1: int, c1: int, r2: int, c2: int, fill: str | None, side: Side | None = None) -> None:
        """범위 안 모든 칸에 바탕색·테두리를 칠한다(병합 칸은 안쪽 칸도 칠해야 테두리가 온전하다)."""
        for r in range(r1, r2 + 1):
            for c in range(c1, c2 + 1):
                cell = self.ws.cell(r, c)
                if fill:
                    cell.fill = PatternFill('solid', fgColor=fill)
                if side:   # 병합 칸은 바깥 가장자리에만 선을 그어 안쪽에 줄이 비치지 않게 한다
                    cell.border = Border(left=side if c == c1 else None, right=side if c == c2 else None,
                                         top=side if r == r1 else None, bottom=side if r == r2 else None)

    def text_row(self, entries: list[dict], bold: bool = False) -> None:
        """글 객체들을 한 줄에 옆 칸으로(칸 수가 열보다 적으면 열을 나눠 병합)."""
        n, g = len(entries), len(self.w)
        step, hts = g // n, []
        for i, e in enumerate(entries):
            a, b = i * step, (g if i == n - 1 else (i + 1) * step)
            s = e['o'].get('style') or {}
            c = self.ws.cell(self.row, a + 1)
            put_text(self.req, c, e['pcs'], bold)
            c.alignment = Alignment(horizontal=HALIGN.get(s.get('align') or 'left'), vertical=VALIGN.get(s.get('valign') or 'top', 'top'), wrap_text=True)
            self.paint(self.row, a + 1, self.row, b, self.req.solid(s.get('fill'), self.shade) or self.shade)
            if b - a > 1:
                self.ws.merge_cells(start_row=self.row, start_column=a + 1, end_row=self.row, end_column=b)
            hts.append(est_pt(e['pcs'], self.span(a, b)))
        self.ws.row_dimensions[self.row].height = max(hts)
        self.row += 1

    def notes(self, text: str) -> None:
        st = {'font': self.req.font('var:body'), 'size': 14, 'bold': False, 'italic': True, 'underline': False,
              'strike': False, 'color': '666666'}
        self.text_row([{'o': {}, 'pcs': [('메모: ' + text, st)]}])

def number_of(text: str):
    """숫자로만 된 글이면 (값, 칸 서식), 아니면 None. 앞자리 0(전화번호·코드)·부호 +·-0 은 글로 둔다."""
    t = text.strip()
    comma = bool(NUM_COMMA.fullmatch(t))
    if t == '-0' or not (comma or NUM.fullmatch(t)):
        return None
    v = t.replace(',', '')
    dec = len(v.split('.')[1]) if '.' in v else 0
    return (float(v) if dec else int(v)), ('#,##0' if comma else '0') + ('.' + '0' * dec if dec else '')


def table_cell(sh: Sheet, o: dict, r: int, c: int, cell: dict, side: Side) -> float:
    """표 칸 하나를 쓰고 필요한 줄 높이(pt)를 돌려준다."""
    req, s = sh.req, o.get('style') or {}
    st = cell_style(o, r, cell)
    fake = {'type': 'text', 'style': {'size': st['size'], 'color': st['color'], 'font': s.get('font'), 'weight': 700 if st['bold'] else 0}}
    base = base_style(req, fake, 20)
    pcs = pieces(parse_text(req, cell.get('text') or '', base, False, 'drop'), base)
    row0, col0 = sh.row + r, c + 1
    rs, cs = max(1, int(cell.get('rs') or 1)), max(1, int(cell.get('cs') or 1))
    xc = sh.ws.cell(row0, col0)
    num = number_of(''.join(t for t, _ in pcs)) if len({skey(x) for _, x in pcs}) <= 1 else None
    if num:
        xc.value, xc.number_format, xc.font = num[0], num[1], make_font(pcs[0][1])
    elif pcs:
        put_text(req, xc, pcs)
    xc.alignment = Alignment(horizontal=HALIGN.get(st['align'], 'left'), vertical=VALIGN.get(st['valign'], 'center'), wrap_text=True)
    last_r, last_c = row0 + rs - 1, min(col0 + cs - 1, len(sh.w))
    sh.paint(row0, col0, last_r, last_c, req.solid(st['fill'], sh.shade) or sh.shade, side)
    if last_r > row0 or last_c > col0:
        sh.ws.merge_cells(start_row=row0, start_column=col0, end_row=last_r, end_column=last_c)
    return est_pt(pcs, sh.span(c, last_c)) if pcs and rs == 1 else 0.0


def put_table(sh: Sheet, o: dict) -> None:
    """표 객체를 엑셀 칸 그대로(병합·채움·테두리·정렬) 쓴다."""
    rows, _, rowh = table_cells(o)
    s = o.get('style') or {}
    sw = float(s.get('strokeWidth') or 1)
    side = Side(style='thin' if sw <= 1.5 else 'medium' if sw < 3.5 else 'thick', color=sh.req.solid(s.get('stroke') or 'var:line') or 'C9D1DE')
    for r, row in enumerate(rows):
        hts = [(rowh[r] or 0) * PX, 18.0]
        for c, cell in enumerate(row[:len(sh.w)]):
            if cell and not cell.get('hidden'):
                hts.append(table_cell(sh, o, r, c, cell, side))
        sh.ws.row_dimensions[sh.row + r].height = min(409.0, max(hts))
    sh.row += len(rows) + 1   # 표 아래는 한 줄 비운다


def put_image(sh: Sheet, o: dict, slide_id) -> None:
    """그림(또는 html 을 찍은 그림)을 원래 비율로 지금 줄에 넣고 그만큼 줄을 건너뛴다."""
    from PIL import Image
    req = sh.req
    if o['type'] == 'html':
        raw = shot_bytes(req, slide_id, o['id'])
        img = Image.open(io.BytesIO(raw)); img.load()
        info, crop = {'bytes': raw, 'ext': 'png', 'w': img.width, 'h': img.height, 'img': img}, (0, 0, 0, 0)
    else:
        info = load_image(req, o['src'])
        if not info:
            return
        crop = image_plan(o, info)['crop']
    data, _ = cropped_bytes(info, crop, 1600)
    pic = Image.open(io.BytesIO(data))
    k = min(1.0, float(o['w']) / pic.width if o.get('w') else 1.0, IMG_MAX[0] / pic.width, IMG_MAX[1] / pic.height)
    xl = XlImage(io.BytesIO(data))
    xl.width, xl.height = max(1, round(pic.width * k)), max(1, round(pic.height * k))
    sh.ws.add_image(xl, f'A{sh.row}')
    sh.row += math.ceil(xl.height * PX / 15) + 1

def build_slide(req: Req, wb, sd: dict, idx: int, used: set[str]) -> None:
    objs = flatten(sd.get('objects') or [])
    title = pick_title(objs)
    objs = [o for o in objs if o is not title]
    ws = wb.active if idx == 0 else wb.create_sheet()
    ws.title = sheet_name(idx, plain_text(title['text']).split('\n')[0] if title else '', used)
    shade = shade_of(req, sd)
    bands, images = collect(req, sd, objs, bool(shade))
    sh = Sheet(req, ws, plan_widths(bands), shade)
    te = text_entry(req, title) if title else None
    if te:
        sh.text_row([te], bold=True)
    for kind, data in bands:
        sh.text_row(data) if kind == 'text' else put_table(sh, data)
    for o in images:
        put_image(sh, o, sd.get('id'))
    if sd.get('notes'):
        sh.notes(sd['notes'])
    ws.page_setup.orientation = 'landscape'     # 인쇄할 때 가로 한 쪽 너비에 맞춘다
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0


def build(req: Req, out: Path) -> None:
    wb = Workbook()
    used: set[str] = set()
    for i, s in enumerate(req.doc.get('slides') or []):
        build_slide(req, wb, s, i, used)
    wb.properties.title = req.doc.get('title') or ''
    wb.save(str(out))


def main() -> None:
    ap = argparse.ArgumentParser(description='편집기 문서(JSON, stdin) → .xlsx')
    ap.add_argument('--out', required=True, help='저장할 .xlsx 경로')
    a = ap.parse_args()
    req = read_request()
    build(req, Path(a.out))
    if {req.font('var:heading'), req.font('var:body')} & {'Pretendard', 'Pretendard Variable'}:
        req.warn('글꼴 Pretendard 가 받는 쪽 컴퓨터에 없으면 엑셀이 다른 글꼴로 바꿔 보여 줄 수 있습니다')
    req.warn('글상자·그림의 회전·테두리·그림자·둥근 모서리와 장 배경은 엑셀에 옮기지 않았고, 객체는 위→아래·왼→오른 순서로 칸에 이었습니다')
    finish(req)


if __name__ == '__main__':
    main()




