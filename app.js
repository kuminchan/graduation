// =========================================================
// 졸업요건 - 화면 동작
//   1) data/*.json 을 읽어 온다
//   2) 과목 블록을 그리고, SortableJS 로 드래그를 켠다
//   3) 블록을 옮길 때마다 상태를 localStorage 에 저장하고
//      졸업요건 현황을 다시 계산한다
// =========================================================

const SEMESTERS = ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2", "4-1", "4-2", "계절"];

// "1-1" → "1학년 1학기", "계절" → "계절학기"
function semesterLabel(s) {
  if (s === "계절") return "계절학기";
  const [year, term] = s.split("-");
  return `${year}학년 ${term}학기`;
}
const STORAGE_KEY = "graduation-plan-v1";
const CUSTOM_KEY = "graduation-custom-v1"; // 직접 추가한 과목
const GRADES_KEY = "graduation-grades-v1"; // 받은 성적 { uid: "A+" }

// 4.5 만점 기준 성적 → 평점
const GRADE_POINTS = { "A+": 4.5, A: 4.0, "B+": 3.5, B: 3.0, "C+": 2.5, C: 2.0, "D+": 1.5, D: 1.0, F: 0 };
const PASS_GRADES = ["P", "N"]; // P/N 과목용 (평점 계산에서 빠짐)
let grades = {};
const NAMES_KEY = "graduation-names-v1"; // 영역 블록에 붙인 과목 이름 { uid: "철학의 이해" }
const CREDITS_KEY = "graduation-credits-v1"; // 영역 블록에 바꿔 둔 학점 { uid: 2 }
let creditOverrides = {};

// 목록에 없는 전공 과목용 영역 블록 (여러 번 꺼내 쓰고 이름·학점을 바꿀 수 있음)
const MAJOR_BLOCK = {
  id: "p_major",
  name: "전공선택",
  name_en: "",
  credits: 3,
  category: "전공선택",
  minor_group: null,
  required: false,
  years: [],
  semesters: [],
  prerequisites: [],
  description: "목록에 없는 전공 과목 자리입니다. 학기에 놓은 뒤 이름과 학점을 바꿀 수 있습니다.",
  note: null,
  placeholder: true,
};

// 학기에 놓인 블록(uid)의 과목 정보. 영역 블록에 학점을 바꿔 뒀으면 그 학점으로
function courseOf(uid) {
  const c = courseById[baseId(uid)];
  return uid in creditOverrides ? { ...c, credits: creditOverrides[uid] } : c;
}
let names = {};
const TERMFREE_KEY = "graduation-termfree-v1"; // 학기 제한을 풀어 둔 과목 id 목록
let termFree = new Set();

// 직접 추가할 때 고를 수 있는 구분
const CUSTOM_TYPES = [
  { label: "핵심교양 - 인문Ⅰ", category: "핵심교양", area: "인문Ⅰ" },
  { label: "핵심교양 - 인문Ⅱ", category: "핵심교양", area: "인문Ⅱ" },
  { label: "핵심교양 - 소통", category: "핵심교양", area: "소통" },
  { label: "핵심교양 - 글로벌", category: "핵심교양", area: "글로벌" },
  { label: "핵심교양 - 창의", category: "핵심교양", area: "창의" },
  { label: "자유교양", category: "자유교양", area: null },
];

let courses = [];          // courses.json 전체
let courseById = {};       // id → 과목
let req = null;            // requirements.json
let plan = {};             // { "1-1": ["c001", "c051@k3x9", ...], ... }
let filter = "all";
let keyword = "";
const SORT_KEY = "graduation-sort-v1";
let sortBy = localStorage.getItem(SORT_KEY) || "default";
const SORT_DESC_KEY = "graduation-sort-desc-v1";
let sortDesc = localStorage.getItem(SORT_DESC_KEY) === "1"; // true 면 역순

// ---------- 과목 목록 정렬 ----------
const CATEGORY_ORDER = ["전공선택", "기초교양", "핵심교양", "자유교양", "일반선택"];
const firstYear = (c) => (c.years.length ? Math.min(...c.years) : 9);
// 1학기만 → 2학기만 → 둘 다 → 정보 없음
const termOrder = (c) => (c.semesters.length === 1 ? c.semesters[0] - 1 : c.semesters.length ? 2 : 3);

