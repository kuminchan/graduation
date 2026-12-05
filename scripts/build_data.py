"""
과목 원본 CSV(data/raw/) 를 읽어서 웹페이지가 쓸 JSON 파일 2개를 만드는 스크립트.

  만들어지는 파일
  - data/courses.json      : 과목 목록 (블록 하나 = 과목 하나)
  - data/requirements.json : 졸업요건

  실행 방법 (graduation 폴더에서)
      python scripts/build_data.py

과목을 고치고 싶으면 JSON을 직접 고치지 말고 data/raw/ 의 CSV를 엑셀로 고친 뒤
이 스크립트를 다시 실행하세요. 그래야 원본과 결과가 항상 같아집니다.
"""

import json
from pathlib import Path

import pandas as pd

# 이 파일(scripts/build_data.py)의 한 단계 위 폴더 = 저장소 최상위 폴더
ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data"


# ---------------------------------------------------------------
# 1. 작은 도우미 함수들
# ---------------------------------------------------------------
def parse_years(text):
    """'1' -> [1],  '2-4' -> [2, 3, 4]"""
    text = str(text).replace("~", "-")
    if "-" in text:
        start, end = text.split("-")
        return list(range(int(start), int(end) + 1))
    return [int(text)]


def parse_semesters(text):
    """'전학기' -> [1, 2],  '1학기' -> [1],  '2학기' -> [2]"""
    if text == "전학기":
        return [1, 2]
    return [int(text[0])]


def clean(value):
    """CSV의 빈 칸(pandas에서는 NaN)을 None(JSON의 null)으로 바꾼다."""
    return None if pd.isna(value) else value


# ---------------------------------------------------------------
# 2. CSV 읽기  (utf-8-sig = 엑셀에서 저장한 한글 CSV도 잘 읽히는 인코딩)
# ---------------------------------------------------------------
major = pd.read_csv(RAW / "major_curriculum.csv", encoding="utf-8-sig", dtype=str)
liberal = pd.read_csv(RAW / "liberal_arts.csv", encoding="utf-8-sig", dtype=str)
minor = pd.read_csv(RAW / "minor_curriculum.csv", encoding="utf-8-sig", dtype=str)
desc = pd.read_csv(RAW / "descriptions.csv", encoding="utf-8-sig", dtype=str)

# 과목 설명 PDF와 교육과정 PDF에서 이름이 조금 다른 과목 맞춰주기
desc["과목명"] = desc["과목명"].replace({"디지털전환과e-비즈니스": "디지털전환과e-비즈니스개론"})

major["출처"] = "주전공"
liberal["출처"] = "교양"
minor["출처"] = "부전공"

# ---------------------------------------------------------------
# 3. 세 표를 하나로 합치기
#    - 주전공 + 교양 표를 먼저 위아래로 붙이고 (concat)
#    - 부전공 표에서는 '그룹' 열만 과목명 기준으로 옆에 붙인다 (merge)
#    - 부전공에만 있는 과목(예: 디지털마케팅세미나)은 따로 아래에 붙인다
# ---------------------------------------------------------------
base = pd.concat([major, liberal], ignore_index=True)

base = base.merge(minor[["과목명", "그룹"]], on="과목명", how="left")

minor_only = minor[~minor["과목명"].isin(base["과목명"])].copy()
# 부전공에만 있는 과목은 AI빅데이터융합경영학과 졸업학점에선 '일반선택'으로 들어간다
minor_only["이수구분"] = "일반선택"
courses = pd.concat([base, minor_only], ignore_index=True)

# 과목 설명(영문명, 설명) 붙이기
courses = courses.merge(desc, on="과목명", how="left")

# 과목마다 짧은 id 붙이기: c001, c002, ...
courses["id"] = [f"c{i:03d}" for i in range(1, len(courses) + 1)]
name_to_id = dict(zip(courses["과목명"], courses["id"]))

# 선수과목 이름이 실제 과목 목록에 있는지 확인 (오타 찾기용)
for name, pre in zip(courses["과목명"], courses["선수과목"]):
    if pd.notna(pre) and pre not in name_to_id:
        print(f"[경고] '{name}'의 선수과목 '{pre}'을(를) 과목 목록에서 찾을 수 없음")

