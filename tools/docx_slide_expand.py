"""편집기 문서(JSON) → Word(.docx) 「장 모양 그대로」(opts.layout == 'slide').

장 하나가 워드 쪽 하나(쪽 크기 = 장 크기, 여백 0)가 되고, 글상자·도형·선·그림·표는 쪽 기준 절대 위치로
떠 있는 DrawingML(wp:anchor, wrapNone)로 놓인다. 글은 워드에서 고칠 수 있는 글상자다.
장 배경색·배경 그림은 쪽 크기 도형·그림으로 글 뒤(behindDoc)에 깐다. 겹침 순서는 객체 순서대로다.
"""
from __future__ import annotations

import math


def spin(k: dict, cx: float, cy: float, deg: float, req) -> dict:
    """묶음이 deg 도 기울어질 때, 안의 객체를 묶음 중심(cx, cy) 둘레로 돌린 값."""
    if k['type'] == 'table':  # 워드 표는 기울일 수 없어 자리만 둔다
        req.warn('기울어진 묶음 안의 표는 기울이지 못하고 제 자리에 바로 놓았습니다')
        return k
    a = math.radians(deg)
    dx, dy = k['x'] + k['w'] / 2 - cx, k['y'] + k['h'] / 2 - cy
    ncx = cx + dx * math.cos(a) - dy * math.sin(a)
    ncy = cy + dx * math.sin(a) + dy * math.cos(a)
    return {**k, 'x': ncx - k['w'] / 2, 'y': ncy - k['h'] / 2, 'rot': float(k.get('rot') or 0) + deg}


def expand(objs: list[dict], req, mult: float = 1.0) -> list[dict]:
    """묶음을 풀어 쪽 기준 좌표의 객체 목록으로. 묶음의 기울기·투명도는 안의 객체에 옮겨 준다. 숨김은 뺀다."""
    out: list[dict] = []
    for o in objs or []:
        if o.get('hidden'):
            continue
        m = mult * (1.0 if o.get('opacity') is None else float(o['opacity']))
        if o['type'] != 'group':
            out.append({**o, 'mult': m, 'x': float(o['x']), 'y': float(o['y']), 'w': float(o['w']), 'h': float(o['h'])})
            continue
        gx, gy, rot = float(o['x']), float(o['y']), float(o.get('rot') or 0)
        kids = [{**k, 'x': k['x'] + gx, 'y': k['y'] + gy} for k in expand(o.get('children') or [], req, m)]
        if rot:
            cx, cy = gx + float(o['w']) / 2, gy + float(o['h']) / 2
            kids = [spin(k, cx, cy, rot, req) for k in kids]
        out += kids
    return out

