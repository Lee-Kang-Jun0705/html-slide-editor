"""워드 「장 모양 그대로」 내보내기용 XML 조각: 단위 바꾸기, 채움·선·그림자·도형 틀.

글 문단·표는 docx_slide_text.py, 쪽 조립은 docx_slide.py 가 맡는다. 값은 모두 문자열 조각으로 낸다.
"""
from __future__ import annotations

EMU = 9525  # 1px
NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
      'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
      'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"')


def emu(px: float) -> int:
    return int(round(px * EMU))


def twips(px: float) -> int:
    """px → 워드 단위(1/20 pt). 1px = 0.75pt."""
    return int(round(px * 15))


def alpha_xml(alpha: float) -> str:
    return f'<a:alpha val="{int(round(max(0.0, alpha) * 100000))}"/>' if alpha < 0.999 else ''


def fill_xml(hexcol: str | None, alpha: float = 1.0) -> str:
    if not hexcol:
        return '<a:noFill/>'
    return f'<a:solidFill><a:srgbClr val="{hexcol}">{alpha_xml(alpha)}</a:srgbClr></a:solidFill>'


def line_xml(hexcol: str | None, alpha: float, width_px: float, dash: bool = False) -> str:
    if not hexcol or not width_px:
        return '<a:ln><a:noFill/></a:ln>'
    dash_xml = '<a:prstDash val="dash"/>' if dash else ''
    return f'<a:ln w="{emu(width_px)}">{fill_xml(hexcol, alpha)}{dash_xml}<a:miter lim="800000"/></a:ln>'


def shadow_xml(blur_px: float, mult: float = 1.0) -> str:
    """편집기 그림자 `0 s/2 px s px rgba(0,0,0,.28)` 에 맞춘 바깥 그림자."""
    return (f'<a:effectLst><a:outerShdw blurRad="{emu(blur_px)}" dist="{emu(blur_px / 2)}" dir="5400000" algn="t" '
            f'rotWithShape="0"><a:srgbClr val="000000">{alpha_xml(0.28 * mult)}</a:srgbClr></a:outerShdw></a:effectLst>')


