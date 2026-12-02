"""「장 모양 그대로」 한글 글상자의 줄 나눔(linesegarray)을 미리 계산한다.

한글 프로그램은 파일을 열 때 줄을 다시 나누지만, 다른 보기 프로그램(rhwp 등)은 파일에 적힌 줄 정보를 그대로 쓴다.
그래서 편집기(브라우저)와 같은 규칙으로 글자 너비를 재어 줄을 나누고, 줄마다 시작 글자 위치·높이를 적어 둔다.
글자 너비는 이 컴퓨터에서 찾은 글꼴 파일로 재고, 없으면 어림값(한글 0.92em, 그 밖 0.55em)을 쓴다.
"""
from __future__ import annotations

import re
from pathlib import Path

FONT_DIRS = [Path('/System/Library/Fonts'), Path('/System/Library/Fonts/Supplemental'), Path('/Library/Fonts'),
             Path.home() / 'Library' / 'Fonts', Path('C:/Windows/Fonts'), Path('/usr/share/fonts'),
             Path(__file__).resolve().parent.parent / 'web' / 'fonts']
CTRL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f]')


def norm(s: str) -> str:
    return re.sub(r'[^a-z0-9가-힣]', '', re.sub(r'\[.*?\]', '', s.lower()))


class Meter:
    """글꼴 이름·굵기·크기별로 글자 너비(px)를 잰다."""

    def __init__(self):
        self.files: dict[str, Path] | None = None
        self.fonts: dict = {}
        self.widths: dict = {}

    def _index(self) -> dict[str, Path]:
        if self.files is None:
            self.files = {}
            for d in FONT_DIRS:
                try:
                    for p in d.rglob('*'):
                        if p.suffix.lower() in ('.ttf', '.otf', '.ttc'):
                            self.files.setdefault(norm(p.stem), p)
                except OSError:  # 읽을 수 없는 폴더는 건너뛴다
                    continue
        return self.files

    def _font(self, face: str, bold: bool):
        key = (face, bold)
        if key not in self.fonts:
            self.fonts[key] = self._load(face, bold)
        return self.fonts[key]

    def _load(self, face: str, bold: bool):
        """글꼴 파일 찾기: 파일 이름이 글꼴 이름으로 시작하는 것, 굵게면 이름에 bold 가 든 것. .ttc 는 안의 굵기 이름으로 고른다."""
        from PIL import ImageFont
        f, want = norm(face), ('bold' if bold else 'regular')
        cands = sorted((k for k in self._index() if f and k.startswith(f)), key=len)
        if not cands:
            return None
        path = self.files[next((k for k in cands if k.endswith(want)), cands[0])]
        try:
            if path.suffix.lower() != '.ttc':
                return ImageFont.truetype(str(path), 100)
            for i in range(32):
                try:
                    ft = ImageFont.truetype(str(path), 100, index=i)
                except OSError:
                    break
                if ft.getname()[1].lower() == want:
                    return ft
            return ImageFont.truetype(str(path), 100, index=0)
        except OSError:  # 깨진 글꼴 파일이면 어림값으로
            return None

    def width(self, c: dict) -> float:
        """글자 하나의 너비(px). 자간(em)을 더한다."""
        key = (c['ch'], bool(c.get('bold')), c['font'])
        if key not in self.widths:
            ft = self._font(c['font'], bool(c.get('bold')))
            ch = c['ch']
            self.widths[key] = ft.getlength(ch) / 100 if ft else (0.92 if ord(ch) >= 0x1100 else 0.3 if ch == ' ' else 0.55)
        return (self.widths[key] + float(c.get('spacing') or 0)) * float(c['size'])


METER = Meter()
OPEN, CLOSE = '([{「『“‘', ')]}」』”’,.!?;:…·'


def cjk(ch: str) -> bool:
    """한자·가나처럼 글자마다 줄을 바꿀 수 있는 글자. 한글은 빼고(브라우저는 한글을 어절 단위로 나눈다)."""
    o = ord(ch)
    return (0x2E80 <= o <= 0x9FFF and not 0x3130 <= o <= 0x318F) or 0xF900 <= o <= 0xFAFF


def breakable(a: str, b: str) -> bool:
    """a 와 b 사이에서 줄을 바꿀 수 있는가(편집기 화면에서 본 규칙: 빈칸 뒤, 한자·가나 글자 사이. 한글 어절 안은 안 됨)."""
    if a == ' ':
        return b != ' '
    if b == ' ' or b in CLOSE or a in OPEN:
        return False
    return cjk(a) or cjk(b)