function sortCourses(list) {
  const index = new Map(courses.map((c, i) => [c.id, i])); // 기본 순서 (교육과정표 순)
  const compare = {
    default: () => 0,
    year: (a, b) => firstYear(a) - firstYear(b) || termOrder(a) - termOrder(b),
    term: (a, b) => termOrder(a) - termOrder(b) || firstYear(a) - firstYear(b),
    category: (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
    name: (a, b) => a.name.localeCompare(b.name, "ko"),
    credits: (a, b) => b.credits - a.credits,
  }[sortBy] || (() => 0);
  // 이름순 역순은 한글(하→가)을 먼저, 영어 이름은 그 뒤에 (Z→A)
  if (sortBy === "name" && sortDesc) {
    const isHangul = (c) => (/^[가-힣]/.test(c.name) ? 0 : 1);
    return [...list].sort((a, b) => isHangul(a) - isHangul(b) || b.name.localeCompare(a.name, "ko"));
  }
  const sorted = [...list].sort((a, b) => compare(a, b) || index.get(a.id) - index.get(b.id));
  return sortDesc ? sorted.reverse() : sorted;
}

// ---------- 시작 ----------
async function init() {
  const [c, r] = await Promise.all([
    fetch("data/courses.json").then((res) => res.json()),
    fetch("data/requirements.json").then((res) => res.json()),
  ]);
  courses = c;
  req = r;
  courses.unshift(MAJOR_BLOCK);
  courses.push(...loadCustom());
  courses.forEach((course) => (courseById[course.id] = course));

  backupStorage();
  plan = loadPlan();
  grades = JSON.parse(localStorage.getItem(GRADES_KEY) || "{}");
  names = JSON.parse(localStorage.getItem(NAMES_KEY) || "{}");
  creditOverrides = JSON.parse(localStorage.getItem(CREDITS_KEY) || "{}");
  termFree = new Set(JSON.parse(localStorage.getItem(TERMFREE_KEY) || "[]"));

  buildSemesterColumns();
  setupControls();
  render();
}

// ---------- 저장 / 불러오기 ----------
// 영역 블록(핵심교양, 자유교양, 일반선택)은 여러 번 쓸 수 있어서
// "c051@abc" 처럼 뒤에 고유 꼬리표를 붙여 구분한다.
function baseId(uid) {
  return uid.split("@")[0];
}

// 화면에 못 띄우는 항목(없어진 과목, 모르는 학기 칸)은 지우지 않고 여기 보관했다가
// 저장할 때 그대로 다시 넣는다. 나중에 데이터나 학기 구조가 바뀌어도 기존 배치가 사라지지 않게.
let keptAside = {};

function loadPlan() {
  const empty = Object.fromEntries(SEMESTERS.map((s) => [s, []]));
  keptAside = {};
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return empty;
  try {
    const saved = JSON.parse(raw);
    for (const [key, uids] of Object.entries(saved)) {
      if (!Array.isArray(uids)) continue;
      const known = SEMESTERS.includes(key) ? uids.filter((uid) => courseById[baseId(uid)]) : [];
      const unknown = uids.filter((uid) => !known.includes(uid));
      if (SEMESTERS.includes(key)) empty[key] = known;
      if (unknown.length) keptAside[key] = unknown;
    }
  } catch (e) {
    // 읽지 못한 원본은 따로 보관해 둔다 (덮어쓰기 방지)
    console.warn("저장된 계획을 읽지 못했어요", e);
    localStorage.setItem(STORAGE_KEY + "-broken", raw);
  }
  return empty;
}

// 페이지를 열 때마다 마지막 저장 상태를 백업 (실수로 지워져도 되살릴 수 있게)
function backupStorage() {
  const snapshot = {};
  for (const key of [STORAGE_KEY, CUSTOM_KEY, GRADES_KEY, NAMES_KEY, TERMFREE_KEY, CREDITS_KEY]) {
    const v = localStorage.getItem(key);
    if (v) snapshot[key] = v;
  }
  if (Object.keys(snapshot).length) localStorage.setItem("graduation-backup", JSON.stringify(snapshot));
}

// ---------- 직접 추가한 과목 ----------
function loadCustom() {
  try {
    return JSON.parse(localStorage.getItem(CUSTOM_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function saveCustom() {
  localStorage.setItem(CUSTOM_KEY, JSON.stringify(courses.filter((c) => c.custom)));
}

function addCustomCourse(name, credits, type) {
  const course = {
    id: "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    name,
    name_en: "",
    credits,
    category: type.category,
    area: type.area, // 핵심교양 영역 (자유교양이면 null)
    minor_group: null,
    required: false,
    years: [],
    semesters: [],
    prerequisites: [],
    description: "직접 추가한 과목입니다.",
    note: null,
    placeholder: false,
    custom: true,
  };
  courses.push(course);
  courseById[course.id] = course;
  saveCustom();
  render();
}

function deleteCustomCourse(id) {
  courses = courses.filter((c) => c.id !== id);
  delete courseById[id];
  for (const s of SEMESTERS) plan[s] = plan[s].filter((uid) => uid !== id);
  saveCustom();
  savePlan();
  render();
}

// 사용자가 쓴 글자를 HTML 로 넣을 때 안전하게 바꾸기
function esc(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function savePlan() {
  const toSave = { ...plan };
  for (const [key, uids] of Object.entries(keptAside)) toSave[key] = [...(toSave[key] || []), ...uids];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  // 학기에서 빠진 과목의 성적은 지운다
  const placed = new Set([...placedUids(), ...Object.values(keptAside).flat()]);
  for (const uid of Object.keys(grades)) if (!placed.has(uid)) delete grades[uid];
  for (const uid of Object.keys(names)) if (!placed.has(uid)) delete names[uid];
  for (const uid of Object.keys(creditOverrides)) if (!placed.has(uid)) delete creditOverrides[uid];
  localStorage.setItem(CREDITS_KEY, JSON.stringify(creditOverrides));
  saveGrades();
  saveNames();
}

function saveNames() {
  localStorage.setItem(NAMES_KEY, JSON.stringify(names));
}

function saveGrades() {
  localStorage.setItem(GRADES_KEY, JSON.stringify(grades));
}

// ---------- 성적 / 평점 ----------
function isPassFail(c) {
  return (c.note || "").startsWith("P/N");
}

function gradeOptions(c) {
  return isPassFail(c) ? PASS_GRADES : [...Object.keys(GRADE_POINTS), ...PASS_GRADES];
}

// "A+" → "A", "B+" → "B" ... 색 구분용
function gradeClass(g) {
  if (g === "A+") return "g-ap";
  if (g === "P") return "g-p";
  if (g === "N") return "g-f";
  return "g-" + g[0].toLowerCase();
}

// uid 목록의 평점 평균 (P/N, 성적 없는 과목은 빠짐)
function gpa(uids) {
  let points = 0;
  let credits = 0;
  for (const uid of uids) {
    const g = grades[uid];
    if (!(g in GRADE_POINTS)) continue;
    const c = courseOf(uid);
    points += GRADE_POINTS[g] * c.credits;
    credits += c.credits;
  }
  return credits ? points / credits : null;
}

function fmtGpa(v) {
  return v === null ? "-" : v.toFixed(2);
}

// F, N 을 받은 과목은 이수학점으로 인정되지 않음
function isFailed(uid) {
  return grades[uid] === "F" || grades[uid] === "N";
}

function placedUids() {
  return SEMESTERS.flatMap((s) => plan[s]);
}

// ---------- 화면 뼈대 ----------
function buildSemesterColumns() {
  const wrap = document.getElementById("semesters");
  for (const s of SEMESTERS) {
    wrap.insertAdjacentHTML(
      "beforeend",
      `<div class="semester ${s === "계절" ? "season" : ""}">
         <div class="semester-head">
           <h3>${semesterLabel(s)}</h3>
           <span class="credits" id="credits-${s}"></span>
         </div>
         <div class="course-list" data-semester="${s}"></div>
       </div>`
    );
  }

  // 학기 칸: 서로 자유롭게 옮길 수 있음
  document.querySelectorAll(".semester .course-list").forEach((el) => {
    new Sortable(el, {
      group: "plan",
      animation: 150,
      onEnd: onDragEnd,
      onMove: checkMove,
      filter: "input",
      preventOnFilter: false,
    });
  });

  // 과목 목록: 학기에서 다시 끌어오면 배치 취소
  new Sortable(document.getElementById("pool"), {
    group: "plan",
    sort: false,
    animation: 150,
    onEnd: onDragEnd,
    onMove: checkMove,
  });

  // 영역 블록: 복사해서 꺼내 쓰기 (원본은 그대로 남음)
  new Sortable(document.getElementById("palette"), {
    group: { name: "plan", pull: "clone", put: false },
    sort: false,
    animation: 150,
    onEnd: onDragEnd,
    onMove: checkMove,
  });
}

// ---------- 놓을 수 있는지 검사 ----------
// 개설 학기와 선이수 과목 규칙. 문제가 있으면 이유(글자), 없으면 null
function placementProblem(uid, sem) {
  const c = courseById[baseId(uid)];
  // 1) 개설 학기: 계절학기는 제한 없음
  if (sem !== "계절" && c.semesters.length && !termFree.has(c.id)) {
    const term = Number(sem.split("-")[1]);
    if (!c.semesters.includes(term)) return `${c.semesters.join("·")}학기에만 개설됩니다`;
  }
  // 2) 선이수 과목은 더 앞 학기에 있어야 함 (계절학기는 4-2 다음으로 침)
  const myIndex = SEMESTERS.indexOf(sem);
  const missing = c.prerequisites.filter((pid) => {
    const at = SEMESTERS.findIndex((s) => plan[s].includes(pid));
    return at === -1 || at >= myIndex;
  });
  if (missing.length) {
    return `선이수 먼저: ${missing.map((pid) => courseById[pid]?.name || pid).join(", ")}`;
  }
  return null;
}

// 드래그 중 학기 칸 위에 올라갈 때마다 불림. false 를 돌려주면 거기에 못 놓음
// 마지막으로 올라간 칸이 못 놓는 칸이었으면, 손을 떼도 원래 자리로 돌아가게 기억해 둠
let dragBlocked = false;

function checkMove(evt) {
  const sem = evt.to.dataset.semester;
  dragBlocked = false;
  if (!sem) return true; // 과목 목록으로 되돌리는 건 항상 가능
  const problem = placementProblem(evt.dragged.dataset.uid, sem);
  if (problem) {
    dragBlocked = true;
    showToast(`${semesterLabel(sem)}에 놓을 수 없습니다 · ${problem}`);
    return false;
  }
  return true;
}

let toastTimer = null;
function showToast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

// 드래그가 끝나면 학기 칸에 놓인 블록 순서를 그대로 읽어 plan 에 저장
function onDragEnd() {
  if (dragBlocked) {
    // 못 놓는 칸에서 손을 뗐으면 옮기지 않고 원래대로 다시 그림
    dragBlocked = false;
    render();
    return;
  }
  for (const s of SEMESTERS) {
    const list = document.querySelector(`.course-list[data-semester="${s}"]`);
    plan[s] = [...list.children].map((el) => {
      let uid = el.dataset.uid;
      // 영역 블록 원본을 막 꺼낸 경우 → 새 꼬리표 달기
      if (courseById[uid] && courseById[uid].placeholder) {
        uid = uid + "@" + Math.random().toString(36).slice(2, 7);
      }
      return uid;
    });
  }
  savePlan();
  render();
}

// ---------- 그리기 ----------
function courseBlock(uid, removable = false, sem = null) {
  const c = courseOf(uid);
  const badges = [];
  if (c.required) badges.push(`<span class="badge req">필수</span>`);
  if (c.minor_group) badges.push(`<span class="badge minor">부전공 ${c.minor_group}</span>`);
  // "직접 추가" 표시는 과목 목록에서만 (학기 칸에 놓으면 숨김)
  if (c.custom && !removable) badges.push(`<span class="badge custom">직접 추가</span>`);
  // 영역 블록에 이름을 붙였으면 그 이름을 크게, 원래 영역 이름은 아래에 작게
  const shownName = names[uid] || c.name;
  const catLabel = c.area ? `${c.category}(${c.area})` : names[uid] ? c.name : c.category;
  const renamable = removable && c.placeholder;
  // 한 학기에만 열리는 과목 표시
  // 학년·학기 표시: 전공과목은 권장 학년도 같이 (예: "2학년 · 1학기")
  const termText = c.semesters.length === 1 && !termFree.has(c.id) ? `${c.semesters[0]}학기` : "";
  const yearText =
    c.category === "전공선택" && c.years.length ? (c.years.length === 4 ? "전학년" : `${c.years.join("·")}학년`) : "";
  const timing = [yearText, termText].filter(Boolean).join(" · ");
  if (timing) badges.push(`<span class="badge term">${timing}</span>`);
  // 이미 놓인 과목이 규칙에 어긋나면 (선이수 과목을 빼거나 옮긴 경우 등) 경고만 표시
  const problem = sem ? placementProblem(uid, sem) : null;
  return `<div class="course cat-${c.category} ${c.placeholder ? "placeholder" : ""} ${problem ? "warn" : ""}" data-uid="${uid}">
            ${removable ? `<button class="remove" title="빼기" aria-label="빼기">✕</button>` : ""}
            ${grades[uid] ? `<span class="grade ${gradeClass(grades[uid])}">${grades[uid]}</span>` : ""}
            <div class="name">${esc(shownName)}${renamable ? `<button class="rename" title="과목 이름 쓰기" aria-label="과목 이름 쓰기">✎</button>` : ""}</div>
            <div class="meta"><span>${c.credits}학점</span><span>${catLabel}</span>${badges.join("")}</div>
            ${problem ? `<div class="warn-text">⚠ ${problem}</div>` : ""}
          </div>`;
}

function matchesFilter(c) {
  if (keyword && !c.name.toLowerCase().includes(keyword)) return false;
  if (filter === "major") return c.category === "전공선택";
  if (filter === "liberal") return ["기초교양", "핵심교양", "자유교양"].includes(c.category);
  if (filter === "minor") return !!c.minor_group;
  return true;
}

function render() {
  const placed = new Set(placedUids());

  // 학기 칸
  for (const s of SEMESTERS) {
    const list = document.querySelector(`.course-list[data-semester="${s}"]`);
    list.innerHTML = plan[s].map((uid) => courseBlock(uid, true, s)).join("");
    const sum = plan[s].reduce((acc, uid) => acc + courseOf(uid).credits, 0);
    const g = gpa(plan[s]);
    document.getElementById(`credits-${s}`).textContent = `${sum}학점` + (g === null ? "" : ` · 평점 ${fmtGpa(g)}`);
  }

  // 영역 블록
  const blocks = courses.filter((c) => c.placeholder && matchesFilter(c));
  document.getElementById("palette").innerHTML = blocks.map((c) => courseBlock(c.id)).join("");
  document.getElementById("palette-title").hidden = blocks.length === 0;

  // 아직 안 놓은 과목
  const remaining = courses.filter((c) => !c.placeholder && !placed.has(c.id));
  const shown = sortCourses(remaining.filter(matchesFilter));
  document.getElementById("pool").innerHTML = shown.map((c) => courseBlock(c.id)).join("");
  document.getElementById("pool-count").textContent = `${shown.length}개`;

  renderStatus();
}

// ---------- 졸업요건 계산 ----------
function sumCredits(list) {
  return list.reduce((acc, c) => acc + c.credits, 0);
}

function computeStatus() {
  const placed = placedUids()
    .filter((uid) => !isFailed(uid))
    .map((uid) => courseOf(uid));
  const total = sumCredits(placed);
  const byCat = (name) => placed.filter((c) => c.category === name);

  // 이수구분별 (일반선택은 마지막에 따로 계산)
  const cats = {};
  for (const cat of req.categories) {
    if (cat.name === "일반선택") continue;
    const row = { name: cat.name, min: cat.min_credits, got: sumCredits(byCat(cat.name)) };
    if (cat.areas) {
      row.areas = cat.areas.map((a) => ({
        name: a.name,
        min: a.min_credits,
        // 영역 블록은 이름에 "(소통)" 이 들어 있고, 직접 추가한 과목은 area 값으로 구분
        got: sumCredits(byCat(cat.name).filter((c) => c.area === a.name || c.name.includes(`(${a.name})`))),
      }));
      // 핵심교양은 영역별 최저학점까지만 인정, 넘는 건 일반선택으로
      row.counted = row.areas.reduce((acc, a) => acc + Math.min(a.got, a.min), 0);
    } else {
      row.counted = Math.min(row.got, row.min);
    }
    cats[cat.name] = row;
  }

  // 일반선택 = 전체 학점에서 다른 영역 최저학점으로 쓰인 만큼을 뺀 나머지
  const general = req.categories.find((c) => c.name === "일반선택");
  const usedElsewhere = Object.values(cats).reduce((acc, r) => acc + r.counted, 0);
  cats["일반선택"] = { name: "일반선택", min: general.min_credits, got: total - usedElsewhere, note: general.note };

  // 교양 합계 상한
  const liberal = sumCredits(placed.filter((c) => ["기초교양", "핵심교양", "자유교양"].includes(c.category)));

  // 필수 과목
  const placedIds = new Set(placed.map((c) => c.id));
  const required = req.required_courses.map((id) => ({ course: courseById[id], ok: placedIds.has(id) }));
  const chooseOne = req.choose_one.map((rule) => ({
    names: rule.courses.map((id) => courseById[id].name),
    ok: rule.courses.some((id) => placedIds.has(id)),
    note: rule.note,
  }));

  // 부전공: 중복인정(주전공으로 들은 A그룹, 최대 6) + A그룹(그 외) + B그룹
  const m = req.minor;
  const overlapRaw = sumCredits(placed.filter((c) => c.minor_group === "A" && c.category === "전공선택"));
  const overlap = Math.min(overlapRaw, m.max_overlap_credits);
  const aOnly = sumCredits(placed.filter((c) => c.minor_group === "A" && c.category !== "전공선택"));
  const b = sumCredits(placed.filter((c) => c.minor_group === "B"));
  const minor = {
    name: m.name,
    min: m.min_credits,
    got: overlap + aOnly + b,
    overlap: { got: overlap, raw: overlapRaw, max: m.max_overlap_credits },
    a: { got: aOnly, min: m.groups.A.min_credits },
    b: { got: b, min: m.groups.B.min_credits },
  };

  return { total, cats, liberal, required, chooseOne, minor };
}

// overflow=true 이면 최저학점까지만 표시하고 넘는 학점은 "→ 일반선택" 으로 보여 줌
function bar(label, got, min, extraClass = "", catClass = "", overflow = false) {
  const over = overflow ? Math.max(0, got - min) : 0;
  const shown = got - over;
  const pct = Math.min(100, min ? (shown / min) * 100 : 0);
  const done = shown >= min ? "done" : "";
  const overText = over ? `<span class="over">+${over} → 일반선택</span>` : "";
  return `<div class="req-row ${extraClass} ${done} ${catClass}">
            <div class="label"><span>${label}${overText}</span><span class="num">${shown} / ${min}</span></div>
            <div class="bar"><span style="width:${pct}%"></span></div>
          </div>`;
}

function renderStatus() {
  const st = computeStatus();
  let html = `<h2>졸업요건 현황</h2>
    <div class="total-box">
      <div class="big">${st.total}<small> / ${req.total_credits}학점</small></div>
    </div>`;
  const all = placedUids();
  const major = all.filter((uid) => courseById[baseId(uid)].category === "전공선택");
  html += `<div class="gpa-box">
      <div><span>전체 평점</span><b>${fmtGpa(gpa(all))}</b></div>
      <div><span>전공 평점</span><b>${fmtGpa(gpa(major))}</b></div>
    </div>`;
  html += bar("총 이수학점", st.total, req.total_credits);

  html += `<div class="section-title">이수구분별</div>`;
  for (const row of Object.values(st.cats)) {
    const isGeneral = row.name === "일반선택";
    if (row.areas) {
      // 핵심교양: 영역별 최저학점까지만 인정, 넘는 건 일반선택으로
      html += bar(row.name, row.counted, row.min, "", `cat-${row.name}`);
      for (const a of row.areas) html += bar(a.name, a.got, a.min, "sub", `cat-${row.name}`, true);
    } else {
      html += bar(row.name, row.got, row.min, "", `cat-${row.name}`, !isGeneral);
    }
  }
  html += `<p class="note">교양 합계 ${st.liberal} / 최대 ${req.liberal_arts_max_credits}학점</p>`;
  if (st.liberal > req.liberal_arts_max_credits) {
    html += `<p class="warn">교양이 ${req.liberal_arts_max_credits}학점을 넘었습니다</p>`;
  }

  const reqDone = st.required.filter((r) => r.ok).length + st.chooseOne.filter((r) => r.ok).length;
  const reqAll = st.required.length + st.chooseOne.length;
  html += `<div class="section-title">필수 과목 (${reqDone} / ${reqAll})</div><ul class="check-list">`;
  for (const r of st.required) {
    html += `<li class="${r.ok ? "ok" : "no"}">${r.ok ? "✔" : "○"} ${r.course.name}</li>`;
  }
  for (const r of st.chooseOne) {
    html += `<li class="${r.ok ? "ok" : "no"}" title="${r.note}">${r.ok ? "✔" : "○"} ${r.names.join(" / ")} 택1</li>`;
  }
  html += `</ul>`;

  const mi = st.minor;
  html += `<div class="section-title">부전공: ${mi.name}</div>`;
  html += bar("부전공 합계", mi.got, mi.min);
  html += bar("중복인정 (주전공으로 들은 A그룹)", mi.overlap.got, mi.overlap.max, "sub");
  if (mi.overlap.raw > mi.overlap.max) {
    html += `<p class="note">A그룹 전공과목 ${mi.overlap.raw}학점 중 ${mi.overlap.max}학점까지만 인정</p>`;
  }
  html += bar("A그룹", mi.a.got, mi.a.min, "sub");
  html += bar("B그룹", mi.b.got, mi.b.min, "sub");

  document.getElementById("status").innerHTML = html;
}

// ---------- 과목 설명 팝업 ----------
function openModal(uid) {
  const c = courseOf(uid);
  const semesterOf = SEMESTERS.find((s) => plan[s].includes(uid));
  const prereq = c.prerequisites.map((id) => courseById[id]?.name || id).join(", ") || "없음";
  const rows = [
    ["학점", `${c.credits}학점`],
    ["이수구분", (c.area ? `${c.category}(${c.area})` : c.category) + (c.required ? " · 필수" : "")],
    ["부전공", c.minor_group ? `${c.minor_group}그룹` : "해당 없음"],
    ["권장 학년", c.years.map((y) => `${y}학년`).join(", ") || "-"],
    ["개설 학기", c.semesters.map((s) => `${s}학기`).join(", ") || "-"],
    ["선수과목", prereq],
    ["배치", semesterOf ? semesterLabel(semesterOf) : "아직 안 놓음"],
  ];
  if (c.note) rows.push(["메모", c.note]);
  if (names[uid]) rows.splice(1, 0, ["영역", c.name]);

  document.getElementById("modal-body").innerHTML = `
    <h2>${esc(names[uid] || c.name)}</h2>
    <p class="en">${c.name_en || ""}</p>
    <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
    ${c.semesters.length === 1 ? `<label class="term-free">
        <input type="checkbox" id="term-free" data-id="${c.id}" ${termFree.has(c.id) ? "checked" : ""}>
        ${c.semesters[0]}학기 제한 풀기 <small>(다른 학기 칸에도 놓을 수 있게)</small>
      </label>` : ""}
    ${semesterOf && c.placeholder ? blockEditor(uid, c) : ""}
    ${semesterOf ? gradePicker(uid, c) : ""}
    <div class="desc">${c.custom ? "직접 추가한 과목입니다." : c.description || "과목 설명이 아직 없습니다."}</div>
    ${c.custom ? `<button class="danger" id="delete-custom" data-id="${c.id}">이 과목 삭제</button>` : ""}`;
  document.getElementById("modal").classList.remove("hidden");
}

// 영역 블록 이름 바로 고치기
function startRename(uid) {
  const block = document.querySelector(`.course[data-uid="${uid}"]`);
  const nameEl = block.querySelector(".name");
  const c = courseById[baseId(uid)];
  nameEl.innerHTML = `<input class="name-input" maxlength="40" placeholder="과목 이름 (비우면 원래대로)">`;
  const input = nameEl.querySelector("input");
  input.value = names[uid] || "";
  input.focus();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save) {
      if (v && v !== c.name) names[uid] = v;
      else delete names[uid];
      saveNames();
    }
    render();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

// 영역 블록 이름·학점 바꾸기 (팝업 안)
function blockEditor(uid, c) {
  return `<form class="block-edit" data-uid="${uid}">
      <label>과목 이름 <input name="bname" maxlength="40" value="${esc(names[uid] || "")}" placeholder="${esc(c.name)}"></label>
      <label>학점 <input name="bcredits" type="number" min="0" max="9" value="${c.credits}"></label>
      <button type="submit" class="primary">저장</button>
    </form>`;
}

// 받은 성적 고르기 (학기에 놓인 과목만)
function gradePicker(uid, c) {
  const opts = [...gradeOptions(c), ""];
  return `<div class="grade-picker">
      <div class="gp-label">받은 성적</div>
      ${opts
        .map((g) => {
          const on = (grades[uid] || "") === g ? "on" : "";
          const cls = g ? gradeClass(g) : "g-none";
          return `<button class="gp ${cls} ${on}" data-uid="${uid}" data-grade="${g}">${g || "아직"}</button>`;
        })
        .join("")}
    </div>`;
}

// 직접 추가 입력창
function openAddForm() {
  document.getElementById("modal-body").innerHTML = `
    <h2>과목 직접 추가</h2>
    <p class="en">목록에 없는 핵심교양·자유교양 과목을 넣을 수 있습니다.</p>
    <form id="add-form" class="add-form">
      <label>과목 이름 <input name="name" required maxlength="40" placeholder="예: 영화로 읽는 철학"></label>
      <label>학점 <input name="credits" type="number" min="1" max="6" value="3" required></label>
      <label>구분
        <select name="type">
          ${CUSTOM_TYPES.map((t, i) => `<option value="${i}" ${t.category === "자유교양" ? "selected" : ""}>${t.label}</option>`).join("")}
        </select>
      </label>
      <p class="note">자유교양 최저학점(2)을 넘는 학점과, 핵심교양 영역별 3학점을 넘는 학점은 자동으로 일반선택에 들어갑니다.</p>
      <button type="submit" class="primary">추가하기</button>
    </form>`;
  document.getElementById("modal").classList.remove("hidden");
  document.querySelector("#add-form input[name=name]").focus();
}

function closeModal() {
  document.getElementById("modal").classList.add("hidden");
}

// ---------- 버튼, 검색, 클릭 ----------
function setupControls() {
  // 블록 클릭 → 설명 팝업 (✕ 버튼이면 학기에서 빼기)
  document.addEventListener("click", (e) => {
    // ✎ → 이름 입력칸으로 바꾸기
    const renameBtn = e.target.closest(".rename");
    if (renameBtn) {
      startRename(renameBtn.closest(".course").dataset.uid);
      return;
    }
    if (e.target.closest(".name-input")) return;

    const removeBtn = e.target.closest(".remove");
    if (removeBtn) {
      const uid = removeBtn.closest(".course").dataset.uid;
      for (const s of SEMESTERS) plan[s] = plan[s].filter((u) => u !== uid);
      savePlan();
      render();
      return;
    }
    const block = e.target.closest(".course");
    if (block) openModal(block.dataset.uid);
  });
  document.getElementById("modal-close").addEventListener("click", closeModal);

  // 직접 추가
  document.getElementById("add-btn").addEventListener("click", openAddForm);
  document.getElementById("modal").addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.classList.contains("block-edit")) {
      // 영역 블록 이름·학점 저장
      const uid = e.target.dataset.uid;
      const base = courseById[baseId(uid)];
      const nm = e.target.bname.value.trim();
      const cr = Number(e.target.bcredits.value);
      if (nm && nm !== base.name) names[uid] = nm;
      else delete names[uid];
      if (Number.isFinite(cr) && cr >= 0 && cr !== base.credits) creditOverrides[uid] = cr;
      else delete creditOverrides[uid];
      saveNames();
      localStorage.setItem(CREDITS_KEY, JSON.stringify(creditOverrides));
      render();
      closeModal();
      return;
    }
    const form = e.target;
    const name = form.name.value.trim();
    const credits = Number(form.credits.value);
    if (!name || !(credits > 0)) return;
    addCustomCourse(name, credits, CUSTOM_TYPES[Number(form.type.value)]);
    closeModal();
  });
  // 학기 제한 풀기 체크
  document.getElementById("modal").addEventListener("change", (e) => {
    if (e.target.id !== "term-free") return;
    const id = e.target.dataset.id;
    if (e.target.checked) termFree.add(id);
    else termFree.delete(id);
    localStorage.setItem(TERMFREE_KEY, JSON.stringify([...termFree]));
    render();
  });

  // 성적 버튼
  document.getElementById("modal").addEventListener("click", (e) => {
    const btn = e.target.closest(".gp");
    if (!btn) return;
    if (btn.dataset.grade) grades[btn.dataset.uid] = btn.dataset.grade;
    else delete grades[btn.dataset.uid];
    saveGrades();
    render();
    document.querySelectorAll(".gp").forEach((b) => b.classList.toggle("on", b === btn));
  });

  document.getElementById("modal").addEventListener("click", (e) => {
    if (e.target.id !== "delete-custom") return;
    if (!confirm("직접 추가한 이 과목을 삭제하시겠습니까?")) return;
    deleteCustomCourse(e.target.dataset.id);
    closeModal();
  });
  document.getElementById("modal").addEventListener("click", (e) => {
    if (e.target.id === "modal") closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  document.getElementById("tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    filter = btn.dataset.filter;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b === btn));
    render();
  });

  const sortSelect = document.getElementById("sort");
  sortSelect.value = sortBy;

  // 화살표: 누를 때마다 정렬 방향 뒤집기
  const dirBtn = document.getElementById("sort-dir");
  const showDir = () => {
    dirBtn.textContent = sortDesc ? "↓" : "↑";
    dirBtn.title = sortDesc ? "내림차순 (누르면 원래 순서)" : "오름차순 (누르면 역순)";
  };
  showDir();
  dirBtn.addEventListener("click", () => {
    sortDesc = !sortDesc;
    localStorage.setItem(SORT_DESC_KEY, sortDesc ? "1" : "0");
    showDir();
    render();
  });
  sortSelect.addEventListener("change", () => {
    sortBy = sortSelect.value;
    localStorage.setItem(SORT_KEY, sortBy);
    render();
  });

  document.getElementById("search").addEventListener("input", (e) => {
    keyword = e.target.value.trim().toLowerCase();
    render();
  });

  document.getElementById("reset-btn").addEventListener("click", () => {
    if (!confirm("배치한 과목을 모두 삭제하시겠습니까?")) return;
    plan = Object.fromEntries(SEMESTERS.map((s) => [s, []]));
    savePlan();
    render();
  });
}

// 문제가 생기면 빈 화면 대신 안내를 띄운다. 저장된 배치는 브라우저에 그대로 남아 있음.
init().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML(
    "afterbegin",
    `<div class="load-error">화면을 불러오지 못했습니다. 저장한 배치는 그대로 남아 있습니다.
     <b>Ctrl + Shift + R</b>(맥은 Cmd + Shift + R)로 새로고침해 주십시오.</div>`
  );
});
