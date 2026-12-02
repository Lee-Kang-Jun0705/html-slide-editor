"""편집기 문서(HTML)에서 사용자가 적은 「고칠 점 메모」와 「빨간 표시」를 뽑아 보여 준다(Claude 가 읽고 고칠 때 쓴다).

읽기:   python3 tools/memo_list.py 문서/<파일>.html [--all] [--json] [--text 300]
        기본은 안 고친 것만. --all 이면 고친 표시(done)도.
고침 표시: python3 tools/memo_list.py 문서/<원본>.html --done 9:1 "제목을 쉬운 말로 바꿈" --out 문서/<새 판>.html
        9번 장 1번 표시에 고친 내용을 적어 새 판으로 쓴다(--out 이 원본과 같으면 거부). 편집기에서 초록 네모로 보인다.
md 쓰기: python3 tools/memo_list.py 문서/<파일>.html --md
        같은 폴더에 <파일>.메모.md(어떤 AI 든 읽고 고칠 수 있는 안내+메모)를 쓴다. 편집기 저장 때 서버가 자동으로 부른다.
"""
import argparse
import json
import re
import sys
from html import unescape
from pathlib import Path

DOC_RE = re.compile(r'(<script type="application/json" id="he-doc">)(.*?)(</script>)', re.S)


def load(path: Path) -> tuple[str, dict]:
    t = path.read_text(encoding="utf-8")
    m = DOC_RE.search(t)
    if not m:
        sys.exit(f"편집기 문서가 아닙니다: {path}")
    return t, json.loads(m.group(2))


def save(text: str, doc: dict, out: Path) -> None:
    """편집기 io.js embed 와 같게 < 와 줄 구분 문자를 바꿔 넣는다."""
    s = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    s = s.replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    out.write_text(DOC_RE.sub(lambda m: m.group(1) + s + m.group(3), text, count=1), encoding="utf-8")


def obj_text(o: dict) -> str:
    out = []
    for k in ("text", "html"):
        if o.get(k):
            s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", o[k], flags=re.S)
            out.append(unescape(re.sub(r"<[^>]+>", " ", s)))
    for row in (o.get("table") or {}).get("rows", []):
        out.extend(c.get("text", "") for c in row)
    for c in o.get("children", []):
        out.append(obj_text(c))
    return re.sub(r"\s+", " ", " / ".join(x for x in out if x.strip())).strip()


def covered(slide: dict, m: dict) -> list[dict]:
    """표시 네모와 겹치는 글 객체(겹친 넓이가 큰 순)."""
    hits = []
    for o in slide.get("objects", []):
        ox = max(0, min(m["x"] + m["w"], o["x"] + o["w"]) - max(m["x"], o["x"]))
        oy = max(0, min(m["y"] + m["h"], o["y"] + o["h"]) - max(m["y"], o["y"]))
        if ox * oy > 0 and obj_text(o):
            hits.append({"id": o["id"], "겹침": round(ox * oy / max(1, m["w"] * m["h"]), 2), "글": obj_text(o)})
    return sorted(hits, key=lambda h: -h["겹침"])


def collect(doc: dict, show_all: bool, n: int) -> list[dict]:
    rows = []
    for i, s in enumerate(doc["slides"], 1):
        marks = [
            {"번호": k, "id": m["id"], "자리": [m["x"], m["y"], m["w"], m["h"]], "메모": m.get("text", ""),
             "고침": m.get("done", ""), "걸친 글": [{**h, "글": h["글"][:n]} for h in covered(s, m)]}
            for k, m in enumerate(s.get("marks", []), 1)
            if show_all or not m.get("done")
        ]
        if marks or s.get("memo", "").strip():
            rows.append({"장": i, "id": s.get("id"), "장 메모": s.get("memo", ""), "표시": marks})
    return rows


def show(name: str, total: int, rows: list[dict]) -> None:
    print(f"{name}: 전체 {total}장 중 메모 있는 장 {len(rows)}개")
    for r in rows:
        print(f"\n== {r['장']}번 장 (id {r['id']})")
        if r["장 메모"]:
            print(f"장 메모: {r['장 메모']}")
        for m in r["표시"]:
            x, y, w, h = m["자리"]
            print(f"  [{m['번호']}] 자리 x{x} y{y} 너비{w} 높이{h}{'  (고침: ' + m['고침'] + ')' if m['고침'] else ''}")
            print(f"      메모: {m['메모'] or '(글 없음)'}")
            for c in m["걸친 글"][:3]:
                print(f"      걸친 글 {c['id']} 겹침 {c['겹침']}: {c['글']}")


def md_path(html: Path) -> Path:
    return html.with_name(re.sub(r"\.html?$", "", html.name, flags=re.IGNORECASE) + ".메모.md")


