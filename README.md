# 졸업 수강계획 (graduation)

과목 블록을 1-1 ~ 4-2 학기에 끌어다 놓으며 졸업 계획을 세우는 웹 프로그램.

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
