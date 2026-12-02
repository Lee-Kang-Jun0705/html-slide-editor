"""워드 쪽 설정(장 크기·여백 0)과 발표자 메모(숨김 글)."""
from __future__ import annotations

from xml.sax.saxutils import escape

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.shared import Emu

from docx_slide_xml import NS, emu


def setup_doc(req):
    doc = Document()
    sec = doc.sections[0]
    sec.orientation = WD_ORIENT.LANDSCAPE
    sec.page_width, sec.page_height = Emu(emu(req.size['w'])), Emu(emu(req.size['h']))
    sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = Emu(0)
    sec.header_distance = sec.footer_distance = Emu(0)
    return doc


def notes_para(text: str) -> str:
    """발표자 메모: 쪽에는 안 보이는 숨김 글. 개체 문단에 같이 두면 문단째 숨겨져 개체가 사라지므로 따로 둔다."""
    body = '<w:br/>'.join(f'<w:t xml:space="preserve">{escape(t)}</w:t>' for t in ('메모: ' + text).split('\n'))
    return (f'<w:p {NS}><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>'
            f'<w:r><w:rPr><w:vanish/></w:rPr>{body}</w:r></w:p>')
