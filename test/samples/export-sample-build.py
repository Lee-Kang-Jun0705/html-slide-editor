#!/usr/bin/env python3
"""내보내기 시험 문서(export-sample.json) 만들기: 글·도형·그림·병합 표·그룹·회전·테마 색·html 객체가 든 6장."""
import argparse, base64, io, json, math, sys
from pathlib import Path
from PIL import Image, ImageDraw

def png_url(img):
    b = io.BytesIO(); img.save(b, 'PNG'); return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()

def photo(w, h, seed):
    """사진 대신 쓰는 무늬 그림: 대각 그라데이션과 원·격자"""
    im = Image.new('RGB', (w, h)); px = im.load()
    for y in range(h):
        for x in range(w):
            t = (x / w * 0.6 + y / h * 0.4)
            px[x, y] = (int(40 + 180 * t), int(90 + 100 * (1 - t)), int(160 + 60 * math.sin(t * 6 + seed)))
    d = ImageDraw.Draw(im)
    for i in range(6):
        d.ellipse([w * (0.1 + 0.14 * i), h * 0.2, w * (0.1 + 0.14 * i) + h * 0.3, h * 0.2 + h * 0.3], outline=(255, 255, 255), width=4)
    d.rectangle([4, 4, w - 5, h - 5], outline=(255, 255, 0), width=6)
    return im

n = [0]
def O(type, x, y, w, h, **kw):
    n[0] += 1
    o = {'id': f'o{n[0]}', 'type': type, 'x': x, 'y': y, 'w': w, 'h': h, 'rot': kw.pop('rot', 0)}
    st = kw.pop('style', {})
    o.update(kw); o['style'] = st
    return o

