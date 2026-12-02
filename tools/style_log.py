"""HTML 편집기 「고친 기록」: 저장 직전 판과 저장한 판을 견줘 사용자가 직접 고친 것을 쌓는다(AI 가 읽고 스타일 규칙으로 정리한다).

기록:   python3 tools/style_log.py record <직전 판>.html <저장한 판>.html [--from 직전판이름] [--note 메모]
        저장한 판 폴더의 <번호 뺀 이름>.고친기록.md 에 덧붙인다. 바뀐 것이 없으면 쓰지 않는다. 편집기 저장 때 서버가 부른다.
남은 기록: python3 tools/style_log.py todo [폴더]
        「정리: 아직」인 기록을 보여 준다. AI 는 읽고 스타일/내-스타일.md 에 규칙으로 옮긴 뒤
        그 줄을 「정리: 함 (날짜, 옮긴 규칙)」으로 바꾼다.
"""
import argparse
import re
import sys
from datetime import datetime
from html import unescape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
STYLE = Path(__file__).resolve().parent.parent / "스타일" / "내-스타일.md"  # 되풀이되는 고침을 규칙으로 모으는 파일
from memo_list import load

STYLE_NAMES = {
    "size": "글자 크기", "color": "글자색", "font": "글꼴", "weight": "굵기", "align": "가로 정렬", "valign": "세로 정렬",
    "lineHeight": "줄 간격", "padding": "안쪽 여백", "fill": "채움색", "stroke": "테두리색", "strokeWidth": "테두리 두께",
    "radius": "모서리 둥글기", "headerFill": "표 머리 칸 색", "headerColor": "표 머리 글자색",
}
SKIP_SLIDE = {"memo", "marks", "objects", "id"}  # 메모·빨간 표시는 스타일 기록에서 뺀다
TODO = "정리: 아직"


def plain(s: str) -> str:
    """글 상자 html 을 읽을 글로. 줄바꿈은 ⏎ 로 보인다."""
    s = re.sub(r"<br\s*/?>|</(p|div|li)>|\n", "⏎", s or "", flags=re.IGNORECASE)
    s = unescape(re.sub(r"<[^>]+>", "", s))
    return re.sub(r"[ \t]+", " ", s).strip(" ⏎")


def cells(o: dict) -> dict:
    rows = (o.get("table") or {}).get("rows", [])
    return {(r, c): plain(cell.get("text", "")) for r, row in enumerate(rows) for c, cell in enumerate(row)}


def box(o: dict) -> str:
    return f"x{o['x']} y{o['y']} {o['w']}×{o['h']}"


def obj_changes(a: dict, b: dict) -> list[str]:
    oid, out, label = b["id"], [], plain(b.get("text", ""))[:40]
    ta, tb = a.get("text", ""), b.get("text", "")
    if plain(ta) != plain(tb):
        out += [f"- 글 바뀜 `{oid}`", f"  - 전: {plain(ta)}", f"  - 후: {plain(tb)}"]
    elif ta != tb:
        out += [f"- 글 모양(굵게·색 등 태그) 바뀜 `{oid}`", f"  - 전: `{ta[:300]}`", f"  - 후: `{tb[:300]}`"]
    sa, sb = a.get("style", {}), b.get("style", {})
    st = style_diff(sa, sb)
    if st:
        out.append(f"- 모양 바뀜 `{oid}` ({label}): {st}")
    if box(a) != box(b):
        out.append(f"- 자리·크기 바뀜 `{oid}` ({label}): {box(a)} → {box(b)}")
    return out + table_changes(a, b, oid)


def style_diff(sa: dict, sb: dict) -> str:
    return ", ".join(f"{STYLE_NAMES.get(k, k)} {sa.get(k, '없음')} → {sb.get(k, '없음')}" for k in sorted(set(sa) | set(sb)) if sa.get(k) != sb.get(k))


def table_changes(a: dict, b: dict, oid: str) -> list[str]:
    """표 칸의 글, 칸 모양(정렬·채움색 등), 열 너비·줄 높이. 같은 모양 바꿈은 한 줄로 묶는다."""
    ca, cb = cells(a), cells(b)
    out = [f"- 표 칸 [{r + 1}행 {c + 1}열] `{oid}`: {ca.get((r, c), '없음')} → {cb.get((r, c), '없음')}"
           for (r, c) in sorted(set(ca) | set(cb)) if ca.get((r, c)) != cb.get((r, c))]
    ra, rb = (a.get("table") or {}).get("rows", []), (b.get("table") or {}).get("rows", [])
    same: dict[str, list[str]] = {}
    for r, row in enumerate(rb):
        for c, cell in enumerate(row):
            old = ra[r][c].get("style", {}) if r < len(ra) and c < len(ra[r]) else None
            d = style_diff(old, cell.get("style", {})) if old is not None else ""
            if d:
                same.setdefault(d, []).append(f"{r + 1}행 {c + 1}열")
    for d, at in same.items():
        where = ", ".join(at[:6]) + (f" 외 {len(at) - 6}칸" if len(at) > 6 else "")
        out.append(f"- 표 칸 모양 바뀜 `{oid}` ({len(at)}칸: {where}): {d}")
    for k, name in (("colW", "열 너비"), ("rowH", "줄 높이")):
        va, vb = (a.get("table") or {}).get(k), (b.get("table") or {}).get(k)
        if va != vb:
            out.append(f"- 표 {name} 바뀜 `{oid}`: {va} → {vb}")
    return out


