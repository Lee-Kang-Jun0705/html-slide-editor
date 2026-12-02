"""워드 「장 모양 그대로」용 표(w:tbl) XML: 테두리·칸 모양·칸 합치기. 글상자 안에 넣어 쪽 위치에 놓는다."""
from __future__ import annotations

from docx_slide_grid import borders_xml, grid_rows
from docx_slide_para import TINY_P, text_body
from docx_slide_xml import twips
from export_common import base_style, cell_style, table_cells

VA = {'top': 'top', 'middle': 'center', 'bottom': 'bottom'}


def cell_xml(req, o: dict, r: int, cell: dict, wpx: float, span: int, vm: str | None, mult: float, under: str) -> str:
    st, s = cell_style(o, r, cell), o.get('style') or {}
    fill = req.solid(st['fill'], under)
    pad = twips(s['padding'] if s.get('padding') is not None else 8)
    pr = f'<w:tcW w:w="{twips(wpx)}" w:type="dxa"/>' + (f'<w:gridSpan w:val="{span}"/>' if span > 1 else '')
    pr += {'restart': '<w:vMerge w:val="restart"/>', 'continue': '<w:vMerge/>'}.get(vm, '')
    pr += f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>' if fill else ''
    pr += '<w:tcMar>' + ''.join(f'<w:{k} w:w="{0 if k in ("top", "bottom") else pad}" w:type="dxa"/>' for k in ('top', 'left', 'bottom', 'right')) + '</w:tcMar>'
    pr += f'<w:vAlign w:val="{VA.get(st["valign"], "center")}"/>'
    fake = {'type': 'text', 'style': {'size': st['size'], 'color': st['color'], 'font': s.get('font'),
                                      'weight': 700 if st['bold'] else 0}}
    body = TINY_P if vm == 'continue' else text_body(req, cell.get('text') or '', base_style(req, fake, 20), 1.3,
                                                     st['align'], mult, fill or under, pre=False)
    return f'<w:tc><w:tcPr>{pr}</w:tcPr>{body}</w:tc>'


def table_xml(req, o: dict, mult: float, under: str):
    """표 객체 → (w:tbl 뒤 작은 문단까지의 XML, 폭 px, 높이 px). 표가 비었으면 None."""
    rows, colw, rowh = table_cells(o)
    if not rows or not colw:
        return None
    known, free = sum(h for h in rowh if h), [h for h in rowh if not h]
    each = max(24.0, (o['h'] - known) / len(free)) if free else 0
    heights = [h or each for h in rowh]
    trs = []
    for r, line in enumerate(grid_rows(rows, len(colw))):
        tcs = ''.join(cell_xml(req, o, r, cell, sum(colw[c:c + cs]), cs, vm, mult, under) for cell, cs, vm, c in line)
        trs.append(f'<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="{twips(heights[r])}" w:hRule="atLeast"/></w:trPr>{tcs}</w:tr>')
    zero = ''.join(f'<w:{k} w:w="0" w:type="dxa"/>' for k in ('top', 'left', 'bottom', 'right'))
    grid = ''.join(f'<w:gridCol w:w="{twips(w)}"/>' for w in colw)
    pr = (f'<w:tblW w:w="{twips(sum(colw))}" w:type="dxa"/>{borders_xml(req, o)}<w:tblLayout w:type="fixed"/>'
          f'<w:tblCellMar>{zero}</w:tblCellMar><w:tblLook w:val="0000"/>')
    return f'<w:tbl><w:tblPr>{pr}</w:tblPr><w:tblGrid>{grid}</w:tblGrid>{"".join(trs)}</w:tbl>{TINY_P}', sum(colw), sum(heights)