def chars_of(para: dict, base: dict) -> list[dict]:
    """export_hwpx Writer.runs 가 쓰는 순서 그대로의 글자 목록(글머리 포함). 줄바꿈은 '\n' 한 글자로 센다."""
    items = list(para['runs'])
    li = para.get('list')
    if li:
        first = next((r for r in items if not r.get('br')), base)
        items.insert(0, {**first, 'text': (f"{li['n']}. " if li['kind'] == 'ol' else '• '), 'bold': False})
    out: list[dict] = []
    for r in items:
        if r.get('br'):
            out.append({**base, 'ch': '\n'})
        else:
            out += [{**r, 'ch': ch} for ch in CTRL.sub('', r['text'])]
    return out


def wrap(chars: list[dict], avail: float, first: float) -> list[tuple[int, int]]:
    """줄마다 (시작, 끝) 글자 위치. 넘치면 마지막으로 바꿀 수 있던 자리에서, 없으면 그 글자 앞에서 바꾼다."""
    lines: list[tuple[int, int]] = []
    start, x, brk, i = 0, 0.0, None, 0
    while i < len(chars):
        c = chars[i]
        if c['ch'] == '\n':
            lines.append((start, i + 1))
            start, x, brk, i = i + 1, 0.0, None, i + 1
            continue
        cw = METER.width(c)
        if i > start and breakable(chars[i - 1]['ch'], c['ch']):
            brk = i
        if i > start and c['ch'] != ' ' and x + cw > (avail if lines else first) + 0.5:
            cut = brk if brk and brk > start else i
            lines.append((start, cut))
            start, x, brk, i = cut, 0.0, None, cut
            continue
        x += cw
        i += 1
    if start < len(chars) or not lines:
        lines.append((start, len(chars)))
    return lines


def segs(chars: list[dict], lines: list, size0: float, lh: float, vpos: int, box: tuple) -> tuple[str, int]:
    """줄 정보 linesegarray. box = (왼쪽 여백, 첫 줄 들여쓰기, 글 너비) HWPUNIT. 줄 높이 = 줄에서 가장 큰 글자 × 줄 간격."""
    left, indent, width = box
    out = []
    for k, (s, e) in enumerate(lines):
        vs = int(round(max([float(c['size']) for c in chars[s:e] if c['ch'] != '\n'] or [size0]) * 75))
        hp = left + (indent if k == 0 else 0)
        out.append(f'<hp:lineseg textpos="{s}" vertpos="{vpos}" vertsize="{vs}" textheight="{vs}" baseline="{int(vs * 0.85)}" '
                   f'spacing="{int(round(vs * (lh - 1)))}" horzpos="{hp}" horzsize="{max(0, width - hp)}" flags="393216"/>')
        vpos += int(round(vs * lh))
    return '<hp:linesegarray>' + ''.join(out) + '</hp:linesegarray>', vpos


def paragraphs(w, o: dict, html: str, width_px: float, under: str = 'FFFFFF') -> tuple[str, int]:
    """글상자 안 문단들(export_hwpx Writer.text 와 같은 문단·글자 모양)에 줄 정보를 붙인다. (XML, 첫 줄 위 반 줄 간격 HWPUNIT)."""
    from export_common import base_style, parse_text
    from export_hwpx import ALIGN
    s = o.get('style') or {}
    base = base_style(w.req, o)
    paras = parse_text(w.req, html, base, True, under) or [{'runs': [], 'align': None, 'lh': None, 'list': None}]
    out, vpos, lead = [], 0, None
    for para in paras:
        li = para.get('list')
        lh = float(para.get('lh') or s.get('lineHeight') or 1.4)
        left, ind = ((li['level'] + 1) * 22, -20) if li else (0, 0)
        pr = w.hdr.para(ALIGN.get(para.get('align') or s.get('align') or 'left', 'LEFT'), lh, left=left * 75, indent=ind * 75)
        runs = w.runs(para, base) or f'<hp:run charPrIDRef="{w.hdr.char(base)}"><hp:t/></hp:run>'
        chars = chars_of(para, base)
        lines = wrap(chars, width_px - left, width_px - left - ind)
        ls, top = segs(chars, lines, base['size'], lh, vpos, (left * 75, ind * 75, int(round(width_px * 75))))
        if lead is None:
            lead = int(round((top - vpos) / len(lines) * (lh - 1) / lh / 2)) if lh > 1 else 0
        vpos = top
        out.append(w.p(runs + ls, pr))
    return ''.join(out), lead or 0
