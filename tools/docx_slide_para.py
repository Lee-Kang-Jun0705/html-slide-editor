"""워드 「장 모양 그대로」용 문단(w:p) XML. 글상자 안과 표 칸 안에서 함께 쓴다."""
from __future__ import annotations

from docx_slide_text import JC, run_xml
from export_common import parse_text

TINY_P = ('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>'
          '<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>')


def para_xml(para: dict, base: dict, align: str, lh: float, mult: float, under: str | None) -> str:
    """문단 하나: 줄 간격은 pt 로 고정해 브라우저 줄 높이와 맞춘다."""
    runs = [r for r in para['runs'] if not r.get('br')]
    size = max([r['size'] for r in runs] or [base['size']])
    line = max(20, round(size * (para.get('lh') or lh) * 15))
    ind, body = '', ''
    li = para.get('list')
    if li:
        ind = f'<w:ind w:left="{450 * (li["level"] + 1)}" w:hanging="390"/>'
        mark = f"{li['n']}." if li['kind'] == 'ol' else '•'
        body += run_xml({**(runs[0] if runs else base), 'bold': False, 'text': mark}, mult, under) + '<w:r><w:tab/></w:r>'
    for r in para['runs']:
        body += '<w:r><w:br/></w:r>' if r.get('br') else run_xml(r, mult, under)
    end = '' if runs else f'<w:rPr><w:sz w:val="{max(2, round(base["size"] * 1.5))}"/></w:rPr>'
    jc = JC.get(para.get('align') or align, 'left')
    return (f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="{line}" w:lineRule="exact"/>{ind}'
            f'<w:jc w:val="{jc}"/>{end}</w:pPr>{body}</w:p>')


def text_body(req, html: str, base: dict, lh: float, align: str, mult: float, under: str | None, pre: bool = True) -> str:
    """글 HTML → 문단들(w:p 이어 붙인 문자열)."""
    paras = parse_text(req, html, base, pre) or [{'runs': [], 'align': None, 'lh': None, 'list': None}]
    return ''.join(para_xml(p, base, align, lh, mult, under) for p in paras)
