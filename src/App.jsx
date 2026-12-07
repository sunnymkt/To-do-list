import React, { useState, useMemo, useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Plus, Clock, Trash2, X, CalendarDays, ListTodo, Users, Star, Check, Pencil, Download, Upload, Plane, Palmtree, LogOut, Search, MoreHorizontal } from "lucide-react";
import { auth, db } from "./firebase";
import { PROMO_2027, PROMO_2027_GAPS } from "./promo2027";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import { doc, getDoc, setDoc, deleteDoc, collection, onSnapshot } from "firebase/firestore";

const BG = "#F5F6FA";
const SURFACE = "#FFFFFF";
const SURFACE_ALT = "#EEF2FF";
const SIDEBAR_BG = "#F5F6FA";
const ACCENT = "#4F73F5";
const ACCENT_SOFT = "rgba(79,115,245,0.10)";
const IMPORTANT = "#F59E0B";
const IMPORTANT_SOFT = "rgba(245,158,11,0.12)";
const TRIP = "#10B981";
const TRIP_SOFT = "rgba(16,185,129,0.12)";
const VACATION = "#8B5CF6";
const VACATION_SOFT = "rgba(139,92,246,0.12)";
const TODO_SOFT = "#F1F2F6";
const TODO_TEXT = "#4B5563";

const TYPE_STYLES = {
  meeting: { label: "회의", icon: Users, dot: ACCENT, soft: ACCENT_SOFT, text: ACCENT },
  important: { label: "중요 일정", icon: Star, dot: IMPORTANT, soft: IMPORTANT_SOFT, text: "#B45309" },
  trip: { label: "출장", icon: Plane, dot: TRIP, soft: TRIP_SOFT, text: "#047857" },
  vacation: { label: "휴가", icon: Palmtree, dot: VACATION, soft: VACATION_SOFT, text: "#6D28D9" },
};
function styleFor(type) {
  return TYPE_STYLES[type] || TYPE_STYLES.meeting;
}

// --- 백업 파일 가져오기 검증 ---
function isValidDateStr(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s).getTime());
}
function isValidTimeStr(s) {
  return typeof s === "string" && /^\d{2}:\d{2}$/.test(s);
}
function sanitizeImportedEvents(arr) {
  if (!Array.isArray(arr)) return { valid: [], skipped: 0 };
  let skipped = 0;
  const valid = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") { skipped++; continue; }
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    const date = isValidDateStr(raw.date) ? raw.date : null;
    if (!title || !date) { skipped++; continue; }
    const time = isValidTimeStr(raw.time) ? raw.time : "09:00";
    const type = TYPE_STYLES[raw.type] ? raw.type : "meeting";
    const endDate = isValidDateStr(raw.endDate) && raw.endDate >= date ? raw.endDate : date;
    const shared = raw.shared !== false;
    const id = typeof raw.id === "string" && raw.id ? raw.id : ("e" + Date.now() + Math.random().toString(36).slice(2, 6));
    valid.push({ id, date, endDate, time, title, type, shared });
  }
  return { valid, skipped };
}
function sanitizeImportedTodos(arr) {
  if (!Array.isArray(arr)) return { valid: [], skipped: 0 };
  let skipped = 0;
  const valid = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") { skipped++; continue; }
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    const date = isValidDateStr(raw.date) ? raw.date : null;
    if (!text || !date) { skipped++; continue; }
    const done = raw.done === true;
    const id = typeof raw.id === "string" && raw.id ? raw.id : ("t" + Date.now() + Math.random().toString(36).slice(2, 6));
    const todo = { id, text, date, done };
    if (isValidDateStr(raw.createdAt)) todo.createdAt = raw.createdAt;
    if (isValidDateStr(raw.originalDueDate)) todo.originalDueDate = raw.originalDueDate;
    valid.push(todo);
  }
  return { valid, skipped };
}

// 팀원 이름 -> 한 음절 배지 매핑
const NAME_BADGES = {
  "서현": "서",
  "최유희": "최",
  "양준영": "양",
  "서미애": "미",
  "김시라": "시",
  "김현택": "택",
  "권오성": "5",
  "김병철": "병",
  "장명은": "명",
};
function badgeForName(name) {
  if (!name) return "?";
  return NAME_BADGES[name] || name[0];
}

