#!/usr/bin/env python3
"""디자인 팩 보관본에서 편집기용 자료를 뽑는다.

만드는 것:
  web/data/packs.json   팩 100개의 이름·매체·분위기·색 견본·글꼴·미리보기·편집기 테마
  web/data/previews/    팩마다 대표 1장 + 장 그림 최대 4장(폭 400px webp)
  web/fonts/            팩이 쓰는 무료(OFL) 글꼴의 공식 배포 파일 그대로 + fonts.css
  web/data/fonts.json   복사한 글꼴·복사 안 한 글꼴과 사유

표준 라이브러리만으로 돈다. Pillow(그림 줄이기)가
깔려 있으면 쓰고, 없으면 cwebp 또는 원본 복사로 대신한다. 글꼴은 fonts-원본/ 의 공식 파일을 고치지 않고 복사한다.
보관본 폴더는 읽기만 한다.
"""
import argparse
import colorsys
import html
import json
import logging
import re
import shutil
import subprocess
import sys
from pathlib import Path

log = logging.getLogger('extract-packs')
ROOT = Path(__file__).resolve().parent.parent
HOME = Path.home()

# ---------- 색 계산 ----------

def norm_hex(h):
    h = h.lstrip('#')
    if len(h) in (3, 4):
        h = ''.join(c * 2 for c in h[:3])
    return '#' + h[:6].upper()

def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def to_hex(c):
    return '#%02X%02X%02X' % tuple(max(0, min(255, round(v))) for v in c)

