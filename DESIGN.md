# DESIGN.md — JCP 도면 관리

이 앱의 화면 규칙입니다. [awesome-design-md](https://github.com/VoltAgent/awesome-design-md)의 DESIGN.md 형식을 따랐고,
Linear·Figma 견본처럼 "도구는 조용하게, 도면이 주인공"을 목표로 합니다.
화면 점검은 `.claude/skills/web-design-guidelines`(Vercel Web Interface Guidelines)와 [taste-skill](https://github.com/Leonxlnx/taste-skill)의 "한 가지 체계"(버튼·카드·둥글기·고르기 칸을 한 모양으로) 규칙으로 합니다.

## 원칙

1. **도면이 주인공.** 툴바·사이드바는 흰 바탕 + 얇은 테두리. 진한 색은 지금 고른 도구와 주 버튼에만.
2. **색에는 뜻이 있다.** 파랑 = 선택·주 동작, 주황 = 기준 길이(축척), 분홍 = 자석. 다른 곳에 섞어 쓰지 않습니다.
3. **가볍게.** 웹 폰트·UI 라이브러리·큰 애니메이션은 쓰지 않습니다. 효과는 색 전환(`transition-colors`)만.

## 색상 토큰 (`src/index.css` `@theme`)

Tailwind 기본 색은 꺼 두었습니다(`--color-*: initial`). 아래 이름만 쓰세요. 예: `bg-brand-600`, `text-ink-500`.

| 토큰 | 대표 값 | 쓰는 곳 |
| --- | --- | --- |
| `ink-50`…`900` | `#f7f8fa` … `#161a24` | 글자, 테두리, 바탕. 살짝 푸른 흑연색 |
| `brand` (청사진 파랑) | `600 #2a4fe0` | 주 버튼(PDF 열기), 고른 도구, 링크, 선택 표시, 초점 테두리 |
| `ref` (줄자 주황) | `500 #f75e0f` | 기준 길이 도구, 축척 안내 |
| `snap` | `600 #db2777` | 자석 켜짐 |
| `ok` / `warn` / `danger` | `600` | 저장됨 / 주의 / 삭제·오류 |
| `desk` | `#e4e7ed` | 도면 뒤 바탕 |
| `surface` / `raised` | 흰색 (다크: `#191c24` / `#363c49`) | 카드·툴바 바탕 / 회색 칸(`bg-ink-100`) 안에서 고른 칸 |

도면 위에 그리는 측정·마크업 색(`lib/markup.js`, `lib/measure.js`, `lib/memo.js`)은 사용자가 고른 데이터라 토큰과 별개입니다.
측정 분류 색(`lib/categories.js` `CATEGORY_COLORS`)도 데이터 색이지만, 파랑·주황·분홍과 헷갈리지 않도록 청록·보라·갈색·빨강 계열만 둡니다.
색을 바꾸려면 `@theme` 값만 고치면 앱 전체에 반영됩니다.

## 다크 모드

- 홈 툴바 오른쪽 해·달 단추에서 밝게 / 어둡게 / 시스템 설정 따라가기. 이 브라우저에 저장(`pdf-measure:theme`, 기본 밝게). `lib/theme.js`, `components/ThemeMenu.jsx`.
- `<html class="dark">` 에서 `src/index.css` 의 `html.dark` 가 토큰 값을 바꿔 끼웁니다. 그래서 대부분 `dark:` 접두사 없이 그대로 맞습니다.
- 카드·툴바 바탕은 `bg-surface`(밝게=흰색). `bg-white` 는 늘 흰색이어야 하는 곳(도면 종이)만.
- 진한 회색 바탕 칩은 `bg-ink-800 text-surface`(다크에선 밝은 칩 + 어두운 글자). 도면 위 안내 말풍선·대화상자 뒤 가림막은 `bg-black/..`.
- 주 버튼 hover 는 `hover:bg-brand-press`(다크에선 더 밝게).
- 도면 종이 위와 엑셀 표는 `.theme-light` 로 늘 밝은 토큰.

## 모양

- **둥글기는 다섯 단계만**: `rounded-md`(입력 칸·작은 칩) · `rounded-lg`(버튼) · `rounded-[10px]`(회색 칸 안 버튼) · `rounded-xl`(카드·칸 묶음) · `rounded-2xl`(큰 창), 동그란 칩은 `rounded-full`. 꾸밈 없는 `rounded`(4px)는 쓰지 않습니다.
- **그림자는 `xs`~`xl`만** (`shadow-2xl`, 꾸밈 없는 `shadow` 안 씀). 다크 모드 그림자는 `index.css` 에서 클래스마다 바꿔 끼우고, `md` 이상은 옅은 테두리가 같이 그려집니다(Tailwind 가 그림자 값을 빌드 때 적어 넣어서 `--shadow-*` 만 바꾸면 안 먹음).
- **고르기 칸(세그먼트) 하나의 모양**: 바깥 `rounded-xl bg-ink-100 p-0.5`, 고른 칸 `bg-raised text-ink-900 shadow-xs`, 나머지 `text-ink-500 hover:bg-raised/60`. 홈 화면 고르기·작업 모드·오른쪽 목록 탭·Equipment 탭·단위 모두 같음. 진한 파랑 채움은 **지금 고른 도구**(왼쪽 도구 줄)와 주 버튼에만.
- **툴바는 아이콘만**: 개정·PDF 내보내기·맞춤·되돌리기도 글씨 없이 아이콘 + `data-tip` 이름표(`ToolTip.jsx`) + `aria-label`. 개정판 이름(Rev.C 등)만 아이콘 옆에 작게.
- 보조 글자 `text-ink-400` 은 흰 바탕 대비 3:1 넘게 맞춰 둠. 빈 목록 안내 같은 읽어야 하는 글은 `text-ink-500`.
- 고른 도구(왼쪽 도구 줄)는 `bg-brand-600 text-white`, 기준 길이는 `bg-ref-500`.
- 카드: `bg-surface ring-1 ring-ink-200 shadow-xs` (목록 카드도 같은 모양, 다크 모드에서 테두리가 보이게). 큰 그림자는 떠 있는 창(대화상자, 메모장)에만.
- 홈 바탕: `.bg-grid`(옅은 모눈, 도면 용지 느낌).
- 숫자: `tabular-nums`.

## 접근성·사용성 (Web Interface Guidelines에서 고른 것)

- 키보드 초점은 `:focus-visible` 파란 테두리(전역).
- 아이콘만 있는 버튼은 `aria-label`, 켜고 끄는 버튼은 `aria-pressed`.
- `prefers-reduced-motion`이면 전환 효과를 끔.
- `transition: all` 쓰지 않기, 애니메이션은 `transform`/`opacity`만.

## 화면 구조 (2026-11 개편)

- **홈**: 툴바의 화면 고르기(`components/HomeNav.jsx`) — 홈 현황판(`HomeDashboard.jsx`) · Equipment 표(`HomeEquipment.jsx`) · 도면 폴더 · 달력(`Calendar.jsx` `full`). 지금 화면은 이 탭 동안만 기억(`sessionStorage pdf-measure:home-view`).
- **도면 화면**: 위 가운데 작업 모드(보기 · Equipment · 측정 · 마크업, `lib/workMode.js`). 모드가 왼쪽 세로 도구 줄(`ToolRail`)과 오른쪽 목록 탭을 정합니다. 단축키로 도구를 고르면 모드도 따라갑니다. 도면을 열면 늘 Equipment 모드로 시작합니다(`START_MODE`).
- **마크업 설정 바**: 오른쪽 목록이 열려 있고 넓은 화면(lg 이상)이면 목록 탭 아래에 붙고, 아니면 툴바 아래에 뜹니다 (`MarkupStyleBar docked`).
- **좁은 화면(lg 미만, 아이패드 세로)**: 오른쪽 목록은 아래에서 올라오는 시트(45% ↔ 85%).
- **찾기·명령 창**: 어디서든 ⌘K / Ctrl+K (`SearchPanel` + App `commands`). 도면 안 명령은 `jcp:command` 이벤트로 열린 Workspace 에 전합니다.
- 홈 '이어서 보기' 첫 쪽 그림은 도면을 열 때 만들어 이 브라우저에 보관(`lib/thumbs.js`).

## Equipment 상태 표시 (2026-12)

- 상태는 어디서나 **같은 색 + 같은 모양**(`components/StatusMark.jsx`, 색·모양은 `lib/instrument.js` `INST_STATUSES`).
  Not Installed ○ · Hook-up ▲ · Cable Pulling ■ · Termination ◆ · Loop Check ✓. 색을 구분하기 어려워도 모양으로 알아봅니다.
- 목록·표의 상태는 `StatusChip`(옅은 상태 색 바탕 + 모양 + 이름). 색 점(`rounded-full` 동그라미)을 새로 만들지 말고 `StatusMark` 를 쓰세요.
- 도면 위 Equipment 박스는 왼쪽 아래 안쪽에 같은 모양을 작게 그립니다(`MeasurementShape` `inst-status`).

## 카드 자리·되돌리기 알림 (2026-12)

- 카드(메모·Equipment) 자리는 머리줄의 **자리 단추 하나**(`MemoPanel` `PlaceMenu`): 오른쪽 · 아래 · 띄워 두기(여러 개) · 새 창. Workspace `placeMemo`.
- 지우기·여러 개 만들기·도면 지우기·상태 일괄 변경 뒤에는 화면 아래 가운데 **되돌리기 알림**(`components/UndoToast.jsx`, 6초, 마우스를 올리면 멈춤). 새 지우기 동작을 만들면 같은 알림을 띄우세요.

## 도면 폴더 화면 (2026-12)

- 넓은 화면(lg 이상)은 **왼쪽 폴더 나무**(`Library.jsx` `FolderTree`, 펼침 상태 `localStorage pdf-measure:folder-tree-open`) + 오른쪽 지금 폴더(경로 · 이름 · 하위 폴더 카드 · 도면 줄). 좁은 화면은 나무 없이 경로 줄로 오갑니다.
- 폴더 그림은 색이 채워진 `FolderGlyph`(뒤판 살짝 어둡게). 작은 줄 안 아이콘은 예전 선 그림 `FolderIcon`.
- 폴더 순서는 폴더 카드나 왼쪽 나무 줄을 끌어서 바꿈(마우스 5px, 터치 0.35초 꾹). 나무는 같은 상위 폴더 안에서만(`useDragReorder` axis y).
- 폴더 동작(이름·색상, 하위 폴더, 삭제)은 늘 보이는 **⋯ 메뉴**(`FolderMenu`) — 마우스 올리기에 기대지 않아 아이패드에서도 됨. 도면 줄 단추도 `pointer-coarse` 에선 늘 보임.
- 샘플 도면 열기·휴지통은 폴더 나무 바로 아래(`Library` `side`, 왼쪽 칸 통째로 sticky). 좁은 화면은 목록 맨 아래.
- 도면 줄 순서: 최근 연 순 / 이름 순(번호 순 비교, `pdf-measure:docs-sort`).
