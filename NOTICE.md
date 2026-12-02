# 함께 들어 있는 다른 사람의 자료

이 저장소의 편집기 코드는 MIT 라이선스입니다(`LICENSE`). 아래 자료는 만든 곳이 따로 있고, 각자의 라이선스를 따릅니다.

## 글꼴 41종 (`web/fonts/`)

- 모두 SIL Open Font License 1.1(OFL) 글꼴입니다. 공식 배포 파일을 줄이거나 형식을 바꾸지 않고 그대로 넣었습니다.
- Pretendard: https://github.com/orioncactus/pretendard 공식 배포본 v1.3.9 의 `web/variable/woff2/PretendardVariable.woff2`
- 나머지 40종: https://github.com/google/fonts 저장소 `ofl/<글꼴 폴더>` 의 ttf 파일
- 글꼴마다 폴더가 있고 그 안에 라이선스 원문이 있습니다(Pretendard 는 `LICENSE.txt`, 나머지는 `OFL.txt`). 글꼴 이름·굵기 목록은 `web/data/fonts.json`, 안내는 `web/fonts/라이선스-안내.txt` 에 있습니다.
- 편집기로 저장한 HTML 파일에는 그 문서가 쓰는 글꼴 파일이 함께 들어갑니다. OFL 은 글꼴을 문서에 넣어 배포하는 것을 허용합니다.

## 디자인 팩 100개의 색·글꼴 값 (`web/data/packs.json`)

- 출처: https://github.com/epoko77-ai/design-diversity (MIT). 팩의 이름·분위기·색·글꼴 값(tokens)을 편집기 테마로 바꿔 담았습니다(`tools/extract-packs.py`). 글자색은 읽기 쉽도록 명암비를 보정한 팩이 있습니다.
- 원 저장소의 미리보기 그림은 넣지 않았습니다. 원 저장소 라이선스가 적용 범위를 명세·토큰·문서로 적어 두었기 때문입니다. 그림이 없으면 편집기는 팩의 색으로 채운 칸을 보여 줍니다.
- 실제 기업·기관 이름이 든 팩은 공개된 디자인 방식을 참고한 것일 뿐입니다. 그 이름과 로고는 각 소유자의 상표이고, 이 저장소는 로고나 고유 자산을 담고 있지 않습니다. 팩을 쓸 때 그 이름이나 로고를 내 자료에 넣지 마세요.

원 저장소의 라이선스 고지:

```
MIT License

Copyright (c) 2026 Design Diversity contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