MD_HEAD = """# 고칠 점 메모: {name}

> 이 파일은 HTML 편집기가 「{name}」을 저장할 때 자동으로 다시 만듭니다. 여기를 고쳐도 반영되지 않습니다. 고칠 것은 HTML 입니다.

전체 {total}장 · 안 고친 메모가 있는 장 {n}개 · 안 고친 빨간 표시 {marks}개 · 이미 고친 표시 {done}개

## 고치는 방법 (어떤 AI 든 이대로)

0. 고치기 전에 스타일 파일 `{style}` 이 있으면 읽고 그 규칙(문체·줄바꿈·글자 크기·디자인)대로 고칩니다. 같은 폴더의 `{stem}.고친기록.md` 에 「정리: 아직」인 기록이 있으면 사용자가 직접 고친 내용이니 함께 읽고 같은 방향으로 고칩니다.
1. 장 내용은 HTML 안 `<script type="application/json" id="he-doc">` 의 JSON 하나에 모두 있습니다. 화면은 열 때마다 이 JSON 으로 다시 그리므로 이 JSON 만 고치면 됩니다. JSON 안의 `<` 는 `\\u003c` 로 적혀 있으니 쓸 때도 그렇게 바꿔 넣습니다.
2. `slides[장번호-1]` 이 그 장입니다. 장 안 `objects[]` 가 글 상자·그림이고, 각 객체에 `id`, 자리 `x y w h`(장 크기 1280×720), 글 `text` 또는 `html` 이 있습니다. 아래 「걸친 글」의 id 로 고칠 객체를 찾습니다.
3. 원본은 덮어쓰지 않습니다. 같은 폴더에 이름 맨 앞 번호를 하나 올린 새 판(예: `{nextname}`)으로 저장합니다.
4. 고친 빨간 표시에는 `marks[k].done` 에 고친 내용을 한 줄로 적습니다. 편집기에서 초록 네모와 「Claude 가 고침: …」으로 보입니다. 도구로 적으려면:
   `python3 {tool} <원본>.html --done 장:표시 "고친 내용" --out <새 판>.html` (새 판의 메모 md 도 함께 만듭니다)
5. 장 메모(`slides[i].memo`)에는 고침 칸이 없습니다. 장 메모는 지우지 말고 그대로 두고, 고친 내용은 보고에 장 번호별로 적습니다.
6. 메모에 없는 내용은 고치지 않습니다. 사실·숫자·사례를 지어내지 않습니다. 고친 뒤 무엇을 어떻게 바꿨는지 장·표시 번호별로 보고합니다.
"""


def next_name(html: Path) -> str:
    """같은 폴더에서 같은 이름의 가장 큰 번호 + 1 (서버 nextName 과 같은 규칙)."""
    base = re.sub(r"^\d+_", "", html.name)
    nums = [int(m.group(1)) for f in html.parent.iterdir() if (m := re.match(r"^(\d+)_(.*)$", f.name)) and m.group(2) == base]
    return f"{max(nums, default=0) + 1}_{base}"


def write_md(html: Path, doc: dict, n: int = 500) -> Path:
    rows, every = collect(doc, False, n), collect(doc, True, n)
    open_marks = sum(len(r["표시"]) for r in rows)
    done = [(r["장"], m) for r in every for m in r["표시"] if m["고침"]]
    out = [MD_HEAD.format(stem=re.sub(r"\.html?$", "", re.sub(r"^\d+_", "", html.name), flags=re.IGNORECASE), name=html.name, total=len(doc["slides"]), n=len(rows), marks=open_marks, done=len(done),
                          nextname=next_name(html), tool=Path(__file__).resolve(),
                          style=Path(__file__).resolve().parent.parent / "스타일" / "내-스타일.md")]
    out.append("## 고칠 곳\n")
    if not rows:
        out.append("남은 메모 없음\n")
    for r in rows:
        out.append(f"### {r['장']}번 장 (slides[{r['장'] - 1}], id `{r['id']}`)\n")
        if r["장 메모"].strip():
            out.append(f"- 장 메모: {r['장 메모'].strip()}")
        for m in r["표시"]:
            x, y, w, h = m["자리"]
            out.append(f"- 빨간 표시 {m['번호']} (marks[{m['번호'] - 1}], 자리 x{x} y{y} 너비{w} 높이{h}): {m['메모'] or '(글 없음)'}")
            for c in m["걸친 글"][:3]:
                out.append(f"  - 걸친 글 `{c['id']}` (겹침 {c['겹침']}): {c['글']}")
        out.append("")
    if done:
        out.append("## 이미 고친 표시\n")
        out.extend(f"- {si}번 장 표시 {m['번호']}: {m['메모'] or '(글 없음)'} → 고침: {m['고침']}" for si, m in done)
        out.append("")
    p = md_path(html)
    tmp = p.with_name(p.name + ".저장중")
    tmp.write_text("\n".join(out), encoding="utf-8")
    tmp.replace(p)
    return p


def mark_done(path: Path, spec: str, note: str, out: Path) -> None:
    if out.resolve() == path.resolve():
        sys.exit("--out 이 원본과 같습니다. 새 판 이름(번호 앞에)으로 주세요")
    text, doc = load(path)
    si, mi = (int(x) for x in spec.split(":"))
    m = doc["slides"][si - 1]["marks"][mi - 1]
    m["done"] = note
    save(text, doc, out)
    print(f"{si}번 장 {mi}번 표시 고침 기록 → {out} (메모 md: {write_md(out, doc).name})")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("file", type=Path)
    ap.add_argument("--all", action="store_true", help="고친 표시도 보이기")
    ap.add_argument("--json", action="store_true", help="JSON 으로 출력")
    ap.add_argument("--text", type=int, default=300, help="걸친 글을 몇 자까지 보일지")
    ap.add_argument("--done", nargs=2, metavar=("장:표시", "고친내용"), help="고친 내용 적기(--out 필요)")
    ap.add_argument("--out", type=Path, help="--done 결과를 쓸 새 판 경로")
    ap.add_argument("--md", action="store_true", help="같은 폴더에 <파일>.메모.md 쓰기")
    a = ap.parse_args()
    if a.done:
        if not a.out:
            sys.exit("--done 에는 --out 이 필요합니다")
        return mark_done(a.file, a.done[0], a.done[1], a.out)
    _, doc = load(a.file)
    if a.md:
        return print(write_md(a.file, doc))
    rows = collect(doc, a.all, a.text)
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
    else:
        show(a.file.name, len(doc["slides"]), rows)


if __name__ == "__main__":
    main()
