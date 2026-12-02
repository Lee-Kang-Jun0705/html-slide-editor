#!/usr/bin/env python3
"""내보낸 pptx·docx·hwpx·xlsx 가 편집기 화면과 얼마나 같은지 숫자로 잰다 → test/out/export/measure.md

기준은 편집기 화면을 1280x720 으로 찍은 그림(test/export.test.mjs 가 test/out/export/screens/editor-N.png 로 저장)이다.
- pptx·docx: soffice 로 pdf → 쪽마다 1280x720 그림. 장별로 편집기 그림과 평균 픽셀차·큰 차이 비율, 글 일치율을 잰다.
- hwpx: 이 컴퓨터에서 렌더할 프로그램이 없으면 그림 비교는 하지 않고(미확인), 파일 안의 글·표·그림 보존율만 장별로 잰다.
- xlsx: 장 모양이 아니라 칸으로 옮기므로 그림 비교는 하지 않고, 시트별 글·표(칸 글이 모두 따로 칸으로 들어갔는지)·그림만 잰다.
- docx·hwpx 를 --opts '{"layout":"slide"}'(장 모양 그대로)로 재면 나란히 두는 표가 없으므로 표를 그대로 센다.
- docx·hwpx: 글·표·그림 개수 보존율. 같은 줄 객체를 나란히 두려고 넣은 테두리 없는 표는 원래 표로 세지 않는다.
방식: 파이썬 도구를 직접 돌린다(--shots 로 html 객체 그림을 줄 수 있음). --server 를 주면 서버 /api/export 로 만든다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_common import flatten, group_rows, html_text, need_msg, pick_title, plain_text, table_cells  # noqa: E402

try:
    import pymupdf
    from lxml import etree
    from PIL import Image, ImageChops
except ImportError as e:  # 윈도우 등에서 꾸러미가 없을 때 안내
    sys.stderr.write(need_msg('pymupdf lxml pillow python-pptx python-docx') + f' ({e})\n')
    sys.exit(3)

ROOT = Path(__file__).resolve().parent.parent
W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
HP_NS = 'http://www.hancom.co.kr/hwpml/2011/paragraph'
PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
SIZE = (1280, 720)
BIG_DIFF = 64   # 한 점의 빨강·초록·파랑 중 가장 큰 차이가 이 값(0~255)을 넘으면 「큰 차이」


# ---- 기대값: 문서 JSON 에서 장별 글·표·그림 수 ----
def expected(doc: dict, shots_html: bool) -> list[dict]:
    out = []
    for sd in doc.get('slides') or []:
        objs = flatten(sd.get('objects') or [])
        title = pick_title(objs)
        rest = [o for o in objs if o is not title]
        texts, tables, pics = [], 0, 0
        for o in objs:
            t = o['type']
            if t in ('text', 'shape') and (o.get('text') or '').strip():
                texts.append(plain_text(o['text']))
            elif t == 'table':
                tables += 1
                texts += [plain_text(c.get('text') or '', pre=False) for row in o['table']['rows'] for c in row if c and not c.get('hidden')]
            elif t == 'image':
                pics += 1
            elif t == 'html':
                pics += 1 if shots_html else 0
                texts += [] if shots_html else [html_text(o.get('html') or '')]
        page_text = ''.join(texts)  # 발표자 메모는 쪽에 인쇄되지 않으므로 따로 센다
        if sd.get('notes'):
            texts.append(sd['notes'])
        layout = sum(1 for r in group_rows(rest) if len(r) > 1)
        out.append({'text': ''.join(texts), 'page': page_text, 'tables': tables, 'pics': pics, 'layout': layout})
    return out


def overlap(want: str, got: str) -> float | None:
    """기대한 글자(공백 뺀 낱글자) 중 파일에서 찾은 비율(%). 순서는 보지 않는다."""
    a, b = Counter(re.sub(r'\s+', '', want)), Counter(re.sub(r'\s+', '', got))
    n = sum(a.values())
    return None if not n else 100.0 * sum((a & b).values()) / n


def keep(found: int, want: int) -> float | None:
    return None if not want else 100.0 * min(found, want) / want


# ---- 파일에서 장별 글·표·그림 세기 ----
def count_pptx(path: Path) -> list[dict]:
    from pptx import Presentation
    out = []
    for sl in Presentation(str(path)).slides:
        text, tables, pics, stack = [], 0, 0, list(sl.shapes)
        while stack:
            sh = stack.pop()
            if sh.shape_type == 6:  # 묶음
                stack += list(sh.shapes)
                continue
            if sh.has_text_frame:
                text.append(sh.text_frame.text)
            if getattr(sh, 'has_table', False) and sh.has_table:
                tables += 1
                text += [c.text for r in sh.table.rows for c in r.cells]
            pics += 1 if sh.shape_type == 13 else 0
        if sl.has_notes_slide:
            text.append(sl.notes_slide.notes_text_frame.text)
        out.append({'text': ''.join(text), 'tables': tables, 'pics': pics})
    return out


def split_chunks(children, is_break) -> list[list]:
    chunks: list[list] = []
    for ch in children:
        if is_break(ch) or not chunks:
            chunks.append([])
        chunks[-1].append(ch)
    return chunks


def tally(chunks, q_t, q_tbl, q_pic) -> list[dict]:
    out = []
    for ch in chunks:
        text = ''.join(''.join(t.itertext()) for el in ch for t in el.iter(q_t))
        out.append({'text': text, 'tables': sum(1 for el in ch for _ in el.iter(q_tbl)),
                    'pics': sum(1 for el in ch for _ in el.iter(q_pic))})
    return out


def count_docx(path: Path) -> list[dict]:
    with zipfile.ZipFile(path) as z:
        body = etree.fromstring(z.read('word/document.xml')).find('{%s}body' % W_NS)
    brk = lambda p: p.tag == '{%s}p' % W_NS and p.find('.//{%s}pageBreakBefore' % W_NS) is not None  # noqa: E731
    chunks = split_chunks([c for c in body if c.tag != '{%s}sectPr' % W_NS], brk)
    return tally(chunks, '{%s}t' % W_NS, '{%s}tbl' % W_NS, '{%s}pic' % PIC_NS)  # 그림만 센다(떠 있는 도형·글상자도 w:drawing 이라서)


def count_hwpx(path: Path) -> list[dict]:
    with zipfile.ZipFile(path) as z:
        sec = etree.fromstring(z.read('Contents/section0.xml'))
    brk = lambda p: p.get('pageBreak') == '1'  # noqa: E731
    chunks = split_chunks(list(sec), brk)
    return tally(chunks, '{%s}t' % HP_NS, '{%s}tbl' % HP_NS, '{%s}pic' % HP_NS)


def norm_cell(s: str) -> str:
    """칸 글 견주기: 앞뒤 공백을 떼고, 숫자는 쉼표·자릿수 표기와 상관없이 같은 값이면 같게."""
    s = s.strip()
    try:
        return f'{float(s.replace(",", "")):g}'
    except ValueError:
        return s


def count_xlsx(path: Path, doc: dict) -> list[dict]:
    """시트(=장)마다 칸 글, 그림 수, 그리고 칸 글이 모두 따로 칸으로 들어간 표의 수."""
    from openpyxl import load_workbook
    out = []
    for ws, sd in zip(load_workbook(path).worksheets, doc['slides']):
        vals = [str(c.value) for row in ws.iter_rows() for c in row if c.value is not None]
        have = {norm_cell(v) for v in vals}
        kept = 0
        for o in flatten(sd.get('objects', [])):
            if o.get('type') == 'table':
                texts = [plain_text(c.get('text', '')) for r in table_cells(o)[0] for c in r]
                kept += all(norm_cell(t) in have for t in texts if t.strip())
        out.append({'text': ''.join(vals), 'tables': kept, 'pics': len(ws._images)})
    return out


# ---- 그림: soffice → pdf → 쪽 그림, 편집기 그림과 비교 ----
def find_soffice() -> str | None:
    cands = [os.environ.get('HE_SOFFICE'), shutil.which('soffice'), shutil.which('soffice.exe'),
             '/Applications/LibreOffice.app/Contents/MacOS/soffice',
             r'C:\Program Files\LibreOffice\program\soffice.exe', r'C:\Program Files (x86)\LibreOffice\program\soffice.exe']
    return next((c for c in cands if c and Path(c).exists()), None)


def to_pdf(soffice: str, src: Path, outdir: Path) -> Path | None:
    prof = (outdir / 'lo-profile').resolve().as_uri()
    try:
        subprocess.run([soffice, f'-env:UserInstallation={prof}', '--headless', '--convert-to', 'pdf', '--outdir', str(outdir), str(src)],
                       capture_output=True, timeout=240, check=True)
    except (subprocess.SubprocessError, OSError):
        return None
    pdf = outdir / (src.stem + '.pdf')
    return pdf if pdf.exists() else None


def page_image(page) -> Image.Image:
    z = SIZE[0] / page.rect.width
    pm = page.get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=False)
    img = Image.frombytes('RGB', (pm.width, pm.height), pm.samples)
    return img if img.size == SIZE else img.resize(SIZE)


def diff_stats(a: Image.Image, b: Image.Image) -> tuple[float, float]:
    """(평균 픽셀차 %, 큰 차이 점 %). 평균은 빨강·초록·파랑 차이의 평균을 255 로 나눈다."""
    d = ImageChops.difference(a, b)
    r, g, bl = d.split()
    mx = ImageChops.lighter(ImageChops.lighter(r, g), bl)
    n = SIZE[0] * SIZE[1]
    mean = sum(i * c for i, c in enumerate(mx.histogram())) / n  # 최대 채널 평균(보조)
    avg = sum(sum(i * c for i, c in enumerate(ch.histogram())) for ch in (r, g, bl)) / (3 * n)
    del mean
    return 100.0 * avg / 255, 100.0 * sum(mx.histogram()[BIG_DIFF + 1:]) / n


def side_by_side(a: Image.Image, b: Image.Image, path: Path) -> None:
    w, h = 800, 450
    im = Image.new('RGB', (w * 2 + 10, h), (255, 255, 255))
    im.paste(a.resize((w, h)), (0, 0)); im.paste(b.resize((w, h)), (w + 10, 0))
    im.save(path)


def render_pages(pdf: Path, screens: Path, outdir: Path, fmt: str, n: int) -> list[dict]:
    rows = []
    with pymupdf.open(pdf) as d:
        for i in range(min(len(d), n)):
            pg = d[i]
            img = page_image(pg)
            img.save(outdir / f'{fmt}-page-{i + 1}.png')
            ref = screens / f'editor-{i + 1}.png'
            row = {'page_text': pg.get_text(), 'pages': len(d)}
            if ref.exists():
                a = Image.open(ref).convert('RGB')
                row['avg'], row['big'] = diff_stats(a, img)
                side_by_side(a, img, outdir / f'compare-{fmt}-{i + 1}.png')
            rows.append(row)
        pages = len(d)
    return rows or [{'pages': pages}]


def render_hwpx(path: Path, screens: Path, outdir: Path, n: int) -> list[dict]:
    """rhwp(pip install rhwp-python)가 있으면 한글 파일을 쪽 그림으로 그려 편집기 그림과 견준다. 없으면 빈 목록."""
    try:
        import rhwp
    except ImportError:
        return []
    files = rhwp.parse(str(path)).export_png(str(outdir / 'hwpx-pages'), prefix='p')
    rows = []
    for i, f in enumerate(files[:n]):
        img = Image.open(f).convert('RGB').resize(SIZE)
        img.save(outdir / f'hwpx-page-{i + 1}.png')
        ref = screens / f'editor-{i + 1}.png'
        row = {'pages': len(files)}
        if ref.exists():
            a = Image.open(ref).convert('RGB')
            row['avg'], row['big'] = diff_stats(a, img)
            side_by_side(a, img, outdir / f'compare-hwpx-{i + 1}.png')
        rows.append(row)
    return rows or [{'pages': len(files)}]


# ---- 내보내기 실행 ----
def make_direct(fmt: str, req: dict, out: Path) -> list[str]:
    r = subprocess.run([sys.executable, str(ROOT / 'tools' / f'export_{fmt}.py'), '--out', str(out)],
                       input=json.dumps(req).encode('utf-8'), capture_output=True, timeout=300)
    if r.returncode:
        raise RuntimeError(r.stderr.decode('utf-8', 'replace')[-400:])
    return json.loads(r.stdout.decode('utf-8') or '{}').get('warnings', [])


def make_server(fmt: str, req: dict, out: Path, server: str) -> list[str]:
    body = json.dumps({'fmt': fmt, 'doc': req['doc'], 'opts': req.get('opts') or {}}).encode('utf-8')
    rq = urllib.request.Request(server.rstrip('/') + '/api/export', body, {'Content-Type': 'application/json', 'Origin': server.rstrip('/')})
    j = json.loads(urllib.request.urlopen(rq, timeout=300).read().decode('utf-8'))
    shutil.copyfile(j['path'], out)
    return j.get('warnings', [])


def server_has_playwright(server: str) -> bool:
    try:
        return bool(json.loads(urllib.request.urlopen(server.rstrip('/') + '/api/export-info', timeout=10).read()).get('playwright'))
    except (OSError, ValueError):
        return False


# ---- 보고서 ----
def fmt_pct(v) -> str:
    return '-' if v is None else f'{v:.1f}'


def mean(vals) -> float | None:
    v = [x for x in vals if x is not None]
    return sum(v) / len(v) if v else None


def table_md(header: list[str], rows: list[list]) -> str:
    out = ['| ' + ' | '.join(header) + ' |', '|' + '---|' * len(header)]
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return '\n'.join(out)


def archive_old(path: Path) -> None:
    """같은 이름의 보고서가 있으면 덮지 않고 이름 앞에 번호를 붙여 옮겨 둔다."""
    if not path.exists():
        return
    nums = [int(m.group(1)) for p in path.parent.glob(f'*_{path.name}') if (m := re.match(r'(\d+)_', p.name))]
    path.rename(path.parent / f'{max(nums, default=0) + 1}_{path.name}')


def analyze(fmt, want, got, pages, layout_ok, notes=True) -> tuple[list[list], dict]:
    """notes=False 면 파일에 발표자 메모를 넣지 않는 방식이라 메모를 뺀 글과 견준다."""
    rows, agg = [], {'avg': [], 'big': [], 'txt': [], 'ptxt': [], 'tbl': [], 'pic': []}
    for i, w in enumerate(want):
        g = got[i] if i < len(got) else {'text': '', 'tables': 0, 'pics': 0}
        pg = pages[i] if i < len(pages) else {}
        real = g['tables'] - (w['layout'] if layout_ok else 0)
        txt = overlap(w['text'] if notes else w['page'], g['text'])
        ptxt = overlap(w['page'], pg['page_text']) if 'page_text' in pg else None
        tbl, pic = keep(real, w['tables']), keep(g['pics'], w['pics'])
        for k, v in (('avg', pg.get('avg')), ('big', pg.get('big')), ('txt', txt), ('ptxt', ptxt), ('tbl', tbl), ('pic', pic)):
            agg[k].append(v)
        rows.append([i + 1, fmt_pct(pg.get('avg')), fmt_pct(pg.get('big')), fmt_pct(txt), fmt_pct(ptxt),
                     f"{max(real, 0)}/{w['tables']}", f"{g['pics']}/{w['pics']}"])
    return rows, agg


def section(fmt: str, rows, agg, warnings, note: str) -> str:
    head = ['장', '평균 픽셀차 %', '큰 차이 %', '파일 글 %', '쪽 글 %', '표(찾음/기대)', '그림(찾음/기대)']
    avg = ['평균', fmt_pct(mean(agg['avg'])), fmt_pct(mean(agg['big'])), fmt_pct(mean(agg['txt'])), fmt_pct(mean(agg['ptxt'])),
           fmt_pct(mean(agg['tbl'])) + '% 보존', fmt_pct(mean(agg['pic'])) + '% 보존']
    w = '\n'.join(f'- {x}' for x in warnings) or '- 없음'
    return f'## {fmt}\n\n{note}\n\n{table_md(head, rows + [avg])}\n\n내보내기 경고:\n{w}\n'


def run(a) -> int:
    sample = json.loads(Path(a.sample).read_text(encoding='utf-8'))
    doc = sample.get('doc', sample)
    shots = {}
    if a.shots:
        raw = json.loads(Path(a.shots).read_text(encoding='utf-8'))
        shots = raw.get('shots', raw)
    shots_html = server_has_playwright(a.server) if a.server else bool(shots)
    want = expected(doc, shots_html)
    screens, soffice = Path(a.screens), find_soffice()
    if a.dry_run:
        print(f'[dry-run] 문서 {a.sample}: {len(want)}장, 기대 글 {sum(len(w["text"]) for w in want)}자·표 {sum(w["tables"] for w in want)}·그림 {sum(w["pics"] for w in want)}')
        print(f'[dry-run] 편집기 그림 {sum((screens / f"editor-{i + 1}.png").exists() for i in range(len(want)))}/{len(want)}장 있음({screens})')
        print(f'[dry-run] soffice: {soffice or "없음(그림 비교 건너뜀)"} / 방식: {"서버 " + a.server if a.server else "파이썬 도구 직접"}')
        print(f'[dry-run] 만들 것: {a.work}/run-N/ 아래 파일들과 {a.out} (아무것도 쓰지 않았습니다)')
        return 0
    work = Path(a.work)
    runs = [int(m.group(1)) for p in work.glob('run-*') if (m := re.fullmatch(r'run-(\d+)', p.name))] if work.exists() else []
    outdir = work / f'run-{max(runs, default=0) + 1}'
    outdir.mkdir(parents=True)
    parts = [f'# 내보내기 측정\n\n- 문서: {a.sample} ({len(want)}장, 기준 그림 {screens})\n- 측정 폴더: {outdir}\n'
             f'- 방식: {"서버 " + a.server if a.server else "파이썬 도구 직접(html 객체 그림 " + ("있음" if shots else "없음") + ")"}\n'
             f'- 파일 글 % = 파일 안 글(발표자 메모 포함) 중 기대 글자를 찾은 비율, 쪽 글 % = 쪽 그림(PDF)에서 읽은 글(메모 제외)의 같은 비율. 회전한 글은 PDF 글 읽기에서 순서·글자가 빠질 수 있다\n- 평균 픽셀차 = 빨강·초록·파랑 차이의 평균/255, 큰 차이 = 한 점의 가장 큰 색 차이가 {BIG_DIFF}/255 를 넘는 점의 비율. '
             '글꼴이 다르면(받은 컴퓨터에 Pretendard 가 없음) 글자 모양 때문에 숫자가 크게 나온다\n']
    for fmt in a.formats:
        parts.append(measure_one(fmt, doc, shots, a, want, outdir, screens, soffice))
    out = Path(a.out)
    archive_old(out)
    out.write_text('\n'.join(parts), encoding='utf-8')
    print(f'측정 보고서: {out}')
    return 0


def measure_one(fmt, doc, shots, a, want, outdir, screens, soffice) -> str:
    path = outdir / f'{fmt}-measure.{fmt}'
    opts = json.loads(a.opts or '{}')
    slide = opts.get('layout') == 'slide' and fmt in ('docx', 'hwpx')
    try:
        warns = make_server(fmt, {'doc': doc, 'opts': opts}, path, a.server) if a.server else make_direct(fmt, {'doc': doc, 'shots': shots, 'opts': opts}, path)
        got = count_xlsx(path, doc) if fmt == 'xlsx' else {'pptx': count_pptx, 'docx': count_docx, 'hwpx': count_hwpx}[fmt](path)
    except Exception as e:  # 한 형식이 실패해도 다음 형식은 잰다
        return f'## {fmt}\n\n실패: {e}\n'
    pages, note = [], ''
    if fmt in ('pptx', 'docx'):
        pdf = to_pdf(soffice, path, outdir) if soffice else None
        pages = render_pages(pdf, screens, outdir, fmt, len(want)) if pdf else []
        npg = pages[0].get('pages') if pages else None
        note = f'파일 {path.name}, soffice 쪽 수 {npg if npg is not None else "미확인"}(장 {len(want)}개). 쪽 그림은 {outdir}/{fmt}-page-N.png, 편집기와 나란히 {outdir}/compare-{fmt}-N.png'
    elif fmt == 'xlsx':
        note = (f'파일 {path.name}, 시트 수 {len(got)}(장 {len(want)}개). 엑셀은 장 모양을 옮기지 않고 칸에 넣으므로 쪽 그림 비교는 하지 않는다. '
                '표 = 칸 글이 모두 따로 칸으로 들어간 표의 수')
    else:
        pages = render_hwpx(path, screens, outdir, len(want))
        note = (f'파일 {path.name}, rhwp 쪽 수 {pages[0].get("pages")}(장 {len(want)}개). 쪽 그림은 {outdir}/hwpx-page-N.png, 편집기와 나란히 {outdir}/compare-hwpx-N.png. '
                'rhwp 는 한글 프로그램이 아니므로 실제 한글에서의 모양은 따로 봐야 한다' if pages else
                f'파일 {path.name}. 이 컴퓨터에는 한글 파일을 그리는 프로그램이 없어 쪽 그림·픽셀차는 미확인(글·표·그림 개수만 잼)')
    if slide:
        note += '. 장 모양 그대로(slide) 배치' + (': 발표자 메모를 파일에 넣지 않으므로 파일 글 % 는 메모를 뺀 글과 견준다' if fmt == 'hwpx' else '')
    rows, agg = analyze(fmt, want, got, pages, layout_ok=fmt in ('docx', 'hwpx') and not slide, notes=not (slide and fmt == 'hwpx'))
    return section(fmt, rows, agg, warns, note)


def main() -> None:
    ap = argparse.ArgumentParser(description='내보낸 pptx·docx·hwpx·xlsx 를 편집기 화면과 비교해 숫자로 잰다')
    ap.add_argument('--sample', default=str(ROOT / 'test' / 'samples' / 'export-sample.json'), help='시험 문서 JSON')
    ap.add_argument('--screens', default=str(ROOT / 'test' / 'out' / 'export' / 'screens'), help='편집기 장 그림 폴더(editor-N.png)')
    ap.add_argument('--out', default=str(ROOT / 'test' / 'out' / 'export' / 'measure.md'), help='보고서 경로')
    ap.add_argument('--work', default=str(ROOT / 'test' / 'out' / 'export' / 'measure'), help='측정 파일 폴더(실행마다 run-N)')
    ap.add_argument('--formats', default='pptx,docx,hwpx', type=lambda s: [x for x in s.split(',') if x])
    ap.add_argument('--shots', help='html 객체 그림 JSON(없으면 html 객체는 글만 나간다)')
    ap.add_argument('--opts', help='내보내기 옵션 JSON(예: {"layout":"slide"})')
    ap.add_argument('--server', help='서버 주소(예: http://127.0.0.1:48766). 주면 서버 /api/export 로 만든다')
    ap.add_argument('--dry-run', action='store_true', help='계획만 보여 주고 아무것도 쓰지 않는다')
    sys.exit(run(ap.parse_args()))


if __name__ == '__main__':
    main()
