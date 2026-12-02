"""표 칸 합치기와 표 테두리 XML."""
from __future__ import annotations

SIDES = ('top', 'left', 'bottom', 'right', 'insideH', 'insideV')


def borders_xml(req, o: dict) -> str:
    s = o.get('style') or {}
    col, _ = req.color(s.get('stroke') or 'var:line')
    sw = s.get('strokeWidth') if s.get('strokeWidth') is not None else 1
    rows_only = s.get('border') == 'rows'  # 가로줄만: 왼쪽·오른쪽·칸 사이 세로선은 긋지 않는다
    items = []
    for side in SIDES:
        if col and sw and not (rows_only and side in ('left', 'right', 'insideV')):
            items.append(f'<w:{side} w:val="single" w:sz="{max(2, int(float(sw) * 6))}" w:space="0" w:color="{col}"/>')
        else:
            items.append(f'<w:{side} w:val="nil"/>')
    return f'<w:tblBorders>{"".join(items)}</w:tblBorders>'


def grid_rows(rows: list[list[dict]], nc: int) -> list[list[tuple]]:
    """세로 합침은 restart(처음 칸)·continue(덮인 칸), 가로 합침은 칸 수로. 가로로 덮인 칸은 건너뛴다."""
    below: dict[tuple[int, int], tuple[dict, int]] = {}
    out = []
    for r, row in enumerate(rows):
        line, c = [], 0
        while c < nc:
            if (r, c) in below:
                cell0, cs = below[(r, c)]
                line.append((cell0, cs, 'continue', c))
                c += cs
                continue
            cell = row[c] if c < len(row) and row[c] else {'text': ''}
            if cell.get('hidden'):  # 덮이지 않았는데 숨은 칸이면 빈 칸으로
                cell = {'text': ''}
            cs = max(1, min(nc - c, int(cell.get('cs') or 1)))
            rs = max(1, min(len(rows) - r, int(cell.get('rs') or 1)))
            for i in range(1, rs):
                below[(r + i, c)] = (cell, cs)
            line.append((cell, cs, 'restart' if rs > 1 else None, c))
            c += cs
        out.append(line)
    return out