def slide_changes(a: dict, b: dict) -> list[str]:
    oa = {o["id"]: o for o in a.get("objects", [])}
    out = []
    for o in b.get("objects", []):
        if o["id"] not in oa:
            out.append(f"- 새 {o['type']} `{o['id']}`: {plain(o.get('text', ''))[:200]}")
        else:
            out += obj_changes(oa[o["id"]], o)
    ids_b = {o["id"] for o in b.get("objects", [])}
    out += [f"- 지운 {o['type']} `{i}`: {plain(o.get('text', ''))[:200]}" for i, o in oa.items() if i not in ids_b]
    for k in sorted((set(a) | set(b)) - SKIP_SLIDE):
        if a.get(k) != b.get(k):
            out.append(f"- 장 {k} 바뀜: {str(a.get(k, '없음'))[:200]} → {str(b.get(k, '없음'))[:200]}")
    return out


def doc_changes(da: dict, db: dict) -> list[str]:
    out, sa = [], {s["id"]: s for s in da["slides"]}
    for i, s in enumerate(db["slides"], 1):
        if s["id"] not in sa:
            texts = [plain(o.get("text", "")) for o in s.get("objects", [])]
            out += [f"### {i}번 장 (새 장, id `{s['id']}`)"] + [f"- 글: {t[:200]}" for t in texts if t]
            continue
        ch = slide_changes(sa[s["id"]], s)
        if ch:
            out += [f"### {i}번 장 (id `{s['id']}`)"] + ch
    ids_b = [s["id"] for s in db["slides"]]
    gone = [f"{n}번 장 `{s['id']}`" for n, s in enumerate(da["slides"], 1) if s["id"] not in ids_b]
    if gone:
        out.append("### 지운 장\n- " + ", ".join(gone))
    if [x for x in (s["id"] for s in da["slides"]) if x in ids_b] != [x for x in ids_b if x in sa]:
        out.append("### 장 순서 바뀜")
    for k in sorted((set(da) | set(db)) - {"slides", "assets", "version"}):
        if da.get(k) != db.get(k):
            out.append(f"### 문서 {k} 바뀜\n- {str(da.get(k, '없음'))[:300]} → {str(db.get(k, '없음'))[:300]}")
    return out


def log_path(html: Path) -> Path:
    base = re.sub(r"\.html?$", "", re.sub(r"^\d+_", "", html.name), flags=re.IGNORECASE)
    return html.with_name(base + ".고친기록.md")


def record(before: Path, after: Path, from_name: str, note: str) -> None:
    _, da = load(before)
    _, db = load(after)
    ch = doc_changes(da, db)
    if not ch:
        return print("바뀐 것 없음")
    p = log_path(after)
    head = "" if p.exists() else (
        f"# 고친 기록: {p.name.removesuffix('.고친기록.md')}\n\n"
        "> HTML 편집기가 저장할 때마다 직전 판과 견줘 사용자가 직접 고친 것을 덧붙입니다. 「정리: 아직」인 기록은 AI 가 읽고\n"
        f"> `{STYLE}` 에 규칙으로 옮긴 뒤 「정리: 함 (날짜, 옮긴 규칙)」으로 바꿉니다. ⏎ 는 줄바꿈입니다.\n")
    when = datetime.now().astimezone().strftime("%Y-%m-%d %H:%M")
    entry = [f"\n## {when} · {from_name or before.name} → {after.name}" + (f" ({note})" if note else ""), TODO, ""] + ch
    with p.open("a", encoding="utf-8", newline="\n") as f:
        f.write(head + "\n".join(entry) + "\n")
    print(p)


def todo(folder: Path) -> None:
    n = 0
    for p in sorted(folder.glob("*.고친기록.md")):
        heads = re.findall(r"^## (.+)\n" + TODO + "$", p.read_text(encoding="utf-8"), flags=re.MULTILINE)
        for h in heads:
            print(f"{p}: {h}")
        n += len(heads)
    print(f"정리 안 된 기록 {n}개")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("record")
    r.add_argument("before", type=Path)
    r.add_argument("after", type=Path)
    r.add_argument("--from", dest="from_name", default="")
    r.add_argument("--note", default="")
    t = sub.add_parser("todo")
    t.add_argument("folder", type=Path, nargs="?", default=Path(__file__).resolve().parent.parent / "문서")
    a = ap.parse_args()
    if a.cmd == "record":
        record(a.before, a.after, a.from_name, a.note)
    else:
        todo(a.folder)


if __name__ == "__main__":
    main()