# ---------------------------------------------------------------
# 4. courses.json 만들기
# ---------------------------------------------------------------
records = []
for _, row in courses.iterrows():
    pre = clean(row["선수과목"])
    is_placeholder = row["과목명"].startswith("핵심교양(") or row["과목명"] in ("자유교양", "일반선택")
    records.append({
        "id": row["id"],
        "name": row["과목명"],
        "name_en": clean(row["영문명"]),
        "credits": int(row["학점"]),
        "category": row["이수구분"],           # 주전공 기준 이수구분
        "minor_group": clean(row["그룹"]),     # 문화예술경영학 부전공 그룹: "A" / "B" / null
        "required": row["필수"] == "O",
        "years": parse_years(row["학년"]),       # 권장 학년
        "semesters": parse_semesters(row["학기"]),  # 개설 학기
        "prerequisites": [name_to_id[pre]] if pre in name_to_id else [],
        "description": clean(row["설명"]),
        "note": clean(row["비고"]),
        "placeholder": is_placeholder,         # true = 실제 과목이 아니라 '영역' 자리표시 블록
    })

(OUT / "courses.json").write_text(
    json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8"
)

# ---------------------------------------------------------------
# 5. requirements.json 만들기 (2026학년도 입학생 졸업요건 PDF 기준)
# ---------------------------------------------------------------
required_ids = [r["id"] for r in records if r["required"]]

requirements = {
    "program": "AI빅데이터융합경영학과 2026학년도 입학생",
    "total_credits": 130,
    "categories": [
        {"name": "기초교양", "min_credits": 7},
        {"name": "핵심교양", "min_credits": 15,
         "areas": [{"name": a, "min_credits": 3} for a in ["인문Ⅰ", "인문Ⅱ", "소통", "글로벌", "창의"]]},
        {"name": "자유교양", "min_credits": 2},
        {"name": "전공선택", "min_credits": 48},
        {"name": "일반선택", "min_credits": 58,
         "note": "영역별 최저학점 초과분, 타과전공, 다(부)전공 학점이 여기로 들어감"},
    ],
    "liberal_arts_max_credits": 50,  # 기초+핵심+자유교양 합계 상한
    "required_courses": required_ids,
    "choose_one": [
        {"courses": [name_to_id["S-TEAM Class"], name_to_id["사제동행세미나"]],
         "note": "S-TEAM Class 미이수 시 사제동행세미나 이수"},
    ],
    "max_credits_combined": [
        {"courses": [name_to_id["S-TEAM Class"], name_to_id["사제동행세미나"]], "max_credits": 4},
    ],
    "graduation_certification": "심화전공 또는 다(부)전공 중 1가지 이상 이수 (부전공 이수로 충족)",
    "minor": {
        "name": "문화예술경영학",
        "min_credits": 18,
        "groups": {"A": {"min_credits": 6}, "B": {"min_credits": 6}},
        "max_overlap_credits": 6,
        "overlap_rule": "주전공(전공선택)으로 들은 A그룹 과목만 중복인정, 과목당 1회",
        # 중복인정 과목은 주전공·부전공 요건을 동시에 채우지만,
        # 총 졸업학점(130)에는 실제로 들은 학점만큼 한 번만 더한다 (두 번 세지 않음)
        "overlap_counted_once_in_total": True,
        "a_group_non_major_counts_as": "일반선택",
    },
}

(OUT / "requirements.json").write_text(
    json.dumps(requirements, ensure_ascii=False, indent=2), encoding="utf-8"
)

# ---------------------------------------------------------------
# 6. 결과 요약 출력
# ---------------------------------------------------------------
print(f"과목 {len(records)}개 저장 -> data/courses.json")
print(courses.groupby("이수구분")["과목명"].count().to_string())
no_desc = courses[courses["설명"].isna() & ~courses["과목명"].str.startswith(("핵심교양", "자유교양", "일반선택"))]
print(f"설명이 없는 과목 {len(no_desc)}개:", ", ".join(no_desc["과목명"]))
