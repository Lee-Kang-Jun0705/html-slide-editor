"""워드 「장 모양 그대로」용 도형 조각: 도형 틀·크기·떠 있는 개체(앵커)·글상자 속성."""
from __future__ import annotations

from xml.sax.saxutils import escape

from docx_slide_xml import emu

WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
ANCHOR = {'top': 't', 'middle': 'ctr', 'bottom': 'b'}


class Ids:
    """문서 전체에서 겹치지 않는 개체 번호(docPr id)와 겹침 순서(relativeHeight)."""

    def __init__(self) -> None:
        self.n, self.z = 0, 251658240

    def next(self) -> tuple[int, int]:
        self.n += 1
        self.z += 1
        return self.n, self.z


def geom_xml(kind: str, radius: float = 0, w: float = 1, h: float = 1) -> str:
    """도형 틀: rect·roundRect·ellipse·line. 둥근 정도는 짧은 변에 대한 비율(최대 0.5)."""
    if kind == 'roundRect':
        val = int(min(0.5, radius / max(1.0, min(w, h))) * 100000)
        return f'<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val {val}"/></a:avLst></a:prstGeom>'
    return f'<a:prstGeom prst="{kind}"><a:avLst/></a:prstGeom>'


def xfrm_xml(w: float, h: float, rot: float = 0) -> str:
    """위치는 앵커가 갖고, 여기서는 크기와 회전만 적는다."""
    r = f' rot="{int(round((rot % 360) * 60000))}"' if rot % 360 else ''
    return f'<a:xfrm{r}><a:off x="0" y="0"/><a:ext cx="{emu(w)}" cy="{emu(h)}"/></a:xfrm>'


def mix(hexcol: str, alpha: float, under: str | None) -> str:
    """투명한 글자색을 바탕색과 섞어 단색으로(워드 글자는 투명도가 약하다)."""
    if alpha >= 0.98 or not hexcol:
        return hexcol
    base = under or 'FFFFFF'
    return ''.join(f'{round(int(hexcol[i:i + 2], 16) * alpha + int(base[i:i + 2], 16) * (1 - alpha)):02X}' for i in (0, 2, 4))


def body_xml(pad_px: float, valign: str) -> str:
    p, v = emu(pad_px), (0 if valign == 'middle' else emu(pad_px))  # 가운데 맞춤은 위·아래 여백이 상쇄되므로 0
    return (f'<wps:bodyPr vert="horz" wrap="square" lIns="{p}" tIns="{v}" rIns="{p}" bIns="{v}" '
            f'anchor="{ANCHOR.get(valign, "t")}" anchorCtr="0"><a:noAutofit/></wps:bodyPr>')
