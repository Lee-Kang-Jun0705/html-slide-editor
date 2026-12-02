"""워드 「장 모양 그대로」 내보내기용 글 문단 XML. 글상자 안과 표 칸 안에서 함께 쓴다."""
from __future__ import annotations

from xml.sax.saxutils import escape

from docx_slide_shape import mix
from export_common import parse_text

JC = {'left': 'left', 'center': 'center', 'right': 'right', 'justify': 'both'}


def run_xml(r: dict, mult: float, under: str | None) -> str:
    """글 조각 하나(w:r). 속성은 스키마 순서대로 쓴다."""
    f = escape(r['font'], {'"': '&quot;'})
    size = r['size'] * 0.75
    pr = [f'<w:rFonts w:ascii="{f}" w:hAnsi="{f}" w:eastAsia="{f}" w:cs="{f}"/>']
    if r.get('bold'):
        pr.append('<w:b/><w:bCs/>')
    if r.get('italic'):
        pr.append('<w:i/><w:iCs/>')
    if r.get('strike'):
        pr.append('<w:strike/>')
    if r.get('color'):
        pr.append(f'<w:color w:val="{mix(r["color"], r.get("alpha", 1.0) * mult, under)}"/>')
    if r.get('spacing'):
        pr.append(f'<w:spacing w:val="{int(r["spacing"] * size * 20)}"/>')
    pr.append(f'<w:sz w:val="{max(2, round(size * 2))}"/><w:szCs w:val="{max(2, round(size * 2))}"/>')
    if r.get('underline'):
        pr.append('<w:u w:val="single"/>')
    if r.get('sup') or r.get('sub'):
        pr.append(f'<w:vertAlign w:val="{"superscript" if r.get("sup") else "subscript"}"/>')
    return f'<w:r><w:rPr>{"".join(pr)}</w:rPr><w:t xml:space="preserve">{escape(r["text"])}</w:t></w:r>'