// 담당자별 고정 색상 (일정 유형 색과 분리 — 배지/점 색상은 항상 '사람' 기준)
const PERSON_COLORS = {
  "서현": "#4F73F5",
  "최유희": "#8B5CF6",
  "양준영": "#10B981",
  "서미애": "#F59E0B",
  "김시라": "#EC4899",
  "김현택": "#06B6D4",
  "권오성": "#6B7280",
  "김병철": "#EF4444",
  "장명은": "#14B8A6",
};
const PERSON_COLOR_FALLBACK = "#6B7280";
function personColor(name) {
  if (!name) return PERSON_COLOR_FALLBACK;
  return PERSON_COLORS[name] || PERSON_COLOR_FALLBACK;
}
function hexToRgba(hex, alpha) {
  const h = hex.replace("#", "");
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function pad(n) {
  return String(n).padStart(2, "0");
}
function fmtDate(y, m, d) {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}
function todayStr() {
  const t = new Date();
  return fmtDate(t.getFullYear(), t.getMonth(), t.getDate());
}
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return fmtDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}
// --- 공휴일 · 기념일 · 월별 이슈 (2027 Issue Calendar 기준) ---
const HOLIDAYS = {
  // 2026
  "2026-01-01": "신정", "2026-02-16": "설날 연휴", "2026-02-17": "설날", "2026-02-18": "설날 연휴",
  "2026-03-01": "삼일절", "2026-03-02": "삼일절 대체 휴일", "2026-05-01": "노동절", "2026-05-05": "어린이날",
  "2026-05-24": "부처님오신날", "2026-05-25": "부처님오신날 대체 휴일", "2026-06-03": "지방선거", "2026-06-06": "현충일",
  "2026-07-17": "제헌절", "2026-08-15": "광복절", "2026-08-17": "광복절 대체 휴일",
  "2026-09-24": "추석 연휴", "2026-09-25": "추석", "2026-09-26": "추석 연휴",
  "2026-10-03": "개천절", "2026-10-05": "개천절 대체 휴일", "2026-10-09": "한글날", "2026-12-25": "성탄절",
  // 2027
  "2027-01-01": "신정", "2027-02-06": "설날 연휴", "2027-02-07": "설날", "2027-02-08": "설날 연휴", "2027-02-09": "설날 대체 휴일",
  "2027-03-01": "삼일절", "2027-05-01": "노동절", "2027-05-03": "노동절 대체 휴일", "2027-05-05": "어린이날",
  "2027-05-13": "부처님오신날", "2027-06-06": "현충일", "2027-07-17": "제헌절", "2027-07-19": "제헌절 대체 휴일",
  "2027-08-15": "광복절", "2027-08-16": "광복절 대체 휴일", "2027-09-14": "추석 연휴", "2027-09-15": "추석", "2027-09-16": "추석 연휴",
  "2027-10-03": "개천절", "2027-10-04": "개천절 대체 휴일", "2027-10-09": "한글날", "2027-10-11": "한글날 대체 휴일",
  "2027-12-25": "성탄절", "2027-12-27": "성탄절 대체 휴일",
};
// 매년 같은 날짜의 기념일
const OBS_FIXED = {
  "02-14": "밸런타인데이", "03-14": "화이트데이", "03-22": "세계 물의 날", "04-01": "만우절", "04-05": "식목일",
  "04-22": "지구의 날", "05-08": "어버이날", "05-15": "스승의 날", "05-21": "부부의 날", "06-05": "환경의 날",
  "08-08": "고양이의 날", "10-31": "할로윈데이", "11-11": "빼빼로데이",
};
// 해마다 날짜가 바뀌는 절기·이벤트
const OBS_DATED = {
  "2027-01-05": "소한", "2027-01-20": "대한", "2027-02-04": "입춘", "2027-07-20": "초복", "2027-08-09": "말복",
  "2027-11-26": "블랙프라이데이", "2027-12-22": "동지",
  "2026-12-22": "동지",
};
// y27: 2027년에만 해당하는 이슈·키워드
const MONTH_ISSUES = [
  { issues: ["새해", "연말정산"], kw: ["#새해", "#신년계획", "#연말정산"], y27: { kw: ["#붉은양의해"] } },
  { issues: ["설날", "졸업"], kw: ["#설날", "#졸업", "#새학기준비", "#밸런타인데이"] },
  { issues: ["개강/새학기", "벚꽃"], kw: ["#신입생", "#새학기", "#개강", "#화이트데이"] },
  { issues: ["식목일", "만우절", "지구의 날"], kw: ["#벚꽃명소", "#피크닉", "#중간고사"] },
  { issues: ["가정의 달", "종합소득세 신고"], kw: ["#어린이날", "#어버이날", "#스승의날", "#종소세"] },
  { issues: ["환경의 날"], kw: ["#단오", "#장마", "#기말고사"], y27: { issues: ["여자월드컵"] } },
  { issues: ["여름휴가/방학"], kw: ["#방학", "#바캉스", "#해수욕장", "#초복"] },
  { issues: ["광복절"], kw: ["#여름휴가", "#말복", "#열대야", "#수능D-100"], y27: { issues: ["충청 U대회"] } },
  { issues: ["추석"], kw: ["#추석연휴", "#추석선물", "#대학축제", "#캠핑"] },
  { issues: ["한글날"], kw: ["#단풍", "#중간고사", "#할로윈"] },
  { issues: ["수능", "빼빼로데이", "블랙프라이데이"], kw: ["#수능응원", "#김장", "#연말세일"] },
  { issues: ["크리스마스", "연말연초"], kw: ["#눈", "#한파", "#선물", "#크리스마스"] },
];
function holidayOf(dateStr) {
  return HOLIDAYS[dateStr] || "";
}
function observanceOf(dateStr) {
  return OBS_DATED[dateStr] || OBS_FIXED[dateStr.slice(5)] || "";
}
function monthIssueFor(year, month) {
  const m = MONTH_ISSUES[month];
  const extra = year === 2027 && m.y27 ? m.y27 : {};
  return { issues: [...m.issues, ...(extra.issues || [])], kw: [...m.kw, ...(extra.kw || [])] };
}
function holidaysInMonth(year, month) {
  const prefix = `${year}-${pad(month + 1)}-`;
  return Object.keys(HOLIDAYS).filter(k => k.startsWith(prefix)).sort()
    .map(k => ({ date: k, day: parseInt(k.slice(8), 10), name: HOLIDAYS[k] }));
}
// 일요일 시작 그리드
function buildGrid(year, month) {
  const first = new Date(year, month, 1);
  const startWeekday = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const seedEvents = [];

// 마스터(관리자) 계정: 다른 팀원이 공유한 일정도 수정·삭제할 수 있습니다.
// Firestore 보안 규칙(firestore.rules)의 isMaster()와 같은 UID를 넣어야 실제로 저장됩니다.
const MASTER_UIDS = ["gspJ1p6cE7OLS239RrSk3zmRwG93"]; // shkim
const seedTodos = [];

// 사용자 아이디를 Firebase 인증용 이메일 형식으로 변환합니다 (내부용, 실제 이메일 불필요).
function toAuthEmail(username) {
  return `${username.trim().toLowerCase()}@nhfood-calendar.app`;
}

function authErrorMessage(code) {
  switch (code) {
    case "auth/invalid-email": return "아이디는 영문/숫자로 입력해주세요.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential": return "아이디 또는 비밀번호가 올바르지 않아요. 관리자에게 문의해주세요.";
    case "auth/too-many-requests": return "너무 여러 번 시도했어요. 잠시 후 다시 시도해주세요.";
    default: return "오류가 발생했어요. 다시 시도해주세요.";
  }
}

// 사용자별 데이터는 Firestore의 calendarData/{uid} 문서에 저장합니다.
async function loadUserData(uid) {
  try {
    const snap = await getDoc(doc(db, "calendarData", uid));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}
async function saveUserData(uid, data) {
  try {
    await setDoc(doc(db, "calendarData", uid), data, { merge: true });
    return true;
  } catch {
    return false;
  }
}

function AuthScreen({ form, setForm, onSubmit, error, loading }) {
  return (
    <div className="w-full min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: BG, fontFamily: "'Noto Sans KR', ui-sans-serif, system-ui, sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&display=swap');`}</style>
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-2xl p-6" style={{ backgroundColor: SURFACE, border: "1px solid #E5E7EB" }}>
        <h1 className="text-base font-semibold mb-1" style={{ color: "#111827" }}>마케팅부 일정관리</h1>
        <p className="text-xs text-gray-500 mb-5">로그인해서 내 일정을 확인하세요</p>

        <label className="text-xs font-medium text-gray-500 block mb-1">아이디</label>
        <input
          value={form.username}
          onChange={(e) => setForm(f => ({ ...f, username: e.target.value }))}
          className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 mb-3"
          style={{ backgroundColor: SIDEBAR_BG }}
          autoCapitalize="none"
          autoCorrect="off"
        />

        <label className="text-xs font-medium text-gray-500 block mb-1">비밀번호</label>
        <input
          type="password"
          value={form.password}
          onChange={(e) => setForm(f => ({ ...f, password: e.target.value }))}
          className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 mb-4"
          style={{ backgroundColor: SIDEBAR_BG }}
        />

        {error && <p className="text-xs mb-3" style={{ color: "#EF4444" }}>{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50"
          style={{ backgroundColor: ACCENT }}
        >
          {loading ? "처리 중..." : "로그인"}
        </button>

        <p className="text-center text-xs text-gray-400 mt-4">
          계정이 없으신가요? 관리자(서현님)에게 아이디/비밀번호 발급을 요청해주세요.
        </p>
      </form>
    </div>
  );
}

function NameSetupScreen({ name, setName, onSubmit, loading }) {
  return (
    <div className="w-full min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: BG, fontFamily: "'Noto Sans KR', ui-sans-serif, system-ui, sans-serif" }}>
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-2xl p-6" style={{ backgroundColor: SURFACE, border: "1px solid #E5E7EB" }}>
        <h1 className="text-base font-semibold mb-1" style={{ color: "#111827" }}>이름을 알려주세요</h1>
        <p className="text-xs text-gray-500 mb-5">처음 로그인하셨네요. 캘린더에 표시될 이름을 한 번만 입력해주세요.</p>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 서현"
          className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 mb-4"
          style={{ backgroundColor: SIDEBAR_BG }}
        />
        <button
          type="submit"
          disabled={loading || !name.trim()}
          className="w-full py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50"
          style={{ backgroundColor: ACCENT }}
        >
          {loading ? "저장 중..." : "시작하기"}
        </button>
      </form>
    </div>
  );
}

export default function CalendarTodoApp() {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [events, setEvents] = useState(seedEvents);
  const [todos, setTodos] = useState(seedTodos);
  const [newTodo, setNewTodo] = useState("");
  const [newTodoDate, setNewTodoDate] = useState(todayStr());
  const [loaded, setLoaded] = useState(false);
  const [eventSaveError, setEventSaveError] = useState(false);
  const [todoSaveError, setTodoSaveError] = useState(false);
  const [importPreview, setImportPreview] = useState(null); // { events, todos, eventsSkipped, todosSkipped }

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ id: null, date: todayStr(), endDate: todayStr(), continuous: false, time: "09:00", title: "", type: "meeting", shared: true });

  const [editingTodoId, setEditingTodoId] = useState(null);
  const [editingTodoText, setEditingTodoText] = useState("");
  const [editingTodoDate, setEditingTodoDate] = useState("");

  // 미리보기 카드: 어떤 날짜 위에 마우스가 있는지 + 그 셀의 화면 위치
  const [previewDate, setPreviewDate] = useState(null);
  const [previewRect, setPreviewRect] = useState(null);
  const [previewPinned, setPreviewPinned] = useState(false);
  const closeTimer = useRef(null);
  const previewCardRef = useRef(null);
  const previewAnchorRef = useRef(null); // 미리보기를 연 날짜 셀 (스크롤 시 위치 재계산용)
  // 카드가 닫히면 고정도 풀고, 고정된 카드는 바깥 클릭·Esc로 닫습니다.
  useEffect(() => {
    if (!previewDate) setPreviewPinned(false);
  }, [previewDate]);
  useEffect(() => {
    if (!previewPinned) return;
    function onDown(e) {
      if (previewCardRef.current && previewCardRef.current.contains(e.target)) return;
      setPreviewDate(null);
      setPreviewRect(null);
    }
    function onKey(e) {
      if (e.key === "Escape") { setPreviewDate(null); setPreviewRect(null); }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [previewPinned]);

  // 모바일 폭 감지 (주말 칸 너비 조정, 칸 안에 보이는 항목 수 조정용)
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  useEffect(() => {
    function onResize() { setIsMobile(window.innerWidth < 640); }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // --- 로그인/인증 상태 ---
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const isMaster = !!currentUser && MASTER_UIDS.includes(currentUser.uid);
  const [authForm, setAuthForm] = useState({ username: "", password: "" });
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [nameLoading, setNameLoading] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthChecked(true);
    });
    return unsub;
  }, []);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError("");
    if (!authForm.username.trim() || !authForm.password) {
      setAuthError("아이디와 비밀번호를 입력해주세요.");
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, toAuthEmail(authForm.username), authForm.password);
    } catch (err) {
      setAuthError(authErrorMessage(err.code));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleNameSubmit(e) {
    e.preventDefault();
    if (!nameInput.trim()) return;
    setNameLoading(true);
    try {
      await updateProfile(auth.currentUser, { displayName: nameInput.trim() });
      setCurrentUser({ ...auth.currentUser, displayName: nameInput.trim() });
    } finally {
      setNameLoading(false);
    }
  }

  // 저장된 일정/할 일 불러오기 (로그인한 사용자별로 Firestore에서 불러옵니다)
  useEffect(() => {
    if (!currentUser) { setLoaded(false); return; }
    let cancelled = false;
    (async () => {
      const data = await loadUserData(currentUser.uid);
      if (cancelled) return;
      if (data) {
        if (Array.isArray(data.events)) setEvents(data.events);
        if (Array.isArray(data.todos)) setTodos(data.todos);
      } else {
        setEvents(seedEvents);
        setTodos(seedTodos);
      }
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [currentUser]);

  // 일정/할 일이 바뀔 때마다 로그인한 사용자 문서에 저장 (불러오기가 끝난 뒤에만)
  // 짧은 시간에 여러 번 바뀌어도 마지막 변경 후 0.6초 뒤에 한 번만 저장합니다 (저장 순서 뒤바뀜 방지).
  const eventsSaveTimer = useRef(null);
  useEffect(() => {
    if (!loaded || !currentUser) return;
    if (eventsSaveTimer.current) clearTimeout(eventsSaveTimer.current);
    eventsSaveTimer.current = setTimeout(() => {
      saveUserData(currentUser.uid, { events }).then(ok => setEventSaveError(!ok));
    }, 600);
    return () => { if (eventsSaveTimer.current) clearTimeout(eventsSaveTimer.current); };
  }, [events, loaded, currentUser]);

  const todosSaveTimer = useRef(null);
  useEffect(() => {
    if (!loaded || !currentUser) return;
    if (todosSaveTimer.current) clearTimeout(todosSaveTimer.current);
    todosSaveTimer.current = setTimeout(() => {
      saveUserData(currentUser.uid, { todos }).then(ok => setTodoSaveError(!ok));
    }, 600);
    return () => { if (todosSaveTimer.current) clearTimeout(todosSaveTimer.current); };
  }, [todos, loaded, currentUser]);

  // 완료하지 못한 채 날짜가 지난 할 일은 자동으로 오늘 날짜로 이월됩니다. (저장된 데이터를 불러온 뒤 1회 실행)
  useEffect(() => {
    if (!loaded) return;
    const t = todayStr();
    setTodos(prev => {
      const overdue = prev.some(td => !td.done && td.date < t);
      if (!overdue) return prev;
      return prev.map(td => (!td.done && td.date < t) ? { ...td, originalDueDate: td.originalDueDate || td.date, date: t } : td);
    });
  }, [loaded]);

  // --- 삭제 되돌리기(Undo) ---
  const [undoInfo, setUndoInfo] = useState(null); // { type: 'event'|'todo', item }
  const [notice, setNotice] = useState(null); // 짧은 안내 토스트
  const [confirmDelete, setConfirmDelete] = useState(null); // 다른 팀원 일정 삭제 확인
  const noticeTimer = useRef(null);
  function showNotice(text) {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 4000);
  }
  const undoTimerRef = useRef(null);
  function showUndo(type, item) {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoInfo({ type, item });
    undoTimerRef.current = setTimeout(() => setUndoInfo(null), 5000);
  }
  function handleUndo() {
    if (!undoInfo) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    if (undoInfo.type === "event") {
      setEvents(prev => [...prev, undoInfo.item].sort((a, b) =>
        a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)
      ));
    } else {
      setTodos(prev => [...prev, undoInfo.item]);
    }
    setUndoInfo(null);
  }

  const fileInputRef = useRef(null);
  const searchInputRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const calendarSectionRef = useRef(null);
  const todoSectionRef = useRef(null);
  useEffect(() => {
    function onClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);
  useEffect(() => {
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  function greetingText() {
    const h = new Date().getHours();
    if (h < 12) return "좋은 아침이에요";
    if (h < 18) return "좋은 오후예요";
    return "좋은 저녁이에요";
  }

  // 백업 파일(JSON)로 내보내기 — 저장 공간과 별개로 언제든 안전하게 보관할 수 있습니다.
  function exportData() {
    const payload = JSON.stringify({ events, todos, exportedAt: new Date().toISOString() }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `calendar-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // 백업 파일에서 불러오기 — 바로 적용하지 않고 검증 후 미리보기를 먼저 보여줍니다.
  function triggerImport() {
    if (fileInputRef.current) fileInputRef.current.click();
  }
  function handleImportFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const evRes = sanitizeImportedEvents(parsed.events);
        const tdRes = sanitizeImportedTodos(parsed.todos);
        setImportPreview({ events: evRes.valid, todos: tdRes.valid, eventsSkipped: evRes.skipped, todosSkipped: tdRes.skipped });
      } catch {
        alert("파일을 읽을 수 없습니다. 올바른 백업 파일인지 확인해주세요.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }
  function applyImport() {
    if (!importPreview) return;
    setEvents(importPreview.events);
    setTodos(importPreview.todos);
    setImportPreview(null);
  }
  function cancelImport() {
    setImportPreview(null);
  }

  const grid = useMemo(() => buildGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthLabel = `${viewYear}년 ${viewMonth + 1}월`;

  function changeMonth(delta) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    setViewMonth(m); setViewYear(y);
  }
  function goToday() {
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
  }
  function openFormForDate(dateStr) {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setPreviewDate(null);
    setPreviewRect(null);
    setForm({ id: null, date: dateStr, endDate: dateStr, continuous: false, time: "09:00", title: "", type: "meeting", shared: true });
    setFormOpen(true);
  }
  function openEventForEdit(ev) {
    const others = !!(ev.ownerUid && currentUser && ev.ownerUid !== currentUser.uid);
    if (others && !isMaster) { // 다른 팀원의 일정은 마스터만 수정 가능
      showNotice(`${ev.ownerName || "다른 팀원"}님이 등록한 일정이라 수정할 수 없어요. 등록한 계정에서 수정해 주세요.`);
      return;
    }
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setPreviewDate(null);
    setPreviewRect(null);
    const hasRange = !!ev.endDate && ev.endDate !== ev.date;
    setForm({ id: ev.id, date: ev.date, endDate: ev.endDate || ev.date, continuous: hasRange, time: ev.time, title: ev.title, type: ev.type, shared: ev.shared !== false,
      ownerUid: others ? ev.ownerUid : null, ownerName: others ? ev.ownerName : null });
    setFormOpen(true);
  }

  // 마스터가 다른 팀원의 일정을 고치거나 지울 때: 그 사람의 원본(calendarData)과 공유본(sharedEvents)을 함께 바꿉니다.
  async function changeOthersEvent(ownerUid, ownerName, payload, remove) {
    const ref = doc(db, "calendarData", ownerUid);
    const sharedRef = doc(db, "sharedEvents", `${ownerUid}_${payload.id}`);
    showNotice(remove ? "삭제하는 중…" : "저장하는 중…");
    try {
      const snap = await getDoc(ref);
      const list = snap.exists() && Array.isArray(snap.data().events) ? snap.data().events : [];
      const original = list.find(e => e.id === payload.id);
      if (!original && !remove) {
        showNotice("원본 일정을 찾지 못했어요. 등록한 사람이 이미 지웠을 수 있어요.");
        return;
      }
      let updated = null;
      if (original) {
        const next = remove
          ? list.filter(e => e.id !== payload.id)
          : list.map(e => e.id === payload.id ? (updated = { ...e, ...payload }) : e)
              .sort((a, b) => a.date === b.date ? (a.time || "").localeCompare(b.time || "") : a.date.localeCompare(b.date));
        await setDoc(ref, { events: next }, { merge: true });
      }
      if (remove || !updated || updated.shared === false) await deleteDoc(sharedRef);
      else await setDoc(sharedRef, { ...updated, ownerUid, ownerName: ownerName || "" });
      showNotice(`${ownerName || "팀원"}님의 일정을 ${remove ? "삭제" : "수정"}했어요.`);
    } catch (err) {
      console.error("관리자 일정 변경 실패", err);
      showNotice(err && err.code === "permission-denied"
        ? "권한이 없어 저장하지 못했어요. Firestore 보안 규칙에 마스터 권한이 적용됐는지 확인해 주세요."
        : `저장하지 못했어요. (${(err && (err.code || err.message)) || "알 수 없는 오류"})`);
    }
  }
  function submitEvent(e) {
    e.preventDefault();
    if (!form.title.trim()) return;
    const finalEndDate = form.continuous && form.endDate && form.endDate >= form.date ? form.endDate : form.date;
    const payload = { id: form.id, date: form.date, endDate: finalEndDate, time: form.time, title: form.title, type: form.type, shared: form.shared };
    if (form.id && form.ownerUid) {
      changeOthersEvent(form.ownerUid, form.ownerName, payload, false);
    } else if (form.id) {
      // 다른 곳(냥비서 등)에서 추가돼 목록에 아직 없으면 새로 넣습니다.
      setEvents(prev => (prev.some(ev => ev.id === form.id) ? prev.map(ev => ev.id === form.id ? payload : ev) : [...prev, payload]).sort((a, b) =>
        a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)
      ));
    } else {
      setEvents(prev => [...prev, { ...payload, id: "e" + Date.now() }].sort((a, b) =>
        a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)
      ));
    }
    setFormOpen(false);
  }
  function deleteEvent(id, ev) {
    const owner = ev && ev.ownerUid && currentUser && ev.ownerUid !== currentUser.uid ? ev : null;
    if (owner) {
      if (!isMaster) { showNotice("마스터 계정으로 로그인해야 다른 팀원의 일정을 지울 수 있어요."); return; }
      setConfirmDelete(owner); // 화면 안 확인 창 (브라우저 confirm은 차단될 수 있음)
      return;
    }
    const removed = events.find(ev => ev.id === id);
    setEvents(prev => prev.filter(ev => ev.id !== id));
    setFormOpen(false);
    if (removed) showUndo("event", removed);
  }
  function addTodo() {
    if (!newTodo.trim()) return;
    setTodos(prev => [...prev, { id: "t" + Date.now(), text: newTodo.trim(), done: false, date: newTodoDate, createdAt: todayStr(), originalDueDate: newTodoDate }]);
    setNewTodo("");
  }
  function toggleTodo(id) {
    setTodos(prev => prev.map(t => t.id === id ? { ...t, done: !t.done } : t));
  }
  function deleteTodo(id) {
    const removed = todos.find(t => t.id === id);
    setTodos(prev => prev.filter(t => t.id !== id));
    if (removed) showUndo("todo", removed);
  }
  function startEditTodo(t) {
    setEditingTodoId(t.id);
    setEditingTodoText(t.text);
    setEditingTodoDate(t.date);
  }
  function cancelEditTodo() {
    setEditingTodoId(null);
  }
  function saveEditTodo() {
    if (!editingTodoText.trim()) { setEditingTodoId(null); return; }
    setTodos(prev => prev.map(t => t.id === editingTodoId ? { ...t, text: editingTodoText.trim(), date: editingTodoDate || t.date } : t));
    setEditingTodoId(null);
  }

  // 셀에 마우스를 올리면 미리보기를 열고, 벗어나면 잠시 뒤 닫습니다.
  // 단, 날짜를 '클릭'해서 연 카드는 고정(pinned)되어 바깥을 클릭하거나 Esc를 누를 때까지 유지됩니다.
  function closePreview() {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setPreviewDate(null);
    setPreviewRect(null);
    setPreviewPinned(false);
    previewAnchorRef.current = null;
  }
  function handleCellEnter(e, dateStr, hasContent) {
    if (previewPinned || !hasContent) return;
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    previewAnchorRef.current = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    setPreviewRect(rect);
    setPreviewDate(dateStr);
  }
  function handleCellLeave() {
    if (previewPinned) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      setPreviewDate(null);
      setPreviewRect(null);
    }, 300);
  }
  // 날짜를 클릭하면 미리보기를 고정해서 엽니다 (내용이 없어도 "일정 추가" 버튼을 쓸 수 있게 항상 엽니다).
  function handleCellClick(e, dateStr) {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    previewAnchorRef.current = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    setPreviewRect(rect);
    setPreviewDate(dateStr);
    setPreviewPinned(true);
  }
  // 스크롤·창 크기 변경 시 카드가 화면에 고정되지 않고 해당 날짜 셀을 따라가도록 위치를 다시 잡습니다.
  useEffect(() => {
    if (!previewDate) return;
    let raf = null;
    const update = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        const el = previewAnchorRef.current;
        if (el && el.isConnected) setPreviewRect(el.getBoundingClientRect());
      });
    };
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [previewDate]);

  function handlePreviewEnter() {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
  }
  function handlePreviewLeave() {
    if (previewPinned) return;
    closePreview();
  }

  // --- 팀 공유 일정 ---
  // 내 캘린더(calendarData/{uid})는 내 전체 일정(공유+비공유)의 원본입니다.
  // shared !== false 인 일정만 sharedEvents 컬렉션에 미러링해서 다른 팀원이 볼 수 있게 합니다.
  const [teamSharedEvents, setTeamSharedEvents] = useState([]);

  const teamSharedRef = useRef([]);
  const [sharedReady, setSharedReady] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setSharedReady(false);
    const unsub = onSnapshot(collection(db, "sharedEvents"), (snap) => {
      const list = snap.docs.map(d => d.data());
      teamSharedRef.current = list;
      setTeamSharedEvents(list);
      setSharedReady(true);
    });
    return unsub;
  }, [currentUser]);

  // 내 공유 일정을 sharedEvents에 맞춥니다.
  // - 내 일정(events)이 바뀔 때와 처음 접속했을 때만 실행합니다. 다른 사람(또는 다른 탭)의 변경에는 반응하지 않습니다.
  //   (예전에는 공유 일정이 바뀔 때마다 모든 탭이 내 공유 일정을 전부 다시 저장해, 오래된 탭과 새 탭이 서로
  //    지우고 되살리며 무한히 저장하다 Firestore 무료 쓰기 한도를 다 써 버렸습니다.)
  // - 원격 내용과 실제로 다른 문서만 저장/삭제합니다.
  useEffect(() => {
    if (!loaded || !currentUser || !sharedReady) return;
    const myName = currentUser.displayName || currentUser.email;
    const remote = new Map(
      teamSharedRef.current.filter(ev => ev.ownerUid === currentUser.uid).map(ev => [ev.id, ev])
    );
    const mine = events.filter(ev => ev.shared !== false);
    const mineIds = new Set(mine.map(ev => ev.id));
    const same = (a, b) => {
      const ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));
    };
    for (const [id] of remote) {
      if (!mineIds.has(id)) deleteDoc(doc(db, "sharedEvents", `${currentUser.uid}_${id}`)).catch(() => {});
    }
    for (const ev of mine) {
      const want = { ...ev, ownerUid: currentUser.uid, ownerName: myName };
      const have = remote.get(ev.id);
      if (!have || !same(have, want)) {
        setDoc(doc(db, "sharedEvents", `${currentUser.uid}_${ev.id}`), want).catch(() => {});
      }
    }
  }, [events, loaded, currentUser, sharedReady]);

  // 캘린더 표시용: 내 일정 전부 + 다른 팀원이 공유한 일정 (내 것 중복 제외)
  const combinedEvents = useMemo(() => {
    if (!currentUser) return events;
    const myName = currentUser.displayName || currentUser.email;
    const own = events.map(ev => ({ ...ev, ownerUid: currentUser.uid, ownerName: myName }));
    const others = teamSharedEvents.filter(ev => ev.ownerUid !== currentUser.uid);
    return [...own, ...others];
  }, [events, teamSharedEvents, currentUser]);

  // --- 담당자 필터 ---
  const [assigneeFilter, setAssigneeFilter] = useState("all"); // "all" | "me" | 담당자 이름
  const assigneeOptions = useMemo(() => {
    const names = new Set();
    for (const ev of combinedEvents) {
      if (ev.ownerName && ev.ownerUid !== currentUser?.uid) names.add(ev.ownerName);
    }
    return Array.from(names).sort();
  }, [combinedEvents, currentUser]);

  const visibleEvents = useMemo(() => {
    if (assigneeFilter === "all") return combinedEvents;
    if (assigneeFilter === "me") return combinedEvents.filter(ev => ev.ownerUid === currentUser?.uid);
    return combinedEvents.filter(ev => ev.ownerName === assigneeFilter);
  }, [combinedEvents, assigneeFilter, currentUser]);

  // --- 검색 ---
  const [searchQuery, setSearchQuery] = useState("");
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return combinedEvents
      .filter(ev => ev.title.toLowerCase().includes(q) || (ev.ownerName || "").toLowerCase().includes(q))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 20);
  }, [combinedEvents, searchQuery]);

  // --- 월간/주간 보기 ---
  const [calendarView, setCalendarView] = useState("month"); // "month" | "week"
  const [mainTab, setMainTab] = useState("calendar"); // "calendar" | "todo" | "yearly"
  const [weekStart, setWeekStart] = useState(() => {
    const t = new Date();
    t.setDate(t.getDate() - t.getDay());
    return fmtDate(t.getFullYear(), t.getMonth(), t.getDate());
  });
  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  function changeWeek(delta) {
    setWeekStart(prev => addDays(prev, delta * 7));
  }
  function goTodayWeek() {
    const t = new Date();
    t.setDate(t.getDate() - t.getDay());
    setWeekStart(fmtDate(t.getFullYear(), t.getMonth(), t.getDate()));
  }

  const todayEvents = useMemo(() => {
    const t = todayStr();
    return visibleEvents.filter(ev => ev.date === t).sort((a, b) => a.time.localeCompare(b.time));
  }, [visibleEvents]);

  const upcomingGrouped = useMemo(() => {
    const t = todayStr();
    const future = visibleEvents.filter(ev => ev.date > t).sort((a, b) =>
      a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)
    );
    const groups = [];
    let currentKey = null;
    for (const ev of future) {
      const [y, m] = ev.date.split("-");
      const key = `${y}-${m}`;
      if (key !== currentKey) {
        groups.push({ key, year: y, month: parseInt(m, 10), events: [] });
        currentKey = key;
      }
      groups[groups.length - 1].events.push(ev);
    }
    return groups;
  }, [visibleEvents]);

  const multiDayEvents = useMemo(() => visibleEvents.filter(ev => ev.endDate && ev.endDate !== ev.date), [visibleEvents]);

  // 연속 일정을 주 단위로 잘라서, 캘린더 그리드 위에 이어지는 막대로 그릴 위치를 계산합니다.
  const barSegments = useMemo(() => {
    const segments = [];
    const weeksCount = grid.length / 7;
    for (let row = 0; row < weeksCount; row++) {
      for (const ev of multiDayEvents) {
        let segStartCol = -1, segEndCol = -1;
        for (let col = 0; col < 7; col++) {
          const day = grid[row * 7 + col];
          if (day == null) continue;
          const dateStr = fmtDate(viewYear, viewMonth, day);
          if (dateStr >= ev.date && dateStr <= ev.endDate) {
            if (segStartCol === -1) segStartCol = col;
            segEndCol = col;
          }
        }
        if (segStartCol !== -1) {
          segments.push({ key: `${ev.ownerUid}_${ev.id}-${row}`, ev, row, segStartCol, segEndCol });
        }
      }
    }
    return segments;
  }, [grid, multiDayEvents, viewYear, viewMonth]);

  const eventsByDate = useMemo(() => {
    const map = {};
    for (const ev of visibleEvents) {
      if (ev.endDate && ev.endDate !== ev.date) continue; // 연속 일정은 별도 막대로 표시
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    }
    for (const k in map) map[k].sort((a, b) => a.time.localeCompare(b.time));
    return map;
  }, [visibleEvents]);

  // 특정 날짜에 표시할 전체 일정(단일일 + 그 날짜를 포함하는 연속 일정)
  function eventsOnDate(dateStr) {
    const single = eventsByDate[dateStr] || [];
    const multi = multiDayEvents.filter(ev => dateStr >= ev.date && dateStr <= ev.endDate);
    return [...multi, ...single];
  }

  // 일정 담당자를 한 음절 배지로 표시합니다. (배지 색은 '사람' 고정색 — 일정 유형과는 별개)
  function renderBadge(ev, size = 13) {
    return (
      <span
        className="rounded-full flex items-center justify-center flex-shrink-0"
        style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.6)}px`, fontWeight: 700, backgroundColor: personColor(ev.ownerName), color: "#fff" }}
      >
        {badgeForName(ev.ownerName)}
      </span>
    );
  }

  const todosByDate = useMemo(() => {
    const map = {};
    for (const td of todos) {
      if (!map[td.date]) map[td.date] = [];
      map[td.date].push(td);
    }
    return map;
  }, [todos]);

  const todayTodos = useMemo(() => todos.filter(t => t.date === todayStr()), [todos]);
  const doneCount = todayTodos.filter(t => t.done).length;

  function shortDateLabel(dateStr) {
    const [, m, d] = dateStr.split("-");
    return `${parseInt(m, 10)}/${parseInt(d, 10)}`;
  }

  function dateWithWeekday(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
    return { md: `${m}/${d}`, wd };
  }

  function daysLate(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const due = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((today - due) / 86400000);
  }

  // 미리보기 카드 위치 계산: 셀 아래쪽에 붙이되, 화면 오른쪽/아래쪽을 넘치면 반대쪽으로
  const previewStyle = useMemo(() => {
    if (!previewRect) return null;
    const cardWidth = 240;
    const viewportW = typeof window !== "undefined" ? window.innerWidth : 1200;
    const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
    let left = previewRect.left;
    if (left + cardWidth > viewportW - 12) left = viewportW - cardWidth - 12;
    if (left < 12) left = 12;
    const spaceBelow = viewportH - previewRect.bottom;
    const openUpward = spaceBelow < 180;
    return {
      position: "fixed",
      left,
      top: openUpward ? undefined : previewRect.bottom + 6,
      bottom: openUpward ? viewportH - previewRect.top + 6 : undefined,
      width: cardWidth,
      zIndex: 60,
    };
  }, [previewRect]);

  const previewEvents = previewDate ? eventsOnDate(previewDate) : [];
  const previewTodos = previewDate ? (todosByDate[previewDate] || []) : [];

  if (!authChecked) {
    return (
      <div className="w-full min-h-screen flex items-center justify-center" style={{ backgroundColor: BG, fontFamily: "'Noto Sans KR', ui-sans-serif, system-ui, sans-serif" }}>
        <p className="text-sm text-gray-400">확인하는 중...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        form={authForm}
        setForm={setAuthForm}
        onSubmit={handleAuthSubmit}
        error={authError}
        loading={authLoading}
      />
    );
  }

  if (!currentUser.displayName) {
    return (
      <NameSetupScreen
        name={nameInput}
        setName={setNameInput}
        onSubmit={handleNameSubmit}
        loading={nameLoading}
      />
    );
  }

  if (!loaded) {
    return (
      <div className="w-full min-h-screen flex items-center justify-center" style={{ backgroundColor: BG, fontFamily: "'Noto Sans KR', ui-sans-serif, system-ui, sans-serif" }}>
        <p className="text-sm text-gray-400">저장된 일정을 불러오는 중...</p>
      </div>
    );
  }

  // --- 목업 스타일 화면용 파생 값 (데이터는 그대로, 보여주는 방식만) ---
  const LINE = "#E5E7EB";
  const cardStyle = { backgroundColor: SURFACE, border: `1px solid ${LINE}` };
  const DOW_HEADERS = ["일", "월", "화", "수", "목", "금", "토"];
  const issueInfo = monthIssueFor(viewYear, viewMonth);
  const monthPrefix = `${viewYear}-${pad(viewMonth + 1)}`;
  const monthEvents = visibleEvents.filter(ev => ev.date <= `${monthPrefix}-31` && (ev.endDate || ev.date) >= `${monthPrefix}-01`);
  const monthTodos = todos.filter(t => t.date.startsWith(monthPrefix));
  const monthHolidays = holidaysInMonth(viewYear, viewMonth);
  const upcomingList = upcomingGrouped.flatMap(g => g.events);
  const todayLabel = (() => { const d = new Date(); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일`; })();
  function dDayLabel(dateStr) {
    const n = -daysLate(dateStr);
    return n === 0 ? "D-day" : `D-${n}`;
  }
  function pillStyle(active) {
    return active
      ? { backgroundColor: "#111827", color: "#FFFFFF", border: "1px solid #111827" }
      : { backgroundColor: "#FFFFFF", color: "#374151", border: `1px solid ${LINE}` };
  }
  function goToTodayAll() {
    goToday();
    goTodayWeek();
  }

  // 할 일 한 줄 (사이드바·할 일 탭 공용) — 체크, 지연 표시, 수정, 삭제
  function renderTodoRow(t, showDate = false) {
    if (editingTodoId === t.id) {
      return (
        <div key={t.id} className="flex items-center gap-2 py-1.5">
          <input
            autoFocus
            value={editingTodoText}
            onChange={(e) => setEditingTodoText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveEditTodo();
              if (e.key === "Escape") cancelEditTodo();
            }}
            className="flex-1 min-w-0 text-sm px-2.5 py-1.5 rounded-lg outline-none border"
            style={{ backgroundColor: SIDEBAR_BG, borderColor: ACCENT }}
          />
          <input
            type="date"
            value={editingTodoDate}
            onChange={(e) => setEditingTodoDate(e.target.value)}
            className="text-xs px-1.5 py-1.5 rounded-lg outline-none border border-gray-200 flex-shrink-0"
            style={{ backgroundColor: SIDEBAR_BG, width: "8.5rem" }}
          />
          <button onClick={saveEditTodo} className="flex-shrink-0" style={{ color: ACCENT }}>
            <Check size={15} />
          </button>
          <button onClick={cancelEditTodo} className="text-gray-300 hover:text-gray-500 flex-shrink-0">
            <X size={15} />
          </button>
        </div>
      );
    }
    const late = !t.done && t.originalDueDate ? daysLate(t.originalDueDate) : 0;
    return (
      <div key={t.id} className="flex items-center gap-2.5 group py-1.5" style={{ minHeight: "40px", borderBottom: "1px solid #F1F2F6" }}>
        <input
          type="checkbox"
          checked={t.done}
          onChange={() => toggleTodo(t.id)}
          className="flex-shrink-0 cursor-pointer"
          style={{ width: "18px", height: "18px", accentColor: ACCENT }}
        />
        <span className={`text-sm flex-1 min-w-0 ${t.done ? "line-through text-gray-400" : ""}`} style={{ color: t.done ? undefined : "#111827" }}>
          {t.text}
          {showDate && <span className="text-xs text-gray-400 ml-1.5">{shortDateLabel(t.date)}</span>}
        </span>
        {late > 0 && (
          <span className="text-xs font-bold flex-shrink-0" style={{ color: "#DC2626" }}>{late}일 지연</span>
        )}
        <button onClick={() => startEditTodo(t)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-300 hover:text-gray-600 transition-opacity flex-shrink-0">
          <Pencil size={13} />
        </button>
        <button onClick={() => deleteTodo(t.id)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-opacity flex-shrink-0">
          <Trash2 size={13} />
        </button>
      </div>
    );
  }

  // 할 일 입력 (사이드바·할 일 탭 공용)
  function renderTodoInput() {
    return (
      <>
        <div className="flex gap-2 mt-2">
          <input
            value={newTodo}
            onChange={(e) => setNewTodo(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") addTodo(); }}
            placeholder="할 일 입력 후 Enter"
            className="flex-1 min-w-0 text-sm px-3 rounded-[10px] outline-none border focus:border-gray-300"
            style={{ backgroundColor: "#F8F9FC", borderColor: LINE, height: "40px" }}
          />
          <button onClick={addTodo} className="px-3 rounded-[10px] text-white flex items-center justify-center" style={{ backgroundColor: ACCENT }}>
            <Plus size={15} />
          </button>
        </div>
        <div className="flex items-center gap-1.5 mt-2">
          {[["오늘", todayStr()], ["내일", addDays(todayStr(), 1)]].map(([label, val]) => (
            <button
              key={label}
              onClick={() => setNewTodoDate(val)}
              className="text-xs font-medium px-2.5 py-1 rounded-lg border flex-shrink-0"
              style={{
                borderColor: newTodoDate === val ? ACCENT : LINE,
                backgroundColor: newTodoDate === val ? ACCENT_SOFT : "transparent",
                color: newTodoDate === val ? ACCENT : "#6B7280",
              }}
            >
              {label}
            </button>
          ))}
          <input
            type="date"
            value={newTodoDate}
            onChange={(e) => setNewTodoDate(e.target.value)}
            className="text-xs px-1.5 py-1 rounded-lg outline-none border border-gray-200 flex-1 min-w-0"
            style={{ backgroundColor: "#F8F9FC" }}
          />
        </div>
        {newTodoDate !== todayStr() && (
          <p className="text-xs mt-2" style={{ color: ACCENT }}>
            {(() => { const [, m, d] = newTodoDate.split("-"); return `${parseInt(m, 10)}월 ${parseInt(d, 10)}일`; })()} 할 일로 추가돼요 (캘린더에서 확인 가능)
          </p>
        )}
      </>
    );
  }

  const futureTodos = todos.filter(t => t.date > todayStr()).sort((a, b) => a.date.localeCompare(b.date));
  const pastDoneTodos = todos.filter(t => t.date < todayStr()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);

  return (
    <div className="w-full min-h-screen overflow-x-hidden" style={{ backgroundColor: BG, color: "#111827", fontFamily: "'Noto Sans KR', ui-sans-serif, system-ui, sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&display=swap');`}</style>

      <div className="mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4" style={{ maxWidth: "1440px" }}>
        {/* Header */}
        <header className="rounded-2xl px-4 sm:px-6 py-4 flex flex-wrap items-center gap-x-6 gap-y-3" style={cardStyle}>
          <div className="flex flex-col gap-0.5" style={{ flex: "1 1 280px" }}>
            <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: ACCENT, letterSpacing: "0.02em" }}>
              <CalendarDays size={14} /> 마케팅부 일정관리
            </span>
            <h1 className="text-lg sm:text-[22px] font-extrabold m-0" style={{ color: "#111827" }}>
              {greetingText()}, {currentUser.displayName || currentUser.email}님
            </h1>
            <span className="text-[13px]" style={{ color: "#6B7280" }}>
              {todayLabel} · 오늘 일정 {todayEvents.length}개 · 남은 할 일 {todayTodos.filter(t => !t.done).length}개
            </span>
            {eventSaveError && <span className="text-xs" style={{ color: "#DC2626" }}>일정 저장에 실패했습니다.</span>}
            {todoSaveError && <span className="text-xs" style={{ color: "#DC2626" }}>할 일 저장에 실패했습니다.</span>}
          </div>

          <div className="relative" style={{ flex: "1 1 300px", maxWidth: "420px" }}>
            <label className="flex items-center gap-2 rounded-[10px] px-3.5" style={{ backgroundColor: "#F1F2F6", height: "44px" }}>
              <Search size={16} className="flex-shrink-0" style={{ color: "#6B7280" }} />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="일정, 할 일, 담당자를 검색하세요..."
                className="flex-1 min-w-0 bg-transparent outline-none text-sm"
                style={{ color: "#111827" }}
              />
              <span className="text-xs text-gray-400 hidden sm:inline flex-shrink-0">Ctrl K</span>
            </label>
            {searchResults.length > 0 && (
              <div
                className="absolute left-0 right-0 mt-1 rounded-xl overflow-y-auto"
                style={{ top: "100%", maxHeight: "320px", backgroundColor: SURFACE, border: `1px solid ${LINE}`, boxShadow: "0 8px 20px rgba(17,24,39,0.12)", zIndex: 50 }}
              >
                {searchResults.map(ev => (
                  <button
                    key={`${ev.ownerUid}_${ev.id}`}
                    onClick={() => { openEventForEdit(ev); setSearchQuery(""); }}
                    className="flex items-center gap-2 w-full text-left px-3 py-2 hover:bg-gray-50"
                  >
                    {renderBadge(ev, 14)}
                    <span className="text-xs text-gray-400 flex-shrink-0">{shortDateLabel(ev.date)}</span>
                    <span className="text-xs truncate" style={{ color: "#111827" }}>{ev.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => openFormForDate(todayStr())}
              className="flex items-center justify-center gap-1.5 px-[18px] rounded-[10px] text-sm font-bold text-white transition-opacity hover:opacity-90 whitespace-nowrap"
              style={{ backgroundColor: ACCENT, height: "44px" }}
            >
              <Plus size={16} strokeWidth={2.5} /> 일정 추가
            </button>

            <input ref={fileInputRef} type="file" accept="application/json" onChange={handleImportFile} className="hidden" />

            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setMenuOpen(o => !o)}
                className="flex items-center justify-center rounded-[10px] text-gray-500 hover:bg-gray-50"
                style={{ border: `1px solid ${LINE}`, width: "44px", height: "44px" }}
                aria-label="메뉴"
              >
                <MoreHorizontal size={18} />
              </button>
              {menuOpen && (
                <div
                  className="absolute right-0 mt-1 rounded-xl overflow-hidden"
                  style={{ top: "100%", width: "170px", backgroundColor: SURFACE, border: `1px solid ${LINE}`, boxShadow: "0 8px 20px rgba(17,24,39,0.12)", zIndex: 50 }}
                >
                  <button onClick={() => { exportData(); setMenuOpen(false); }} className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-xs text-gray-600 hover:bg-gray-50">
                    <Download size={14} /> 백업 내보내기
                  </button>
                  <button onClick={() => { triggerImport(); setMenuOpen(false); }} className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-xs text-gray-600 hover:bg-gray-50">
                    <Upload size={14} /> 백업 가져오기
                  </button>
                  <button onClick={() => signOut(auth)} className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-xs text-gray-600 hover:bg-gray-50" style={{ borderTop: "1px solid #F1F2F6" }}>
                    <LogOut size={14} /> 로그아웃
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* 탭 + 담당자 필터 */}
        <nav className="flex flex-wrap items-center gap-2">
          {[["calendar", "캘린더"], ["todo", "할 일"], ["yearly", "연간 이슈"], ["promo", "통합할인행사"]].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setMainTab(key)}
              className="px-4 rounded-[10px] text-sm font-bold"
              style={{ height: "40px", ...pillStyle(mainTab === key) }}
            >
              {label}
            </button>
          ))}
          <div className="flex-1" />
          <span className="text-xs hidden sm:inline" style={{ color: "#6B7280" }}>담당자 필터</span>
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
            {[["all", "전체", null], ["me", "나", null], ...assigneeOptions.map(n => [n, n, personColor(n)])].map(([key, label, color]) => {
              const active = assigneeFilter === key;
              return (
                <button
                  key={key}
                  onClick={() => setAssigneeFilter(key)}
                  title={label}
                  className="px-2.5 rounded-full text-xs font-bold flex items-center gap-1.5 flex-shrink-0"
                  style={{
                    height: "32px",
                    minWidth: "32px",
                    backgroundColor: active ? (color || "#111827") : "#FFFFFF",
                    color: active ? "#FFFFFF" : "#374151",
                    border: `1px solid ${active ? (color || "#111827") : LINE}`,
                  }}
                >
                  {color && !active && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />}
                  {label}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="flex flex-wrap gap-4 items-start">
          {/* 메인 카드 */}
          <main className="rounded-2xl p-3 sm:p-5 min-w-0 overflow-hidden" style={{ ...cardStyle, flex: "999 1 640px" }} ref={calendarSectionRef}>
            {mainTab === "calendar" && (
              <>
                {/* 툴바 */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-3.5">
                  <button onClick={() => calendarView === "month" ? changeMonth(-1) : changeWeek(-1)} aria-label="이전" className="flex items-center justify-center rounded-[10px] hover:bg-gray-50" style={{ width: "36px", height: "36px", border: `1px solid ${LINE}`, color: "#374151" }}>
                    <ChevronLeft size={16} />
                  </button>
                  <h2 className="m-0 text-lg sm:text-xl font-extrabold text-center" style={{ minWidth: "128px" }}>
                    {calendarView === "month" ? monthLabel : `${dateWithWeekday(weekDates[0]).md} ~ ${dateWithWeekday(weekDates[6]).md}`}
                  </h2>
                  <button onClick={() => calendarView === "month" ? changeMonth(1) : changeWeek(1)} aria-label="다음" className="flex items-center justify-center rounded-[10px] hover:bg-gray-50" style={{ width: "36px", height: "36px", border: `1px solid ${LINE}`, color: "#374151" }}>
                    <ChevronRight size={16} />
                  </button>
                  <button onClick={goToTodayAll} className="px-3.5 rounded-[10px] text-[13px] font-bold hover:bg-gray-50" style={{ height: "36px", border: `1px solid ${LINE}`, color: "#374151" }}>
                    오늘
                  </button>
                  <div className="flex items-center rounded-[10px] overflow-hidden" style={{ border: `1px solid ${LINE}` }}>
                    {[["month", "월"], ["week", "주"]].map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setCalendarView(key)}
                        className="px-3 text-[13px] font-bold"
                        style={{ height: "34px", backgroundColor: calendarView === key ? "#111827" : "transparent", color: calendarView === key ? "#fff" : "#6B7280" }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex-1" />
                  <div className="flex flex-wrap gap-3 text-xs" style={{ color: "#6B7280" }}>
                    {Object.entries(TYPE_STYLES).map(([key, s]) => (
                      <span key={key} className="flex items-center gap-1.5">
                        <span className="rounded-full" style={{ width: "10px", height: "10px", backgroundColor: s.dot }} />{s.label}
                      </span>
                    ))}
                    <span className="flex items-center gap-1.5">
                      <span className="rounded-full" style={{ width: "10px", height: "10px", backgroundColor: "#EF4444" }} />공휴일
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="rounded-sm" style={{ width: "10px", height: "10px", backgroundColor: "#9CA3AF" }} />할 일
                    </span>
                  </div>
                </div>

                {/* 월별 주요 이슈 */}
                {calendarView === "month" && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl px-3.5 py-2.5 mb-3.5" style={{ backgroundColor: "#F7F9FD" }}>
                    <span className="text-xs font-bold" style={{ color: "#374151" }}>{viewMonth + 1}월 주요 이슈</span>
                    <span className="text-[13px] font-bold" style={{ color: "#111827" }}>{issueInfo.issues.join(" · ")}</span>
                    {issueInfo.kw.map(k => (
                      <span key={k} className="text-xs rounded-full px-2.5 py-0.5" style={{ color: "#3B5BDB", backgroundColor: "#EEF2FF" }}>{k}</span>
                    ))}
                  </div>
                )}

                {calendarView === "month" ? (
                  <>
                    <div className="grid grid-cols-7" style={{ borderBottom: `1px solid ${LINE}`, gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
                      {DOW_HEADERS.map((w, i) => (
                        <div key={w} className="text-xs font-bold px-1.5 sm:px-2.5 py-2 min-w-0" style={{ color: i === 0 ? "#DC2626" : i === 6 ? "#2563EB" : "#6B7280" }}>
                          {w}
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7" style={{ position: "relative", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
                      {grid.map((day, idx) => {
                        const col = idx % 7;
                        const row = Math.floor(idx / 7);
                        const cellBorder = { borderLeft: col === 0 ? "none" : "1px solid #EEF0F4", borderBottom: "1px solid #EEF0F4" };
                        if (day === null) return <div key={idx} className="min-h-24 sm:min-h-28 lg:min-h-32 min-w-0" style={{ gridColumn: col + 1, gridRow: row + 1, backgroundColor: "#FAFBFD", ...cellBorder }} />;
                        const dateStr = fmtDate(viewYear, viewMonth, day);
                        const isToday = dateStr === todayStr();
                        const holiday = holidayOf(dateStr);
                        const observance = observanceOf(dateStr);
                        const dayEvents = eventsByDate[dateStr] || [];
                        const dayTodos = todosByDate[dateStr] || [];
                        const coveredByMultiDay = multiDayEvents.some(ev => dateStr >= ev.date && dateStr <= ev.endDate);
                        const hasContent = eventsOnDate(dateStr).length > 0 || dayTodos.length > 0 || !!holiday || !!observance;
                        const maxShown = isMobile ? 2 : 3;
                        const shownEvents = dayEvents.slice(0, isMobile ? 1 : 2);
                        const todoSlots = Math.max(0, maxShown - shownEvents.length);
                        const shownTodos = dayTodos.slice(0, todoSlots);
                        const extra = (dayEvents.length - shownEvents.length) + (dayTodos.length - shownTodos.length);
                        const isSat = col === 6;
                        const isRed = col === 0 || !!holiday;
                        return (
                          <div
                            key={idx}
                            role="button"
                            tabIndex={0}
                            onClick={(e) => handleCellClick(e, dateStr)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleCellClick(e, dateStr); }}
                            onMouseEnter={(e) => handleCellEnter(e, dateStr, hasContent)}
                            onMouseLeave={handleCellLeave}
                            className="min-h-24 sm:min-h-28 lg:min-h-32 p-1 sm:p-1.5 text-left flex flex-col gap-[3px] hover:bg-gray-50 transition-colors cursor-pointer min-w-0"
                            style={{ backgroundColor: isToday ? "#F5F8FF" : undefined, gridColumn: col + 1, gridRow: row + 1, ...cellBorder }}
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className="text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full flex-shrink-0"
                                style={{
                                  color: isToday ? "#FFFFFF" : isRed ? "#DC2626" : isSat ? "#2563EB" : "#111827",
                                  backgroundColor: isToday ? ACCENT : "transparent",
                                }}
                              >
                                {day}
                              </span>
                              {holiday && (
                                <span className="text-[11px] font-bold truncate" style={{ color: "#DC2626" }}>{holiday}</span>
                              )}
                            </div>
                            <div className="flex flex-col gap-[3px] min-w-0" style={{ marginTop: coveredByMultiDay ? "20px" : undefined }}>
                              {shownEvents.map(ev => {
                                const s = styleFor(ev.type);
                                return (
                                  <button
                                    key={`${ev.ownerUid}_${ev.id}`}
                                    onClick={(e) => { e.stopPropagation(); openEventForEdit(ev); }}
                                    title={`${ev.time} ${ev.title}${ev.ownerName ? ` · ${ev.ownerName}` : ""}`}
                                    className="text-[11px] leading-4 px-1.5 py-0.5 rounded-md truncate flex items-center gap-1 w-full min-w-0 text-left font-medium"
                                    style={{ backgroundColor: s.soft, color: s.text }}
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: personColor(ev.ownerName) }} />
                                    <span className="truncate">{ev.time} {ev.title}</span>
                                  </button>
                                );
                              })}
                              {shownTodos.map(td => (
                                <button
                                  key={td.id}
                                  onClick={(e) => { e.stopPropagation(); toggleTodo(td.id); }}
                                  title={td.text}
                                  className="text-[11px] leading-4 px-1.5 py-0.5 rounded-md truncate flex items-center gap-1 w-full min-w-0 text-left"
                                  style={{ backgroundColor: TODO_SOFT, color: td.done ? "#9CA3AF" : TODO_TEXT }}
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-sm border flex items-center justify-center flex-shrink-0"
                                    style={{ borderColor: "#9CA3AF", backgroundColor: td.done ? "#9CA3AF" : "transparent" }}
                                  >
                                    {td.done && <Check size={8} color="#FFFFFF" strokeWidth={3} />}
                                  </span>
                                  <span className={`truncate ${td.done ? "line-through" : ""}`}>{td.text}</span>
                                </button>
                              ))}
                              {extra > 0 && (
                                <span className="text-[11px] px-1.5" style={{ color: "#6B7280" }}>+{extra}개 더</span>
                              )}
                              {observance && (
                                <span className="text-[11px] px-1.5 truncate mt-auto" style={{ color: "#6B7280" }}>{observance}</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {barSegments.map(seg => {
                        const s = styleFor(seg.ev.type);
                        return (
                          <button
                            key={seg.key}
                            onClick={(e) => { e.stopPropagation(); openEventForEdit(seg.ev); }}
                            title={`${seg.ev.time} ${seg.ev.title}`}
                            className="text-[11px] rounded-md truncate flex items-center gap-1 text-left px-1.5 font-medium"
                            style={{
                              gridColumnStart: seg.segStartCol + 1,
                              gridColumnEnd: seg.segEndCol + 2,
                              gridRowStart: seg.row + 1,
                              alignSelf: "start",
                              justifySelf: "stretch",
                              margin: "30px 4px 0",
                              height: "18px",
                              zIndex: 5,
                              backgroundColor: s.soft,
                              color: s.text,
                            }}
                          >
                            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: personColor(seg.ev.ownerName) }} />
                            <span className="opacity-70">{seg.ev.time}</span>
                            <span className="truncate">{seg.ev.title}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs mt-2.5 mb-0" style={{ color: "#6B7280" }}>
                      날짜에 마우스를 올리면 전체 일정을 미리볼 수 있어요 · 월요일 시작
                    </p>
                  </>
                ) : (
                  <div className="flex flex-col gap-2">
                    {weekDates.map(dateStr => {
                      const dEvents = eventsOnDate(dateStr);
                      const dTodos = todosByDate[dateStr] || [];
                      const { md, wd } = dateWithWeekday(dateStr);
                      const isToday = dateStr === todayStr();
                      const holiday = holidayOf(dateStr);
                      const observance = observanceOf(dateStr);
                      const red = wd === "일" || !!holiday;
                      return (
                        <div key={dateStr} className="rounded-xl p-3" style={{ backgroundColor: isToday ? "#F5F8FF" : "transparent", border: "1px solid #EEF0F4" }}>
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="text-sm font-extrabold" style={{ color: isToday ? ACCENT : red ? "#DC2626" : wd === "토" ? "#2563EB" : "#111827" }}>{md}</span>
                            <span className="text-xs text-gray-400">({wd})</span>
                            {holiday && <span className="text-xs font-bold" style={{ color: "#DC2626" }}>{holiday}</span>}
                            {observance && <span className="text-xs" style={{ color: "#6B7280" }}>{observance}</span>}
                            <button onClick={() => openFormForDate(dateStr)} className="ml-auto text-gray-300 hover:text-gray-600">
                              <Plus size={15} />
                            </button>
                          </div>
                          {dEvents.length === 0 && dTodos.length === 0 ? (
                            <p className="text-xs text-gray-300 py-1">일정 없음</p>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {dEvents.map(ev => {
                                const s = styleFor(ev.type);
                                return (
                                  <button
                                    key={`${ev.ownerUid}_${ev.id}`}
                                    onClick={() => openEventForEdit(ev)}
                                    className="flex items-center gap-2 text-left px-2 py-1.5 rounded-lg"
                                    style={{ backgroundColor: s.soft }}
                                  >
                                    {renderBadge(ev, 14)}
                                    <span className="text-xs flex-shrink-0" style={{ color: s.text }}>{ev.time}</span>
                                    <span className="text-xs font-medium truncate" style={{ color: s.text }}>{ev.title}</span>
                                  </button>
                                );
                              })}
                              {dTodos.map(td => (
                                <button
                                  key={td.id}
                                  onClick={() => toggleTodo(td.id)}
                                  className="flex items-center gap-2 text-left px-2 py-1 rounded-lg hover:bg-gray-50"
                                >
                                  <span
                                    className="w-3 h-3 rounded-sm border flex items-center justify-center flex-shrink-0"
                                    style={{ borderColor: "#9CA3AF", backgroundColor: td.done ? "#9CA3AF" : "transparent" }}
                                  >
                                    {td.done && <Check size={8} color="#FFFFFF" strokeWidth={3} />}
                                  </span>
                                  <span className={`text-xs truncate ${td.done ? "line-through text-gray-400" : "text-gray-700"}`}>{td.text}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {mainTab === "todo" && (
              <>
                <h2 className="m-0 mb-1 text-xl font-extrabold">할 일</h2>
                <p className="m-0 mb-4 text-[13px]" style={{ color: "#6B7280" }}>완료하지 못한 할 일은 다음날로 자동 이월됩니다.</p>
                <div className="flex flex-wrap gap-4">
                  {[
                    ["오늘", todayTodos, false],
                    ["예정", futureTodos, true],
                    ["지난 할 일", pastDoneTodos, true],
                  ].map(([title, list, showDate]) => (
                    <section key={title} className="rounded-xl p-3.5 min-w-0" style={{ flex: "1 1 260px", border: `1px solid ${LINE}` }}>
                      <h3 className="m-0 mb-2.5 text-sm font-extrabold">
                        {title} <span className="font-medium" style={{ color: "#6B7280" }}>{list.length}</span>
                      </h3>
                      {list.length === 0 ? (
                        <p className="text-xs text-gray-400 py-2">없음</p>
                      ) : (
                        list.map(t => renderTodoRow(t, showDate))
                      )}
                      {title === "오늘" && renderTodoInput()}
                    </section>
                  ))}
                </div>
              </>
            )}

            {mainTab === "yearly" && (
              <>
                <div className="flex items-center gap-2 mb-1">
                  <button onClick={() => setViewYear(y => y - 1)} aria-label="이전 해" className="flex items-center justify-center rounded-[10px] hover:bg-gray-50" style={{ width: "32px", height: "32px", border: `1px solid ${LINE}`, color: "#374151" }}>
                    <ChevronLeft size={15} />
                  </button>
                  <h2 className="m-0 text-xl font-extrabold">{viewYear} 연간 이슈</h2>
                  <button onClick={() => setViewYear(y => y + 1)} aria-label="다음 해" className="flex items-center justify-center rounded-[10px] hover:bg-gray-50" style={{ width: "32px", height: "32px", border: `1px solid ${LINE}`, color: "#374151" }}>
                    <ChevronRight size={15} />
                  </button>
                </div>
                <p className="m-0 mb-4 text-[13px]" style={{ color: "#6B7280" }}>
                  월별 주요 이슈·시즈널 키워드·공휴일과 내 일정 수입니다. 달을 누르면 캘린더로 이동해요.
                </p>
                <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
                  {MONTH_ISSUES.map((_, i) => {
                    const info = monthIssueFor(viewYear, i);
                    const hols = holidaysInMonth(viewYear, i);
                    const prefix = `${viewYear}-${pad(i + 1)}`;
                    const evCount = visibleEvents.filter(ev => ev.date <= `${prefix}-31` && (ev.endDate || ev.date) >= `${prefix}-01`).length;
                    const isCur = viewYear === now.getFullYear() && i === now.getMonth();
                    return (
                      <button
                        key={i}
                        onClick={() => { setViewMonth(i); setCalendarView("month"); setMainTab("calendar"); }}
                        className="text-left rounded-xl p-3.5 flex flex-col gap-2 hover:shadow-sm transition-shadow"
                        style={{ backgroundColor: "#FFFFFF", border: `1px solid ${isCur ? ACCENT : LINE}`, color: "#111827" }}
                      >
                        <span className="flex items-baseline gap-2">
                          <span className="text-2xl font-extrabold" style={{ color: ACCENT }}>{String(i + 1).padStart(2, "0")}</span>
                          <span className="text-sm font-bold">{info.issues.join(" · ")}</span>
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {info.kw.map(k => (
                            <span key={k} className="text-[11px] rounded-full px-2 py-0.5" style={{ color: "#3B5BDB", backgroundColor: "#EEF2FF" }}>{k}</span>
                          ))}
                        </span>
                        <span className="text-xs leading-[18px]" style={{ color: "#DC2626" }}>
                          {hols.length ? hols.map(h => `${h.day}일 ${h.name}`).join(", ") : (viewYear === 2026 || viewYear === 2027 ? "공휴일 없음" : "공휴일 정보 없음")}
                        </span>
                        <span className="text-xs font-bold" style={{ color: evCount ? ACCENT : "#9CA3AF" }}>내 일정 {evCount}개</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {mainTab === "promo" && (
              <>
                <h2 className="m-0 mb-1 text-xl font-extrabold">2027 계통 통합할인행사 일정</h2>
                <p className="m-0 mb-4 text-[13px]" style={{ color: "#6B7280" }}>
                  참고용 · 2026년 12월 기준 확정본(총 25회). 기간·프로모션은 대내외 사정으로 일부 조정될 수 있어요.
                </p>
                <div className="flex flex-col gap-2">
                  {PROMO_2027.map(p => {
                    const s = dateWithWeekday(p.start), e = dateWithWeekday(p.end);
                    const today = todayStr();
                    const isNow = today >= p.start && today <= p.end;
                    const isPast = today > p.end;
                    const gap = PROMO_2027_GAPS.find(g => g.start > p.end && g.start <= addDays(p.end, 1));
                    const g1 = gap && dateWithWeekday(gap.start), g2 = gap && dateWithWeekday(gap.end);
                    return (
                      <React.Fragment key={p.start}>
                        <div className="rounded-xl p-3 flex flex-wrap items-start gap-x-4 gap-y-1.5" style={{ border: `1px solid ${isNow ? ACCENT : LINE}`, backgroundColor: isNow ? "#F5F8FF" : "#FFFFFF", opacity: isPast ? 0.55 : 1 }}>
                          <div className="shrink-0" style={{ width: "120px" }}>
                            <div className="text-sm font-extrabold" style={{ color: ACCENT }}>{p.month}월 {p.round}{isNow && <span className="ml-1.5 text-[11px] rounded-full px-1.5 py-0.5 text-white" style={{ backgroundColor: ACCENT }}>진행 중</span>}</div>
                            <div className="text-xs font-bold mt-0.5" style={{ color: "#374151" }}>{s.md}({s.wd}) ~ {e.md}({e.wd})</div>
                            <div className="text-[11px]" style={{ color: "#9CA3AF" }}>{p.days}일간</div>
                          </div>
                          <div className="flex-1 min-w-[200px] flex flex-col gap-1">
                            <div className="text-sm font-bold" style={{ color: "#111827" }}>{p.title}</div>
                            {(p.flyerEval || p.joinEval) && (
                              <div className="flex flex-wrap gap-1">
                                {p.flyerEval && <span className="text-[11px] font-bold rounded-full px-2 py-0.5" style={{ color: "#B45309", backgroundColor: "#FEF3C7" }}>전단평가</span>}
                                {p.joinEval && <span className="text-[11px] font-bold rounded-full px-2 py-0.5" style={{ color: "#047857", backgroundColor: "#D1FAE5" }}>참여도평가</span>}
                              </div>
                            )}
                            {p.theme && <div className="text-xs" style={{ color: "#6B7280" }}>주제: {p.theme}</div>}
                            <div className="flex flex-wrap gap-1">
                              {p.keywords.map(k => (
                                <span key={k} className="text-[11px] rounded-full px-2 py-0.5" style={{ color: "#3B5BDB", backgroundColor: "#EEF2FF" }}>#{k}</span>
                              ))}
                            </div>
                            {(p.solarTerm || p.memo) && (
                              <div className="text-[11px]" style={{ color: "#6B7280" }}>
                                {p.solarTerm && <>절기 {p.solarTerm}</>}{p.solarTerm && p.memo && " · "}{p.memo}
                              </div>
                            )}
                          </div>
                          {p.deadlines && (
                            <div className="shrink-0 grid gap-x-2 text-[11px] leading-[17px]" style={{ gridTemplateColumns: "auto auto", color: "#374151" }}>
                              {[["request", "상품제출 요청", "D-42"], ["second", "2차상품 제출", "D-21"], ["plan", "상품본부 기획완료", "D-14"], ["confirm", "상품본부 확정", "D-10"], ["publish", "문서시행·전단등재", "D-7"]].map(([k, label, dd]) => {
                                const v = p.deadlines[k];
                                if (!v) return null;
                                const w = dateWithWeekday(v);
                                const passed = todayStr() > v;
                                return (
                                  <React.Fragment key={k}>
                                    <span style={{ color: "#9CA3AF" }}>{label}<span className="ml-1">{dd}</span></span>
                                    <span className="font-bold" style={{ color: passed ? "#9CA3AF" : "#111827", textDecoration: passed ? "line-through" : "none" }}>{w.md}({w.wd})</span>
                                  </React.Fragment>
                                );
                              })}
                            </div>
                          )}
                        </div>
                        {gap && (
                          <div className="text-xs text-center py-1" style={{ color: "#9CA3AF" }}>
                            {g1.md}({g1.wd}) ~ {g2.md}({g2.wd}) {gap.days}일간 행사 없음
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </>
            )}
          </main>

          {/* 오른쪽 사이드 */}
          <aside className="flex flex-col gap-4 min-w-0" style={{ flex: "1 1 300px" }}>
            <section className="rounded-2xl p-[18px]" style={cardStyle}>
              <h3 className="m-0 mb-3 text-[15px] font-extrabold">오늘 일정</h3>
              {todayEvents.length === 0 ? (
                <p className="text-xs text-gray-400 py-1">오늘 등록된 일정이 없습니다.</p>
              ) : (
                todayEvents.map(ev => {
                  const s = styleFor(ev.type);
                  const mine = !ev.ownerUid || ev.ownerUid === currentUser.uid || isMaster;
                  return (
                    <div key={`${ev.ownerUid}_${ev.id}`} className="flex gap-2.5 items-start py-2 group" style={{ borderBottom: "1px solid #F1F2F6" }}>
                      <span className="self-stretch rounded-sm flex-shrink-0" style={{ width: "4px", backgroundColor: s.dot }} />
                      <span className="flex flex-col gap-0.5 flex-1 min-w-0">
                        <span className="text-[13px] font-bold truncate">{ev.title}</span>
                        <span className="text-xs" style={{ color: "#6B7280" }}>
                          {ev.endDate && ev.endDate !== ev.date ? `${shortDateLabel(ev.date)} ~ ${shortDateLabel(ev.endDate)} · ` : ""}{ev.time} · {ev.ownerName || "나"} · {s.label}
                        </span>
                      </span>
                      {mine && (
                        <>
                          <button onClick={() => openEventForEdit(ev)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-300 hover:text-gray-600 transition-opacity flex-shrink-0">
                            <Pencil size={13} />
                          </button>
                          <button onClick={() => deleteEvent(ev.id, ev)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-opacity flex-shrink-0">
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            <section ref={todoSectionRef} className="rounded-2xl p-[18px]" style={cardStyle}>
              <h3 className="m-0 mb-2 text-[15px] font-extrabold">
                오늘 할 일 {todayTodos.length > 0 && <span className="text-xs font-medium" style={{ color: "#6B7280" }}>{doneCount}/{todayTodos.length} 완료</span>}
              </h3>
              {todayTodos.length === 0 ? (
                <p className="text-xs text-gray-400 py-1">오늘 할 일이 없습니다. 완료하지 못한 할 일은 다음날로 자동 이월됩니다.</p>
              ) : (
                todayTodos.map(t => renderTodoRow(t))
              )}
              {renderTodoInput()}
            </section>

            <section className="rounded-2xl p-[18px]" style={cardStyle}>
              <h3 className="m-0 mb-2 text-[15px] font-extrabold">다가오는 일정</h3>
              {upcomingList.length === 0 ? (
                <p className="text-xs text-gray-400 py-1">예정된 일정이 없습니다. 캘린더에서 날짜를 눌러 추가하세요.</p>
              ) : (
                <>
                  {upcomingList.slice(0, 8).map(ev => {
                    const mine = !ev.ownerUid || ev.ownerUid === currentUser.uid || isMaster;
                    const { md, wd } = dateWithWeekday(ev.date);
                    return (
                      <div key={`${ev.ownerUid}_${ev.id}`} className="flex items-center gap-2.5 py-[7px] group">
                        <span className="text-[11px] font-extrabold rounded-md px-1.5 py-[3px] text-center flex-shrink-0" style={{ color: ACCENT, backgroundColor: ACCENT_SOFT, minWidth: "40px" }}>
                          {dDayLabel(ev.date)}
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: styleFor(ev.type).dot }} />
                        <button onClick={() => openEventForEdit(ev)} className="flex-1 min-w-0 text-left text-[13px] truncate" title={`${ev.title}${ev.ownerName ? ` · ${ev.ownerName}` : ""}`}>
                          {ev.title}
                        </button>
                        <span className="text-xs flex-shrink-0" style={{ color: "#6B7280" }}>{md}({wd})</span>
                        {mine && (
                          <>
                            <button onClick={() => openEventForEdit(ev)} title="수정" className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-300 hover:text-gray-600 transition-opacity flex-shrink-0">
                              <Pencil size={12} />
                            </button>
                            <button onClick={() => deleteEvent(ev.id, ev)} title="삭제" className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-gray-300 hover:text-red-500 transition-opacity flex-shrink-0">
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                  {upcomingList.length > 8 && (
                    <p className="text-xs mt-1" style={{ color: "#6B7280" }}>+{upcomingList.length - 8}개 더</p>
                  )}
                </>
              )}
            </section>

            <section className="rounded-2xl p-[18px]" style={cardStyle}>
              <h3 className="m-0 mb-2.5 text-[15px] font-extrabold">{viewMonth + 1}월 한눈에</h3>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="rounded-xl px-3 py-2.5" style={{ backgroundColor: "#F7F9FD" }}>
                  <p className="text-xs m-0" style={{ color: "#6B7280" }}>일정</p>
                  <p className="text-lg font-extrabold m-0" style={{ color: ACCENT }}>{monthEvents.length}개</p>
                </div>
                <div className="rounded-xl px-3 py-2.5" style={{ backgroundColor: "#F7F9FD" }}>
                  <p className="text-xs m-0" style={{ color: "#6B7280" }}>할 일 완료</p>
                  <p className="text-lg font-extrabold m-0" style={{ color: ACCENT }}>{monthTodos.filter(t => t.done).length}/{monthTodos.length}</p>
                </div>
              </div>
              {monthHolidays.length > 0 && (
                <p className="text-xs m-0 leading-5" style={{ color: "#DC2626" }}>
                  {monthHolidays.map(h => `${h.day}일 ${h.name}`).join(" · ")}
                </p>
              )}
            </section>
          </aside>
        </div>
      </div>

      {/* Hover preview card: 날짜 셀에 마우스를 올리면 해당 날짜의 전체 일정/할 일 목록 */}
      {previewDate && previewStyle && !formOpen && (
        <div
          ref={previewCardRef}
          style={previewStyle}
          onMouseEnter={handlePreviewEnter}
          onMouseLeave={handlePreviewLeave}
        >
          <div
            className="rounded-xl p-3.5"
            style={{
              backgroundColor: SURFACE,
              border: "1px solid #E5E7EB",
              boxShadow: "0 12px 28px rgba(17,24,39,0.14)",
            }}
          >
            <div className="flex items-center justify-between mb-2.5 gap-2">
              <span className="text-xs font-semibold" style={{ color: "#111827" }}>
                {previewDate.slice(5).replace("-", "월 ")}일
              </span>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {previewDate === todayStr() && (
                  <span className="text-xs px-1.5 py-0.5 rounded" style={{ backgroundColor: ACCENT_SOFT, color: ACCENT }}>오늘</span>
                )}
                <button
                  onClick={() => openFormForDate(previewDate)}
                  className="flex items-center gap-0.5 text-xs font-medium px-2 py-1 rounded-lg text-white"
                  style={{ backgroundColor: ACCENT }}
                >
                  <Plus size={11} /> 일정 추가
                </button>
              </div>
            </div>

            {(holidayOf(previewDate) || observanceOf(previewDate)) && (
              <p className="text-xs mb-2 -mt-1">
                {holidayOf(previewDate) && <span className="font-bold" style={{ color: "#DC2626" }}>{holidayOf(previewDate)}</span>}
                {holidayOf(previewDate) && observanceOf(previewDate) && <span className="text-gray-300"> · </span>}
                {observanceOf(previewDate) && <span style={{ color: "#6B7280" }}>{observanceOf(previewDate)}</span>}
              </p>
            )}
            {previewEvents.length === 0 && previewTodos.length === 0 ? (
              <p className="text-xs text-gray-400">등록된 일정이 없습니다.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {previewEvents.map(ev => {
                  const own = !ev.ownerUid || !currentUser || ev.ownerUid === currentUser.uid;
                  const mine = own || isMaster;
                  return (
                    <div key={`${ev.ownerUid}_${ev.id}`} className="flex items-start gap-1">
                      <button
                        onClick={() => openEventForEdit(ev)}
                        title={mine ? "눌러서 수정" : `${ev.ownerName || "다른 팀원"}님의 일정`}
                        className="flex items-start gap-2 flex-1 min-w-0 text-left hover:bg-gray-50 rounded-md p-0.5 -m-0.5"
                      >
                        {renderBadge(ev, 14)}
                        {React.createElement(styleFor(ev.type).icon, { size: 12, style: { color: styleFor(ev.type).dot, marginTop: 2, flexShrink: 0 } })}
                        <div className="min-w-0">
                          <p className="text-xs font-medium" style={{ color: "#111827" }}>{ev.title}</p>
                          <p className="text-xs text-gray-400">
                            {ev.endDate && ev.endDate !== ev.date ? `${ev.date} ~ ${ev.endDate} · ${ev.time}` : ev.time}
                            {!own && ` · ${ev.ownerName || "다른 팀원"}`}
                          </p>
                        </div>
                      </button>
                      {mine && (
                        <>
                          <button onClick={() => openEventForEdit(ev)} title="수정" className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex-shrink-0">
                            <Pencil size={13} />
                          </button>
                          <button onClick={() => { setPreviewDate(null); setPreviewRect(null); deleteEvent(ev.id, ev); }} title="삭제" className="p-1 rounded-md text-gray-400 hover:text-red-500 hover:bg-gray-100 flex-shrink-0">
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
                {previewTodos.length > 0 && previewEvents.length > 0 && (
                  <div style={{ borderTop: "1px solid #F1F2F6", margin: "2px 0" }} />
                )}
                {previewTodos.map(td => (
                  <button
                    key={td.id}
                    onClick={(e) => { e.stopPropagation(); toggleTodo(td.id); }}
                    className="flex items-start gap-2 w-full text-left hover:bg-gray-50 rounded-md p-0.5 -m-0.5"
                  >
                    <span
                      className="w-3 h-3 rounded-sm border flex items-center justify-center flex-shrink-0"
                      style={{ marginTop: 2, borderColor: "#9CA3AF", backgroundColor: td.done ? "#9CA3AF" : "transparent" }}
                    >
                      {td.done && <Check size={8} color="#FFFFFF" strokeWidth={3} />}
                    </span>
                    <p className={`text-xs ${td.done ? "line-through text-gray-400" : "text-gray-700"}`}>{td.text}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 다른 팀원 일정 삭제 확인 */}
      {confirmDelete && (
        <div className="fixed inset-0 flex items-center justify-center px-4" style={{ backgroundColor: "rgba(17,24,39,0.35)", zIndex: 90 }}>
          <div className="w-full max-w-xs rounded-2xl p-5" style={{ backgroundColor: SURFACE }}>
            <p className="text-sm font-semibold mb-1" style={{ color: "#111827" }}>일정을 삭제할까요?</p>
            <p className="text-xs mb-4" style={{ color: "#6B7280" }}>
              {confirmDelete.ownerName || "팀원"}님의 '{confirmDelete.title}' 일정을 삭제합니다. 되돌릴 수 없어요.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmDelete(null)} className="flex-1 py-2 rounded-lg text-sm" style={{ backgroundColor: "#F3F4F6", color: "#374151" }}>취소</button>
              <button
                onClick={() => {
                  const o = confirmDelete;
                  setConfirmDelete(null);
                  setFormOpen(false);
                  changeOthersEvent(o.ownerUid, o.ownerName, { id: o.id }, true);
                }}
                className="flex-1 py-2 rounded-lg text-sm font-semibold text-white"
                style={{ backgroundColor: "#EF4444" }}
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 안내 토스트 */}
      {notice && !undoInfo && (
        <div
          className="fixed left-1/2 px-4 py-2.5 rounded-xl text-sm"
          style={{ bottom: "24px", transform: "translateX(-50%)", backgroundColor: "#111827", color: "#fff", zIndex: 100, boxShadow: "0 8px 24px rgba(0,0,0,0.25)", maxWidth: "90vw" }}
        >
          {notice}
        </div>
      )}

      {/* 삭제 되돌리기 토스트 */}
      {undoInfo && (
        <div
          className="fixed left-1/2 flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm"
          style={{ bottom: "24px", transform: "translateX(-50%)", backgroundColor: "#111827", color: "#fff", zIndex: 100, boxShadow: "0 8px 24px rgba(0,0,0,0.25)" }}
        >
          <span>{undoInfo.type === "event" ? "일정이 삭제되었습니다." : "할 일이 삭제되었습니다."}</span>
          <button onClick={handleUndo} className="font-semibold" style={{ color: ACCENT === "#4F73F5" ? "#93A9FF" : ACCENT }}>
            되돌리기
          </button>
        </div>
      )}

      {/* 가져오기 미리보기 모달 */}
      {importPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ backgroundColor: "rgba(17,24,39,0.35)" }}>
          <div className="w-full max-w-sm rounded-2xl p-5" style={{ backgroundColor: SURFACE }}>
            <div className="flex items-center justify-between mb-4">
              <span className="text-sm font-semibold" style={{ color: "#111827" }}>가져오기 미리보기</span>
              <button type="button" onClick={cancelImport} className="text-gray-400 hover:text-gray-600">
                <X size={16} />
              </button>
            </div>

            <div className="rounded-lg p-3 mb-3" style={{ backgroundColor: SIDEBAR_BG }}>
              <p className="text-xs text-gray-600 mb-1">
                일정 <span className="font-semibold" style={{ color: ACCENT }}>{importPreview.events.length}개</span> 정상 확인
                {importPreview.eventsSkipped > 0 && (
                  <span style={{ color: "#EF4444" }}> · {importPreview.eventsSkipped}개 형식 오류로 제외</span>
                )}
              </p>
              <p className="text-xs text-gray-600">
                할 일 <span className="font-semibold" style={{ color: ACCENT }}>{importPreview.todos.length}개</span> 정상 확인
                {importPreview.todosSkipped > 0 && (
                  <span style={{ color: "#EF4444" }}> · {importPreview.todosSkipped}개 형식 오류로 제외</span>
                )}
              </p>
            </div>

            <p className="text-xs text-gray-500 mb-4">
              적용하면 현재 화면의 일정·할 일이 이 파일 내용으로 전부 교체됩니다.
            </p>

            <button
              onClick={applyImport}
              className="w-full py-2.5 rounded-lg text-sm font-medium text-white mb-2"
              style={{ backgroundColor: ACCENT }}
            >
              적용하기
            </button>
            <button
              onClick={cancelImport}
              className="w-full py-2.5 rounded-lg text-sm font-medium"
              style={{ color: "#6B7280", backgroundColor: SIDEBAR_BG }}
            >
              취소
            </button>
          </div>
        </div>
      )}

      {/* Add event modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ backgroundColor: "rgba(17,24,39,0.35)" }}>
          <div className="w-full max-w-sm rounded-2xl p-5" style={{ backgroundColor: SURFACE }}>
            <div className="flex items-center justify-between mb-4">
              <span className="text-sm font-semibold" style={{ color: "#111827" }}>{form.id ? "일정 수정" : "일정 추가"}
                {form.ownerUid && <span className="ml-1.5 text-xs font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: "#FEF3C7", color: "#92400E" }}>{form.ownerName || "팀원"}님 일정 · 관리자 수정</span>}
              </span>
              <button type="button" onClick={() => setFormOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X size={16} />
              </button>
            </div>

            <label className="text-xs font-medium text-gray-500 block mb-1">제목</label>
            <input
              autoFocus
              value={form.title}
              onChange={(e) => setForm(f => ({ ...f, title: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter") submitEvent(e); }}
              placeholder="예: 유통영업팀 회의"
              className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 focus:border-gray-300 mb-3"
              style={{ backgroundColor: SIDEBAR_BG }}
            />

            <div className="flex items-center gap-2 mb-3">
              <input
                type="checkbox"
                id="continuous-checkbox"
                checked={form.continuous}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setForm(f => ({
                    ...f,
                    continuous: checked,
                    endDate: checked ? (f.endDate && f.endDate >= f.date ? f.endDate : f.date) : f.date,
                  }));
                }}
                className="w-4 h-4 rounded"
                style={{ accentColor: ACCENT }}
              />
              <label htmlFor="continuous-checkbox" className="text-xs font-medium text-gray-600">연속 (여러 날에 걸친 일정)</label>
            </div>

            {!form.continuous ? (
              <div className="flex gap-3 mb-3">
                <div className="flex-1">
                  <label className="text-xs font-medium text-gray-500 block mb-1">날짜</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm(f => ({ ...f, date: e.target.value, endDate: e.target.value }))}
                    className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 focus:border-gray-300"
                    style={{ backgroundColor: SIDEBAR_BG }}
                  />
                </div>
                <div className="w-28">
                  <label className="text-xs font-medium text-gray-500 block mb-1">시간</label>
                  <input
                    type="time"
                    value={form.time}
                    onChange={(e) => setForm(f => ({ ...f, time: e.target.value }))}
                    className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 focus:border-gray-300"
                    style={{ backgroundColor: SIDEBAR_BG }}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="flex gap-3 mb-3">
                  <div className="flex-1">
                    <label className="text-xs font-medium text-gray-500 block mb-1">시작일</label>
                    <input
                      type="date"
                      value={form.date}
                      onChange={(e) => setForm(f => ({
                        ...f,
                        date: e.target.value,
                        endDate: f.endDate && f.endDate >= e.target.value ? f.endDate : e.target.value,
                      }))}
                      className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 focus:border-gray-300"
                      style={{ backgroundColor: SIDEBAR_BG }}
                    />
                  </div>
                  <div className="flex-1">
                    <label className="text-xs font-medium text-gray-500 block mb-1">종료일</label>
                    <input
                      type="date"
                      value={form.endDate}
                      min={form.date}
                      onChange={(e) => setForm(f => ({ ...f, endDate: e.target.value }))}
                      className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 focus:border-gray-300"
                      style={{ backgroundColor: SIDEBAR_BG }}
                    />
                  </div>
                </div>
                <div className="w-28 mb-3">
                  <label className="text-xs font-medium text-gray-500 block mb-1">시간</label>
                  <input
                    type="time"
                    value={form.time}
                    onChange={(e) => setForm(f => ({ ...f, time: e.target.value }))}
                    className="w-full text-sm px-3 py-2 rounded-lg outline-none border border-gray-200 focus:border-gray-300"
                    style={{ backgroundColor: SIDEBAR_BG }}
                  />
                </div>
              </>
            )}

            <label className="text-xs font-medium text-gray-500 block mb-1.5">유형</label>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {Object.entries(TYPE_STYLES).map(([key, s]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, type: key }))}
                  className="text-xs font-medium py-2 rounded-lg flex items-center justify-center gap-1.5 border"
                  style={{
                    borderColor: form.type === key ? s.dot : "#E5E7EB",
                    backgroundColor: form.type === key ? s.soft : "transparent",
                    color: form.type === key ? s.text : "#6B7280",
                  }}
                >
                  {React.createElement(s.icon, { size: 13 })} {s.label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 mb-5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.shared}
                onChange={(e) => setForm(f => ({ ...f, shared: e.target.checked }))}
                className="w-4 h-4 rounded"
                style={{ accentColor: ACCENT }}
              />
              <span className="text-xs font-medium text-gray-600">
                팀에 공유 (체크 해제하면 나에게만 보여요)
              </span>
            </label>

            <button
              type="button"
              onClick={submitEvent}
              disabled={!form.title.trim()}
              className="w-full py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: ACCENT }}
            >
              {form.id ? "수정 완료" : "저장"}
            </button>
            {form.id && (
              <button
                type="button"
                onClick={() => deleteEvent(form.id, form.ownerUid ? { ...form, ownerUid: form.ownerUid, ownerName: form.ownerName } : null)}
                className="w-full py-2.5 rounded-lg text-sm font-medium mt-2 flex items-center justify-center gap-1.5"
                style={{ color: "#EF4444", backgroundColor: "rgba(239,68,68,0.08)" }}
              >
                <Trash2 size={14} /> 일정 삭제
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