def build():
    assets = {'photo1': png_url(photo(800, 500, 1)), 'photo2': png_url(photo(600, 600, 2)), 'bg': png_url(photo(1280, 720, 3))}
    theme = {'packId': 'sample', 'name': '시험 팩',
             'colors': {'bg': '#FFFFFF', 'bg_alt': '#EEF2F7', 'text': '#1F2A44', 'text_muted': '#5B6B85', 'accent': '#2457D6', 'accent2': '#E8743B', 'line': '#C9D1DE', 'text_on_dark': '#FFFFFF'},
             'fonts': {'heading': 'Apple SD Gothic Neo', 'body': 'Apple SD Gothic Neo'}}
    H = {'font': 'var:heading', 'weight': 700, 'color': 'var:text'}
    s1 = {'id': 's1', 'bg': 'var:bg_alt', 'notes': '첫 장 발표자 메모입니다.', 'objects': [
        O('shape', 0, 0, 24, 720, shape='rect', style={'fill': 'var:accent'}),
        O('text', 100, 230, 1000, 110, text='내보내기 시험 문서', style={**H, 'size': 64}),
        O('text', 100, 360, 1000, 60, text='글·도형·그림·표·그룹·회전·테마 색이 한 파일에', style={'size': 30, 'color': 'var:text_muted'}),
        O('shape', 100, 450, 320, 8, shape='rect', style={'fill': 'var:accent2'}),
        O('shape', 1000, 80, 160, 160, shape='ellipse', style={'fill': 'var:accent', 'shadow': 20}),
    ]}
    s2 = {'id': 's2', 'bg': 'var:bg', 'notes': '글 서식 장입니다.\n둘째 줄 메모.', 'objects': [
        O('text', 60, 40, 1160, 70, text='글 서식 확인', style={**H, 'size': 44}),
        O('text', 60, 130, 560, 130, text='보통 글에 <b>굵게</b>, <i>기울임</i>, <u>밑줄</u>, <span style="color:#D62F2F">빨간 글자</span>, <span style="font-size:36px">큰 글자</span>가 섞입니다.', style={'size': 24, 'lineHeight': 1.5}),
        O('text', 60, 280, 560, 190, text='<ul><li>첫째 항목</li><li>둘째 항목은 조금 더 길어서 한 줄을 넘길 수도 있습니다</li><li>셋째</li></ul>', style={'size': 24}),
        O('text', 660, 130, 560, 100, text='가운데 맞춤 글', style={'size': 30, 'align': 'center', 'color': 'var:accent', 'fill': 'var:bg_alt', 'valign': 'middle'}),
        O('text', 660, 250, 560, 100, text='오른쪽 맞춤 · 아래쪽', style={'size': 26, 'align': 'right', 'valign': 'bottom', 'stroke': 'var:accent', 'strokeWidth': 2}),
        O('text', 660, 380, 560, 90, text='자간을 넓힌 글', style={'size': 28, 'letterSpacing': 0.15, 'weight': 700, 'italic': True, 'underline': True}),
        O('text', 100, 500, 520, 120, text='<ol><li>번호 항목 하나</li><li>번호 항목 둘</li></ol>', style={'size': 24, 'color': 'var:text'}),
        O('text', 700, 520, 420, 80, text='기울어진 글상자', rot=-8, style={'size': 30, 'weight': 700, 'color': '#FFFFFF', 'fill': 'var:accent2', 'align': 'center', 'valign': 'middle', 'radius': 12}),
    ]}
    s3 = {'id': 's3', 'bg': 'var:bg', 'objects': [
        O('text', 60, 40, 1160, 70, text='도형 확인', style={**H, 'size': 44}),
        O('shape', 80, 150, 300, 180, shape='rect', text='사각형', style={'fill': 'var:accent', 'color': 'var:text_on_dark', 'size': 30, 'weight': 700}),
        O('shape', 440, 150, 300, 180, shape='rect', text='둥근 사각형', style={'fill': 'var:accent2', 'stroke': '#8A3A12', 'strokeWidth': 4, 'radius': 36, 'color': '#FFFFFF', 'size': 28}),
        O('shape', 800, 150, 300, 180, shape='ellipse', text='원', style={'fill': '#2E9E6B', 'color': '#FFFFFF', 'size': 30, 'shadow': 24}),
        O('shape', 80, 400, 400, 0, shape='line', style={'stroke': 'var:text', 'strokeWidth': 4}),
        O('shape', 80, 450, 400, 120, shape='line', style={'stroke': 'var:accent', 'strokeWidth': 6, 'dash': True}),
        O('shape', 560, 400, 240, 180, shape='rect', rot=15, opacity=0.6, style={'fill': 'var:accent', 'stroke': 'var:text', 'strokeWidth': 3, 'dash': True}),
        O('shape', 880, 400, 280, 180, shape='ellipse', style={'fill': '#FFFFFF', 'stroke': 'var:accent', 'strokeWidth': 8}),
    ]}
    s4 = {'id': 's4', 'bg': 'var:bg', 'bgImage': 'asset:bg', 'objects': [
        O('text', 60, 40, 1160, 70, text='그림 확인(배경 그림 포함)', style={**H, 'size': 44, 'color': '#FFFFFF'}),
        O('image', 60, 140, 500, 300, src='asset:photo1', fit='cover', style={'stroke': '#FFFFFF', 'strokeWidth': 6}),
        O('image', 600, 140, 300, 300, src='asset:photo1', fit='contain', style={'radius': 30}),
        O('image', 940, 140, 280, 300, src='asset:photo2', fit='cover', crop={'l': 0.25, 't': 0.25, 'r': 0.25, 'b': 0.25}),
        O('image', 60, 480, 400, 200, src='asset:photo2', fit='fill', style={'shadow': 24}),
        O('text', 520, 500, 700, 160, text='같은 그림을 맞춤 방식(채우기·안에 맞춤·자르기·늘리기)대로 넣었습니다.', style={'size': 28, 'color': '#FFFFFF', 'fill': 'rgba(0,0,0,0.55)', 'padding': 16}),
    ]}
    tbl = {'rows': [
        [{'text': '구분', 'rs': 2}, {'text': '1분기', 'cs': 2}, {'text': '', 'hidden': True}, {'text': '비고', 'rs': 2}],
        [{'text': '', 'hidden': True}, {'text': '목표'}, {'text': '실적'}, {'text': '', 'hidden': True}],
        [{'text': '<b>매출</b>'}, {'text': '120'}, {'text': '135', 'style': {'color': '#2E9E6B', 'weight': 700}}, {'text': '달성', 'style': {'fill': '#E3F5EC'}}],
        [{'text': '비용'}, {'text': '80'}, {'text': '84', 'style': {'color': '#D62F2F'}}, {'text': '초과', 'style': {'fill': '#FBE4E4'}}],
    ], 'colW': [1.4, 1, 1, 1.2], 'rowH': [50, 50, 56, 56]}
    grp = O('group', 760, 330, 420, 260, rot=10, children=[
        O('shape', 0, 0, 420, 260, shape='rect', style={'fill': 'var:bg_alt', 'stroke': 'var:accent', 'strokeWidth': 3, 'radius': 20}),
        O('text', 20, 20, 380, 60, text='묶음 안의 제목', style={**H, 'size': 28}),
        O('shape', 20, 110, 120, 120, shape='ellipse', style={'fill': 'var:accent2'}),
        O('text', 160, 110, 240, 120, text='그룹 안의 글과 도형이 함께 기울어집니다', style={'size': 22}),
    ])
    s5 = {'id': 's5', 'bg': 'var:bg', 'objects': [
        O('text', 60, 40, 1160, 70, text='표(병합)와 그룹', style={**H, 'size': 44}),
        O('table', 60, 150, 640, 232, table=tbl, style={'size': 22, 'stroke': 'var:line', 'strokeWidth': 1, 'headerFill': 'var:accent', 'headerColor': 'var:text_on_dark', 'align': 'center'}),
        grp,
        O('text', 60, 440, 640, 160, text='표의 첫 두 줄은 머리글이고, 「구분」은 두 줄을, 「1분기」는 두 칸을 합쳤습니다.', style={'size': 24, 'color': 'var:text_muted'}),
    ]}
    html = ('<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:sans-serif;background:#0E1A2B;color:#fff}'
            '.box{margin:14px;padding:18px;border-radius:14px;background:#2457D6;font-size:26px}.b2{background:#E8743B}button{font-size:22px;padding:8px 18px;border-radius:8px;border:0}</style></head>'
            '<body><div class="box">누르면 바뀌는 칸 <button onclick="this.textContent=\'눌렀습니다\'">누르기</button></div><div class="box b2">HTML 묶음의 글</div></body></html>')
    s6 = {'id': 's6', 'bg': '#14213A', 'objects': [
        O('text', 60, 40, 1160, 70, text='어두운 장과 HTML 묶음', style={**H, 'size': 44, 'color': 'var:text_on_dark'}),
        O('html', 60, 150, 560, 300, html=html, srcW=560, srcH=300, alt='시험용 묶음'),
        O('text', 680, 150, 540, 300, text='오른쪽은 일반 글입니다. 왼쪽 묶음은 그림 또는 글로만 내보내집니다.', style={'size': 26, 'color': 'var:text_on_dark', 'fill': 'rgba(255,255,255,0.08)', 'padding': 20}),
        O('table', 60, 490, 1160, 160, table={'rows': [[{'text': '이름'}, {'text': '값'}, {'text': '메모'}], [{'text': '가'}, {'text': '1'}, {'text': '첫 줄'}], [{'text': '나'}, {'text': '2'}, {'text': '둘째 줄'}]], 'colW': [1, 1, 2], 'rowH': []}, style={'size': 22, 'color': '#FFFFFF', 'stroke': '#5B6B85', 'strokeWidth': 1, 'headerFill': 'var:accent2', 'headerColor': '#FFFFFF'}),
    ]}
    return {'version': 1, 'title': '내보내기시험', 'size': {'w': 1280, 'h': 720}, 'theme': theme, 'slides': [s1, s2, s3, s4, s5, s6], 'assets': assets}

if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out', default=str(Path(__file__).with_name('export-sample.json')))
    ap.add_argument('--dry-run', action='store_true', help='파일을 쓰지 않고 요약만 출력')
    a = ap.parse_args()
    d = build()
    print(f"장 {len(d['slides'])}개, 객체 {sum(len(s['objects']) for s in d['slides'])}개, 그림 자료 {len(d['assets'])}개")
    if not a.dry_run:
        Path(a.out).write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8'); print('썼음:', a.out)