def lum(h):
    def f(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (f(v) for v in rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def contrast(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)

def mix(a, b, t):
    """a 쪽에서 b 쪽으로 t(0~1)만큼 섞는다."""
    ra, rb = rgb(a), rgb(b)
    return to_hex([ra[i] + (rb[i] - ra[i]) * t for i in range(3)])

def hsv(h):
    r, g, b = (v / 255 for v in rgb(h))
    return colorsys.rgb_to_hsv(r, g, b)

def chroma(h):
    _, s, v = hsv(h)
    return s * v

def is_dark(h):
    return contrast(h, '#FFFFFF') > contrast(h, '#000000')

# ---------- 팩 읽기 ----------

def parse_pack(site, pid):
    t = (site / 'pack' / pid / 'index.html').read_text(encoding='utf-8')
    name = re.search(r'<h1>(.*?)</h1>', t, re.S).group(1)
    name = html.unescape(re.sub(r'<[^>]+>', '', name)).strip()
    summ = html.unescape(re.sub(r'<[^>]+>', '', re.search(r'<p class="summary">(.*?)</p>', t, re.S).group(1))).strip()
    sw = [(html.unescape(n).strip(), norm_hex(h)) for n, h in
          re.findall(r'swatch-name">([^<]*)</div><div class="swatch-hex">(#[0-9A-Fa-f]{3,8})', t)]
    m = re.search(r'<span class="k">families</span> ·<!-- --> <!-- -->(.*?)</div>', t, re.S)
    fam = None
    if m:
        try:
            fam = json.loads(html.unescape(re.sub(r'<!--.*?-->', '', m.group(1))))
        except ValueError:
            log.warning('글꼴 JSON 읽기 실패: %s', pid)
    return {'id': pid, 'name': name, 'summary': summ, 'swatches': sw, 'families': fam}

def short_mood(summ):
    """첫 문장을 110자 안으로 줄인다."""
    s = re.split(r'(?<=[.。])\s', summ)[0]
    if len(s) > 110:
        s = s[:108].rstrip(' ,·—-') + '…'
    return s

BRAND_IDS = ('hyundai', 'kakao', 'mcst', 'moef', 'motie', 'msit', 'naver', 'samsung', 'skt', 'unikorea',
             'goldman', 'bain', 'bcg', 'mckinsey', 'every')

# ---------- 테마 매핑 ----------

def pick(sw, patterns, skip=()):
    for pat in patterns:
        for n, h in sw:
            if h not in skip and re.search(pat, n.lower()):
                return h
    return None

def pick_text(sw, bg):
    """글자색: 이름 단서 우선, 명암비 4.5 이상이 되는 첫 후보. 없으면 보정하고 표시한다."""
    pats = [r'^text$', r'^(fg|foreground)$', r'^ink$', r'^dk1$', r'^lt1$', r'^text\.(ink|primary|main|body|dark|light)$',
            r'^text[._ ](?!.*(on|muted|meta|2|3|dim|soft))', r'(^|\.)(ink|text)$', r'^ink[._ ]?1?$']
    seen = []
    for pat in pats:
        for n, h in sw:
            if re.search(pat, n.lower()) and h not in seen:
                seen.append(h)
                if contrast(h, bg) >= 4.5:
                    return h, False
    pool = sorted(dict.fromkeys(h for _, h in sw), key=lambda h: -contrast(h, bg))  # 견본 순서 유지(집합은 실행마다 순서가 바뀜)
    if pool and contrast(pool[0], bg) >= 4.5:
        return pool[0], True
    return ('#FFFFFF' if is_dark(bg) else '#111111'), True

def pick_bg(sw):
    h = pick(sw, [r'^bg$', r'(^|\.)bg$', r'^bg[._ ]', r'(^|\.)bg[._ -]', r'^lt1$', r'^(background|canvas|paper|page)', r'^surface$'])
    if h:
        return h
    return max((x for _, x in sw), key=lum) if sw else '#FFFFFF'

def pick_muted(sw, bg, text):
    pats = [r'text_muted', r'^muted', r'ink_2', r'text[._ ]?(2|meta|dim|soft)', r'muted', r'text_meta']
    for pat in pats:
        for n, h in sw:
            if re.search(pat, n.lower()) and 4.5 <= contrast(h, bg) < contrast(text, bg) and h != text:
                return h
    for t in (0.4, 0.3, 0.2, 0.1, 0.0):
        h = mix(text, bg, t)
        if contrast(h, bg) >= 4.5:
            return h
    return text

def pick_bg_alt(sw, bg, text):
    pats = [r'^surface$', r'bg_alt', r'^bg[._ ]?(2|alt|soft|sub|panel)', r'^lt2$', r'^surface[._ ]?1?$', r'^paper', r'^bg[._ ]']
    for pat in pats:
        for n, h in sw:
            if re.search(pat, n.lower()) and h != bg and contrast(h, text) >= 4.5 and contrast(h, bg) < 2.2:
                return h
    for t in (0.06, 0.04, 0.03):
        h = mix(bg, text, t)
        if contrast(h, text) >= 4.5:
            return h
    return bg

def pick_accents(sw, bg, text):
    """강조색 둘. 배경과 명암비 2 미만이면 눈에 안 띄므로 다른 후보로 바꾼다."""
    skip = {bg, text}
    seen = lambda h: h and contrast(h, bg) >= 2.0
    a = pick(sw, [r'^accent$', r'^accent[._ ]?1$', r'^accent1$', r'(^|\.)accent$', r'^(primary|brand)', r'^accent'], skip)
    cands = sorted(dict.fromkeys(h for _, h in sw if h not in skip and contrast(h, bg) >= 2.0), key=lambda h: -chroma(h))  # 견본 순서 유지
    if not seen(a) or (chroma(a) < 0.12 and cands and chroma(cands[0]) > 0.35):
        a = cands[0] if cands else max((h for _, h in sw), key=lambda h: contrast(h, bg), default=mix(bg, text, 0.5))
    b = pick(sw, [r'^accent[._ ]?2$', r'^accent2', r'^secondary', r'accent\.2'], skip | {a})
    if not b or contrast(b, bg) < 1.6:
        ha = hsv(a)[0]
        far = [h for h in cands if h != a and min(abs(hsv(h)[0] - ha), 1 - abs(hsv(h)[0] - ha)) > 0.08 and chroma(h) > 0.2]
        b = far[0] if far else mix(a, bg, 0.45)
    return a, b

def pick_on_dark(sw, accent):
    cands = [h for n, h in sw if re.search(r'on[._ ]?(dark|accent|navy|ink|primary)', n.lower())]
    cands += ['#FFFFFF', '#111111']
    ok = [h for h in cands if contrast(h, accent) >= 4.5]
    return ok[0] if ok else max(cands, key=lambda h: contrast(h, accent))

def map_theme(sw, fonts):
    """색 견본 → 편집기 테마 8칸. 글자-배경 명암비 4.5 이상을 보장한다."""
    bg = pick_bg(sw)
    text, adj_text = pick_text(sw, bg)
    adjusted = ['text'] if adj_text else []
    muted = pick_muted(sw, bg, text)
    alt = pick_bg_alt(sw, bg, text)
    a1, a2 = pick_accents(sw, bg, text)
    line = pick(sw, [r'^(border|rule|line|hairline|divider)', r'\.(rule|line|border)$'], {bg, text})
    if not line or contrast(line, bg) > 2.6:
        line = mix(bg, text, 0.18)
    on = pick_on_dark(sw, a1)
    if contrast(on, a1) < 4.5:  # 강조색 위 글자 명암비가 모자라면 강조색을 조금 어둡게/밝게
        toward = '#000000' if is_dark(on) is False else '#FFFFFF'
        for t in (0.1, 0.2, 0.3, 0.4, 0.5):
            h2 = mix(a1, toward, t)
            if contrast(on, h2) >= 4.5:
                a1 = h2; adjusted.append('accent'); break
    colors = {'bg': bg, 'bg_alt': alt, 'text': text, 'text_muted': muted, 'accent': a1, 'accent2': a2, 'line': line,
              'text_on_dark': on}
    return {'colors': colors, 'fonts': fonts}, adjusted

# ---------- 글꼴 ----------
# (css 이름, 파일 머리말, 찾는 정규식, 한글 글꼴 여부)
FONTS = [
    ('Pretendard', 'Pretendard', r'pretendard', True),
    ('Anton', 'DD5-Anton', r'\banton\b', False),
    ('Archivo', 'DD5-Archivo', r'\barchivo\b', False),
    ('Big Shoulders Stencil', 'DD5-BigShouldersStencil', r'big ?shoulders', False),
    ('Black Han Sans', 'DD5-BlackHanSans', r'black ?han ?sans', True),
    ('Bodoni Moda', 'DD5-BodoniModa', r'bodoni', False),
    ('Caveat', 'DD5-Caveat', r'\bcaveat\b', False),
    ('Cormorant Garamond', 'DD5-CormorantGaramond', r'cormorant garamond', False),
    ('Cormorant SC', 'DD5-CormorantSC', r'cormorant sc', False),
    ('Cormorant', 'DD5-Cormorant', r'\bcormorant\b(?! (garamond|sc))', False),
    ('EB Garamond', 'DD5-EBGaramond', r'eb garamond', False),
    ('Fraunces', 'DD5-Fraunces', r'\bfraunces\b', False),
    ('Fredoka', 'DD5-Fredoka', r'\bfredoka\b', False),
    ('Geist Mono', 'DD5-GeistMono', r'geist mono', False),
    ('Geist', 'DD5-Geist', r'\bgeist\b(?! mono)', False),
    ('Gowun Batang', 'DD5-GowunBatang', r'gowun batang', True),
    ('Hanken Grotesk', 'DD5-HankenGrotesk', r'hanken', False),
    ('IBM Plex Mono', 'DD5-IBMPlexMono', r'plex mono', False),
    ('IBM Plex Sans KR', 'DD5-IBMPlexSansKR', r'plex sans kr', True),
    ('IBM Plex Sans', 'DD5-IBMPlexSans', r'plex sans(?! kr)', False),
    ('Inter Tight', 'DD5-InterTight', r'inter tight', False),
    ('Inter', 'DD5-Inter', r'\binter\b(?! tight)', False),
    ('JetBrains Mono', 'DD5-JetBrainsMono', r'jetbrains', False),
    ('Jua', 'DD5-Jua', r'\bjua\b', True),
    ('Manrope', 'DD5-Manrope', r'\bmanrope\b', False),
    ('Montserrat', 'DD5-Montserrat', r'\bmontserrat\b', False),
    ('Mulish', 'DD5-Mulish', r'\bmulish\b', False),
    ('Nanum Gothic Coding', 'DD5-NanumGothicCoding', r'nanum gothic coding', True),
    ('Newsreader', 'DD5-Newsreader', r'\bnewsreader\b', False),
    ('Noto Serif KR', 'DD5-NotoSerifKR', r'noto serif (kr|cjk)', True),
    ('Nunito Sans', 'DD5-NunitoSans', r'nunito sans', False),
    ('Nunito', 'DD5-Nunito', r'\bnunito\b(?! sans)', False),
    ('Playfair Display', 'DD5-PlayfairDisplay', r'playfair', False),
    ('Plus Jakarta Sans', 'DD5-PlusJakartaSans', r'jakarta', False),
    ('Poppins', 'DD5-Poppins', r'\bpoppins\b', False),
    ('Quicksand', 'DD5-Quicksand', r'\bquicksand\b', False),
    ('Source Serif 4', 'DD5-SourceSerif4', r'source serif', False),
    ('Space Grotesk', 'DD5-SpaceGrotesk', r'space grotesk', False),
    ('Space Mono', 'DD5-SpaceMono', r'space mono', False),
    ('Spectral', 'DD5-Spectral', r'\bspectral\b', False),
    ('Syne', 'DD5-Syne', r'\bsyne\b', False),
    ('Work Sans', 'DD5-WorkSans', r'work sans', False),
]
MONO = {'Geist Mono', 'IBM Plex Mono', 'JetBrains Mono', 'Space Mono', 'Nanum Gothic Coding'}
# 이 컴퓨터에 파일이 없거나 상용·시스템 글꼴이라 복사하지 않는 이름
SKIPPED = [
    ('Nanum Pen Script', r'nanum pen', '이 컴퓨터에 글꼴 파일이 없음(확보 못 함)'),
    ('Nanum Myeongjo', r'nanum myeongjo', '이 컴퓨터에 글꼴 파일이 없음'),
    ('Noto Sans KR', r'noto sans kr', '이 컴퓨터에 글꼴 파일이 없음(Pretendard 로 대신 보임)'),
    ('PT Serif', r'pt serif', '이 컴퓨터에 글꼴 파일이 없음'),
    ('Roboto Flex', r'roboto flex', '이 컴퓨터에 글꼴 파일이 없음(Pretendard 로 대신 보임)'),
    ('Clash Display', r'clash display', '이 컴퓨터에 파일이 없고 Fontshare 라이선스라 재배포 여부 불명'),
    ('Georgia', r'georgia', '시스템 글꼴(상용)이라 복사하지 않음'),
    ('Arial / Arial Black', r'\barial\b', '시스템 글꼴(상용)이라 복사하지 않음'),
    ('Helvetica Neue / SF Pro / Futura', r'helvetica|sf pro|futura', '상용 글꼴이라 복사하지 않음'),
    ('Impact', r'\bimpact\b', '시스템 글꼴(상용)이라 복사하지 않음'),
]

def strip_substitutes(t):
    """'Inter 대체' 같은 대체 설명 속 이름은 쓴 글꼴이 아니므로 뺀다."""
    t = re.sub(r'\([^)]*(대체|replace|substitut|fallback|폴백)[^)]*\)', ' ', t, flags=re.I)
    t = re.sub(r'[\w .·]+(→|->)\s*pretendard[^;"]*', ' ', t, flags=re.I)
    t = re.sub(r'(replaces|replacing)[^;"]*', ' ', t, flags=re.I)
    return t

def strings_of(x, key=''):
    """families JSON 을 (키, 글) 쌍으로 편다."""
    if isinstance(x, dict):
        for k, v in x.items():
            yield from strings_of(v, str(k))
    elif isinstance(x, list):
        for v in x:
            yield from strings_of(v, key)
    elif isinstance(x, str):
        yield key, x

def fonts_in(text):
    t = strip_substitutes(text.lower())
    return [n for n, _, rx, _ in FONTS if re.search(rx, t)]

def pack_fonts(fam):
    """팩이 쓰는 글꼴 이름 목록과 테마 글꼴(제목·본문)을 정한다."""
    if not fam:
        return ['Pretendard'], {'heading': 'Pretendard', 'body': 'Pretendard'}
    pairs = list(strings_of(fam))
    found = []
    for _, s in pairs:
        for n in fonts_in(s):
            if n not in found:
                found.append(n)
    heading = None
    for k, s in sorted(pairs, key=lambda p: 0 if re.search(r'head|display|title', p[0]) else 1):
        c = [n for n in fonts_in(s) if n not in MONO and n != 'Pretendard']
        if c and not re.search(r'mono|label|num|hand|code', k):
            heading = c[0]
            break
    if not heading:
        c = [n for n in found if n not in MONO and n != 'Pretendard']
        heading = c[0] if c else 'Pretendard'
    if 'Pretendard' not in found:
        found.append('Pretendard')
    return found, {'heading': heading, 'body': 'Pretendard'}

def skipped_in(fam):
    if not fam:
        return []
    t = ' '.join(s for _, s in strings_of(fam)).lower()
    return [n for n, rx, _ in SKIPPED if re.search(rx, t)]

# ---------- 글꼴: 공식 배포 파일을 고치지 않고 복사 ----------
# fonts-원본/google/<slug>/  github.com/google/fonts 의 ofl/<slug> (ttf·OFL.txt·METADATA.pb)
# fonts-원본/pretendard/Pretendard-1.3.9/  github.com/orioncactus/pretendard v1.3.9 공식 zip 을 푼 것
# 글꼴은 줄이기·형식 바꾸기 없이 공식 배포 파일 그대로 쓴다
PRETENDARD = ('Pretendard-1.3.9', 'web/variable/woff2/PretendardVariable.woff2', '45 920', 'LICENSE.txt')

def read_metadata(p):
    """METADATA.pb(텍스트)에서 가족 이름, [(style, weight, filename)], 굵기 축 (최소, 최대) 또는 None."""
    t = p.read_text(encoding='utf-8')
    name = re.search(r'^name: "([^"]+)"', t, re.M).group(1)
    files = [(m.group(1), int(m.group(2)), m.group(3))
             for m in re.finditer(r'fonts \{[^}]*?style: "(\w+)"\s*weight: (\d+)\s*filename: "([^"]+)"', t)]
    ax = re.search(r'axes \{\s*tag: "wght"\s*min_value: ([\d.]+)\s*max_value: ([\d.]+)', t)
    return name, files, (f'{round(float(ax.group(1)))} {round(float(ax.group(2)))}' if ax else None)

def official_files(name, fdir):
    """(가족 폴더 이름, 원본 폴더, [(style, 굵기, 상대 경로)], 라이선스 파일) 또는 None."""
    if name == 'Pretendard':
        ver, rel, wr, lic = PRETENDARD
        src = fdir / 'pretendard' / ver
        return ('pretendard', src, [('normal', wr, rel)], lic) if (src / rel).exists() else None
    for meta in sorted((fdir / 'google').glob('*/METADATA.pb')):
        fam, files, wr = read_metadata(meta)
        if fam == name:
            return meta.parent.name, meta.parent, [(st, wr if '[' in fn and wr else w, fn) for st, w, fn in files], 'OFL.txt'
    return None

def build_fonts(used, fdir, out, dry):
    """used: {css이름: 팩 수}. 공식 파일을 web/fonts/<가족>/ 로 그대로 복사하고 (목록, css 줄)을 돌려준다."""
    fams, css = [], []
    for name, _, _, korean in FONTS:
        if name not in used:
            continue
        got = official_files(name, fdir)
        if not got:
            log.warning('공식 글꼴 파일 없음: %s', name)
            continue
        slug, src, files, lic = got
        entry = {'name': name, 'license': 'SIL Open Font License 1.1(OFL)', 'licenseFile': f'{slug}/{lic}',
                 'korean': korean, 'packs': used[name], 'files': []}
        for rel in [fn for _, _, fn in files] + [lic]:
            dst = out / 'fonts' / slug / Path(rel).name
            if not dry:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src / rel, dst)
        for st, w, rel in files:
            fn = Path(rel).name
            size = (src / rel).stat().st_size
            entry['files'].append({'weight': w, 'style': st, 'file': f'{slug}/{fn}', 'bytes': size})
            fmt = 'woff2' if fn.endswith('.woff2') else 'truetype'
            for fam in ([name, 'Pretendard Variable'] if name == 'Pretendard' else [name]):
                css.append(f"@font-face{{font-family:'{fam}';src:url('{slug}/{fn}') format('{fmt}');font-weight:{w};font-style:{st};font-display:swap}}")
        entry['subset'] = '공식 배포 파일 그대로(줄이지 않음)'
        entry['bytes'] = sum(f['bytes'] for f in entry['files'])
        fams.append(entry)
    return fams, css

# ---------- 미리보기 그림 ----------

def shrink(src, dst, width=400):
    try:
        from PIL import Image
        with Image.open(src) as im:
            im = im.convert('RGB')
            h = round(im.height * width / im.width)
            im.resize((width, h), Image.LANCZOS).save(dst, 'WEBP', quality=72, method=6)
        return
    except Exception as e:  # 그림 모듈이 없거나 못 읽으면 cwebp, 그다음 원본 복사
        log.debug('PIL 실패 %s', e)
    if shutil.which('cwebp'):
        r = subprocess.run(['cwebp', '-quiet', '-q', '72', '-resize', str(width), '0', str(src), '-o', str(dst)])
        if r.returncode == 0:
            return
    shutil.copy2(src, dst)

def copy_previews(site, pid, out, dry):
    """대표 1장(cover) + 장 그림 최대 4장(s1..s4, 고르게 떨어뜨림)."""
    cover = site / 'previews' / f'{pid}.webp'
    pages = sorted((site / 'previews' / pid).glob('*.webp'))
    if len(pages) <= 4:
        chosen = pages
    else:
        step = (len(pages) - 1) / 4
        chosen = [pages[min(len(pages) - 1, round((i + 1) * step))] for i in range(4)]
    d = out / 'data' / 'previews' / pid
    res = {'cover': None, 'slides': []}
    jobs = ([('cover', cover)] if cover.exists() else []) + [(f's{i + 1}', p) for i, p in enumerate(chosen)]
    for key, src in jobs:
        rel = f'data/previews/{pid}/{key}.webp'
        if not dry:
            d.mkdir(parents=True, exist_ok=True)
            shrink(src, out / rel)
        if key == 'cover':
            res['cover'] = rel
        else:
            res['slides'].append(rel)
    return res

# ---------- 본체 ----------

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--site', default=str(HOME / 'Desktop/디자인팩-사이트-보관/site'), help='디자인 팩 보관본 site 폴더(읽기만)')
    ap.add_argument('--fonts-dir', default=str(ROOT / 'fonts-원본'), help='공식 글꼴 배포 파일 폴더(google/·pretendard/)')
    ap.add_argument('--out', default=str(ROOT / 'web'), help='결과를 둘 web 폴더')
    ap.add_argument('--dry-run', action='store_true', help='파일을 쓰지 않고 요약만 보인다')
    ap.add_argument('--no-previews', action='store_true')
    ap.add_argument('--no-fonts', action='store_true')
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    site, out, fdir = Path(a.site), Path(a.out), Path(a.fonts_dir)
    ids = sorted(p.name for p in (site / 'pack').iterdir() if (p / 'index.html').exists())
    packs, used, skipped = [], {}, {}
    for pid in ids:
        raw = parse_pack(site, pid)
        found, tfonts = pack_fonts(raw['families'])
        for n in found:
            used[n] = used.get(n, 0) + 1
        for n in skipped_in(raw['families']):
            skipped[n] = skipped.get(n, 0) + 1
        theme, adjusted = map_theme(raw['swatches'], tfonts)
        prev = {'cover': None, 'slides': []} if a.no_previews else copy_previews(site, pid, out, a.dry_run)
        packs.append({
            'id': pid, 'name': raw['name'], 'medium': pid.split('-')[0], 'mood': short_mood(raw['summary']),
            'swatches': [{'name': n, 'hex': h} for n, h in raw['swatches']],
            'fonts': found, 'brand': any(b in pid for b in BRAND_IDS),
            'theme': {'packId': pid, 'name': raw['name'], **theme}, 'adjusted': adjusted,
            'previews': prev,
        })
    fams, css = ([], [])
    if not a.no_fonts:
        fams, css = build_fonts(used, fdir, out, a.dry_run)
    elif (out / 'data' / 'fonts.json').exists():  # 글꼴을 다시 만들지 않을 때는 이미 있는 목록을 그대로 쓴다(빈 목록으로 덮지 않음)
        fams = json.loads((out / 'data' / 'fonts.json').read_text(encoding='utf-8')).get('families', [])
    copied = {f['name'] for f in fams}
    for p in packs:
        p['fonts'] = [n for n in p['fonts'] if n in copied]
    fonts_json = {
        'families': fams,
        'notCopied': [{'name': n, 'reason': r, 'packs': skipped[n]} for n, _, r in SKIPPED if n in skipped],
        'totalBytes': sum(f['bytes'] for f in fams),
    }
    log.info('팩 %d개 (ppt %d · deck %d · web %d), 브랜드 표시 %d개, 글자색 보정 %d개', len(packs),
             sum(p['medium'] == 'ppt' for p in packs), sum(p['medium'] == 'deck' for p in packs),
             sum(p['medium'] == 'web' for p in packs), sum(p['brand'] for p in packs), sum(bool(p['adjusted']) for p in packs))
    log.info('글꼴 %d종, 합계 %.1f MB, 복사 안 한 이름 %d개', len(fams), fonts_json['totalBytes'] / 1e6, len(fonts_json['notCopied']))
    if a.dry_run:
        log.info('--dry-run: 파일을 쓰지 않았습니다')
        return 0
    (out / 'data').mkdir(parents=True, exist_ok=True)
    (out / 'data' / 'packs.json').write_text(json.dumps({'count': len(packs), 'packs': packs}, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'data' / 'fonts.json').write_text(json.dumps(fonts_json, ensure_ascii=False, indent=1), encoding='utf-8')
    if css:
        (out / 'fonts').mkdir(parents=True, exist_ok=True)
        (out / 'fonts' / 'fonts.css').write_text('/* 디자인 팩 글꼴(OFL). tools/extract-packs.py 가 만든다 */\n' + '\n'.join(css) + '\n', encoding='utf-8')
    return 0

if __name__ == '__main__':
    sys.exit(main())
