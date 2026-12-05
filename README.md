# 졸업 이수 현황 (graduation)

과목 블록을 1-1 ~ 4-2 학기와 계절학기에 끌어다 놓으며 졸업 계획을 세우는 웹 프로그램.

## 폴더 구조

```
data/
  raw/                     ← 사람이 고치는 원본 (엑셀로 열 수 있는 CSV)
    major_curriculum.csv   주전공 교육과정 (2025 교육과정표)
    liberal_arts.csv       기초교양 과목 + 핵심교양/자유교양/일반선택 자리표시 블록
    minor_curriculum.csv   문화예술경영학 부전공 A/B그룹 과목
    descriptions.csv       교과목 설명 (2026 교과목설명 PDF)
  courses.json             ← 스크립트가 만든 결과 (웹페이지가 읽음)
  requirements.json        ← 스크립트가 만든 결과 (졸업요건)
scripts/
  build_data.py            CSV → JSON 변환 (pandas)
```

## 데이터 다시 만들기

```
pip install pandas
python scripts/build_data.py
```

## courses.json 항목 설명

| 키 | 뜻 |
|---|---|
| `id` | 과목 고유번호 (c001 ...) |
| `category` | 주전공 기준 이수구분 (전공선택, 기초교양, 일반선택 ...) |
| `minor_group` | 부전공 그룹 `"A"` / `"B"` / `null` |
| `required` | 필수 과목이면 `true` |
| `years` / `semesters` | 권장 학년 / 개설 학기 (1, 2) |
| `prerequisites` | 선수과목 id 목록 |
| `placeholder` | `true`면 실제 과목이 아닌 영역 블록 (예: 핵심교양(소통)) |

## 화면 (index.html)

| 파일 | 하는 일 |
|---|---|
| `index.html` | 화면 뼈대 (과목 목록, 8개 학기 칸, 졸업요건 현황, 설명 팝업) |
| `style.css` | 모양과 색 |
| `app.js` | JSON 읽기, 드래그(SortableJS), 저장(localStorage), 졸업요건 계산 |

- 과목 블록을 학기 칸으로 끌어다 놓아요. 빼려면 블록에 마우스를 올려 ✕를 누르거나, 왼쪽 목록으로 다시 끌어 놓으면 돼요.
- 핵심교양·자유교양·일반선택 같은 영역 블록은 여러 번 꺼내 쓸 수 있어요.
- 블록을 클릭하면 과목 설명이 나와요.
- 1학기에만 열리는 과목은 2학기 칸에, 2학기 과목은 1학기 칸에 놓을 수 없어요(계절학기는 제한 없음). 과목 팝업의 "학기 제한 풀기"를 체크하면 그 과목은 아무 학기에나 놓을 수 있어요. 선이수 과목이 더 앞 학기에 있어야 놓을 수 있어요(계절학기는 4-2 다음으로 계산). 나중에 선이수 과목을 빼거나 옮기면 지우지 않고 ⚠ 경고만 보여요.
- 학기에 놓은 핵심교양 같은 영역 블록은 ✎를 눌러 실제로 들은 과목 이름을 바로 쓸 수 있어요(Enter로 저장, 비우면 원래 이름).
- 목록에 없는 핵심교양·자유교양 과목은 **+ 교양 과목 직접 추가**로 이름·학점·구분을 넣어 만들 수 있어요(브라우저에 저장, 설명 팝업에서 삭제).
- 학기에 놓은 블록을 눌러 받은 성적(A+ ~ F, P, N)을 고르면 블록 오른쪽에 색깔로 표시되고, 학기 평점·전체 평점·전공 평점(4.5 만점)이 계산돼요.
- 배치 상태는 브라우저(localStorage)에 저장돼서 새로고침해도 남아요.

### 내 컴퓨터에서 열어 보기

`index.html`을 더블클릭하면 JSON을 못 읽어요(브라우저 보안 규칙). 대신:

- VS Code 확장 **Live Server** 설치 → `index.html` 오른쪽 클릭 → *Open with Live Server*
- 또는 터미널에서 `python -m http.server` 실행 후 http://localhost:8000 접속

### 파일을 고칠 때

`app.js`나 `style.css`를 고치면 `index.html` 안의 `?v=10` 숫자를 1 올려 주세요. 안 그러면 브라우저가 예전 파일을 기억해서 새 화면과 안 맞을 수 있어요.

배치·성적은 브라우저(localStorage)에 저장되고, 페이지를 열 때마다 `graduation-backup`에 한 번 더 백업돼요.
