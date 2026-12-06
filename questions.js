// =========================================================
// questions.js - 사귄 일 수(D-Day) 맞춤형 커플 질문 엔진 (v4.1.2)
//
// 1. 커플 D-Day / 생일 / 캘린더 시즌 스페셜 질문 최우선 배정
// 2. 과거 Firestore 문답 이력(qid + 정규화 문구) 기반 중복 출제 원천 차단
// 3. 18개 카테고리 분산 + 사귄 일 수(D-Day) 단계 적합도 기반 선정
// 4. 5회차 계절 감성 질문은 미출제 계절 문항이 남았을 때만 출제 (소진 시 일반 풀 폴백)
// 5. AI 맞춤 질문 30% 주기 판별(10회당 3회: 끝자리 3·6·9) 및 컨텍스트 요약 빌더 제공
// =========================================================

import {
  CALENDAR_SEASON_QUESTIONS,
  SEASONAL_QUESTIONS,
  ROMANCE_QUESTIONS_POOL,
} from "./question-bank.js";

const TEXT_TO_META = new Map();

export function normalizeQuestionText(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

// 기존 Firestore 이력(qid/category가 없던 구버전 문답)을 역매핑하기 위한 lookup 테이블
for (const q of ROMANCE_QUESTIONS_POOL) {
  TEXT_TO_META.set(normalizeQuestionText(q.text), {
    qid: q.qid,
    category: q.category,
  });
}
for (const [seasonKey, list] of Object.entries(SEASONAL_QUESTIONS)) {
  list.forEach((text, idx) => {
    TEXT_TO_META.set(normalizeQuestionText(text), {
      qid: `season_${seasonKey}_${idx + 1}`,
      category: `season_${seasonKey}`,
    });
  });
}

const SEASON_META = {
  spring: { label: "🌸 봄날 질문", nameKo: "봄" },
  summer: { label: "🌊 여름 질문", nameKo: "여름" },
  autumn: { label: "🍁 가을 질문", nameKo: "가을" },
  winter: { label: "❄️ 겨울 질문", nameKo: "겨울" },
};

const AI_TONE_ROTATION = [
  "최근 일기나 답변 속 소소한 에피소드에서 이어지는 따뜻하고 센스 있는 질문",
  "다가오는 일정이나 계절 분위기와 잘 어우러지는 설레는 질문",
  "일상 속 귀여운 취향이나 습관을 유쾌하게 풀어내는 티키타카 질문",
  "두 사람의 추억과 고마움을 자연스럽게 떠올리게 하는 잔잔한 질문",
  "가볍게 웃으며 답할 수 있는 재치 있는 상상 또는 선택형 질문",
  "서로의 생각과 앞으로 함께 하고 싶은 일을 나누는 깊이 있는 질문",
];

/**
 * 질문 풀 통계 반환 (디버깅·검증용)
 */
export function getQuestionPoolStats() {
  const totalSeasonal = Object.values(SEASONAL_QUESTIONS).reduce(
    (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
    0
  );
  return {
    totalGeneral: ROMANCE_QUESTIONS_POOL.length,
    totalSeasonal,
    totalCalendar: CALENDAR_SEASON_QUESTIONS.length,
    totalAll: ROMANCE_QUESTIONS_POOL.length + totalSeasonal,
  };
}

/**
 * 두 YYYY-MM-DD (또는 Date) 사이의 일수 차이를 타임존/DST 왜곡 없이 UTC 기준으로 계산합니다.
 */
function calcUtcDiffDays(startY, startM, startD, targetDate = new Date()) {
  const startUtc = Date.UTC(startY, startM - 1, startD);
  const targetUtc = Date.UTC(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate()
  );
  return Math.round((targetUtc - startUtc) / (1000 * 60 * 60 * 24));
}

/**
 * 사귄 일 수 (D+n) 계산
 * @param {Array} ddayItems
 * @param {Date} [targetDate=new Date()]
 * @returns {number}
 */
export function getCoupleDays(ddayItems = [], targetDate = new Date()) {
  if (!Array.isArray(ddayItems)) return 1;
  const item = ddayItems.find((it) => (it.type || "count_up") === "count_up");
  if (!item || !item.date || typeof item.date !== "string") return 1;
  const parts = item.date.split("-").map(Number);
  if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) return 1;
  const [y, m, d] = parts;
  const diff = calcUtcDiffDays(y, m, d, targetDate) + 1;
  return diff > 0 ? diff : 1;
}

/**
 * 문자열 기반 결정론적 양의 정수 해시 계산
 */
function getDayHash(seedStr) {
  let hash = 0;
  const s = String(seedStr || "");
  for (let i = 0; i < s.length; i++) {
    hash = (hash << 5) - hash + s.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * 현재 계절 키 반환
 */
function getSeasonKey(month) {
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}

/**
 * 사귄 일수 구간 [minDays, maxDays]와의 거리 계산 (구간 내부면 0)
 */
function getPhaseDistance(q, safeDays) {
  if (safeDays < q.minDays) return q.minDays - safeDays;
  if (safeDays > q.maxDays) return safeDays - q.maxDays;
  return 0;
}

/**
 * AI 맞춤 질문 출제 회차 여부 (정확히 30%: 10회차당 3회 — 끝자리 3, 6, 9)
 * - 5회차 계절 질문(5, 10)과 겹치지 않으며 매 3~4회차마다 균일하게 배치됩니다.
 * @param {number} order
 * @returns {boolean}
 */
export function shouldUseAiQuestion(order = 1) {
  const safeOrder = Math.max(1, parseInt(order, 10) || 1);
  const mod10 = safeOrder % 10;
  return mod10 === 3 || mod10 === 6 || mod10 === 9;
}

/**
 * Firestore daily_questions 문서 배열에서 기출 질문 이력과 카테고리 사용 통계를 추출합니다.
 * @param {Array} questionDocs
 * @param {string|null} [excludeDocId=null]
 */
export function extractQuestionHistory(questionDocs = [], excludeDocId = null) {
  const usedTexts = new Set();
  const usedQids = new Set();
  const categoryCounts = new Map();
  const askedTimeMap = new Map();
  const recentEntries = [];

  if (!Array.isArray(questionDocs)) {
    return { usedTexts, usedQids, categoryCounts, recentCategories: [], askedTimeMap };
  }

  for (const docItem of questionDocs) {
    if (!docItem || (excludeDocId && docItem.id === excludeDocId)) continue;
    const q = docItem.question;
    if (!q || !q.text) continue;

    const normText = normalizeQuestionText(q.text);
    if (!normText) continue;

    const meta = TEXT_TO_META.get(normText);
    const resolvedQid = q.qid || meta?.qid || null;
    const resolvedCategory = q.category || meta?.category || (q.isAi ? "ai_custom" : null);

    usedTexts.add(normText);
    if (resolvedQid) usedQids.add(resolvedQid);

    if (resolvedCategory) {
      categoryCounts.set(resolvedCategory, (categoryCounts.get(resolvedCategory) || 0) + 1);
    }

    const docTime = docItem.lastUpdatedAt || docItem.completedAt || (q.order || 0);
    const prevTime = askedTimeMap.get(normText) || 0;
    if (docTime > prevTime) {
      askedTimeMap.set(normText, docTime);
    }

    recentEntries.push({
      time: docTime,
      order: q.order || 0,
      category: resolvedCategory,
    });
  }

  recentEntries.sort((a, b) => {
    if (b.order !== a.order) return b.order - a.order;
    return b.time - a.time;
  });

  const recentCategories = recentEntries
    .map((e) => e.category)
    .filter(Boolean)
    .slice(0, 8);

  return { usedTexts, usedQids, categoryCounts, recentCategories, askedTimeMap };
}

/**
 * AI 맞춤 질문 생성용 경량 컨텍스트를 구성합니다.
 * - 이미지/그림/개인 이메일/실명 식별자는 포함하지 않고, 중립 화자 라벨과 요약 텍스트만 담습니다.
 */
export function buildAiQuestionContext({
  order = 1,
  coupleDays = 1,
  targetDate = new Date(),
  ddayItems = [],
  entries = [],
  questionDocs = [],
} = {}) {
  const safeOrder = Math.max(1, parseInt(order, 10) || 1);
  const safeDays = Math.max(1, parseInt(coupleDays, 10) || 1);
  const curYear = targetDate.getFullYear();
  const curMonth = targetDate.getMonth() + 1;
  const curDate = targetDate.getDate();
  const dateStr = `${curYear}-${String(curMonth).padStart(2, "0")}-${String(curDate).padStart(2, "0")}`;
  const seasonKey = getSeasonKey(curMonth);

  // 1) 다가오는 일정(14일 이내) 및 최근 지난 일정(7일 이내)
  const relevantEvents = [];
  if (Array.isArray(ddayItems)) {
    for (const item of ddayItems) {
      if (!item || !item.date || typeof item.date !== "string") continue;
      const parts = item.date.split("-").map(Number);
      if (parts.length < 3 || parts.some(isNaN)) continue;
      const [y, m, d] = parts;
      const type = item.type || "count_up";

      if (type === "event") {
        const diffFromToday = -calcUtcDiffDays(y, m, d, targetDate); // 양수면 다가오는 날, 음수면 지난 날
        if (diffFromToday >= -7 && diffFromToday <= 14) {
          relevantEvents.push({
            title: String(item.title || "일정").slice(0, 40),
            type,
            daysFromToday: diffFromToday,
          });
        }
      } else if (type === "birthday") {
        let nextBdayY = curYear;
        let diff = -calcUtcDiffDays(nextBdayY, m, d, targetDate);
        if (diff < -7) {
          nextBdayY += 1;
          diff = -calcUtcDiffDays(nextBdayY, m, d, targetDate);
        }
        if (diff >= -3 && diff <= 14) {
          relevantEvents.push({
            title: String(item.title || "생일").slice(0, 40),
            type,
            daysFromToday: diff,
          });
        }
      }
    }
  }

  // 익명 화자 매핑 (uid -> "참여자 A" / "참여자 B")
  const uidLabelMap = new Map();
  const getAnonSpeaker = (uid) => {
    const key = uid || "unknown";
    if (!uidLabelMap.has(key)) {
      uidLabelMap.set(key, uidLabelMap.size === 0 ? "참여자 A" : "참여자 B");
    }
    return uidLabelMap.get(key);
  };

  // 2) 최근 일기 요약 (최대 6건, 텍스트 발췌만)
  const recentDiaries = (Array.isArray(entries) ? entries : [])
    .slice(0, 6)
    .map((e) => {
      const dt = e.createdAt ? new Date(e.createdAt) : null;
      const dLabel = dt
        ? `${dt.getMonth() + 1}/${dt.getDate()}`
        : "";
      const title = String(e.title || "").trim().slice(0, 40);
      const body = String(e.body || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
      return {
        date: dLabel,
        speaker: getAnonSpeaker(e.uid),
        mood: e.mood || "",
        title,
        excerpt: body,
      };
    })
    .filter((d) => d.title || d.excerpt);

  // 3) 최근 완료된 문답 요약 (최대 5건)
  const sortedDocs = sortCompletedQuestionsDescending(
    Array.isArray(questionDocs) ? [...questionDocs] : []
  );
  const recentQA = sortedDocs
    .filter((d) => d?.question?.text && d?.answers && Object.keys(d.answers).length > 0)
    .slice(0, 5)
    .map((d) => {
      const answers = Object.entries(d.answers || {}).map(([uid, ans]) => ({
        speaker: getAnonSpeaker(uid),
        text: String(ans?.text || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 90),
      }));
      return {
        question: normalizeQuestionText(d.question.text).slice(0, 100),
        answers: answers.filter((a) => a.text),
      };
    });

  // 4) 기출 질문 텍스트 목록 (최신 최대 120건 — AI 중복 방지용)
  const usedQuestions = sortedDocs
    .map((d) => normalizeQuestionText(d?.question?.text))
    .filter(Boolean)
    .slice(0, 120);

  const history = extractQuestionHistory(questionDocs);
  const suggestedTone = AI_TONE_ROTATION[(safeOrder - 1) % AI_TONE_ROTATION.length];

  return {
    order: safeOrder,
    coupleDays: safeDays,
    dateStr,
    season: SEASON_META[seasonKey]?.nameKo || "계절",
    relevantEvents: relevantEvents.slice(0, 6),
    recentDiaries,
    recentQA,
    usedQuestions,
    recentCategories: history.recentCategories.slice(0, 4),
    suggestedTone,
  };
}

/**
 * 이력 기반 중복 방지 + 사귄 일수(D-Day) 적합도 + 카테고리 분산을 적용해 다음 일반 질문을 선정합니다.
 * @param {Object} params
 * @param {number} [params.order=1]
 * @param {number} [params.coupleDays=30]
 * @param {Date} [params.targetDate=new Date()]
 * @param {Array} [params.questionDocs=[]]
 * @param {Set<string>} [params.usedTexts]
 * @param {Set<string>} [params.usedQids]
 * @param {string|null} [params.excludeDocId=null]
 * @returns {Object} 질문 객체
 */
export function pickNextQuestion({
  order = 1,
  coupleDays = 30,
  targetDate = new Date(),
  questionDocs = [],
  usedTexts = null,
  usedQids = null,
  excludeDocId = null,
} = {}) {
  const safeOrder = Math.max(1, parseInt(order, 10) || 1);
  const safeDays = Math.max(1, parseInt(coupleDays, 10) || 1);

  const history = extractQuestionHistory(questionDocs, excludeDocId);
  const usedTextsSet = new Set(history.usedTexts);
  const usedQidsSet = new Set(history.usedQids);

  if (usedTexts) {
    for (const t of usedTexts) {
      const nt = normalizeQuestionText(t);
      if (nt) usedTextsSet.add(nt);
    }
  }
  if (usedQids) {
    for (const id of usedQids) {
      if (id) usedQidsSet.add(id);
    }
  }

  // 1) 5회차마다 현재 계절의 미출제 감성 질문 우선 배정 (소진 시 반복하지 않고 일반 풀로 폴백)
  if (safeDays > 30 && safeOrder % 5 === 0) {
    const seasonKey = getSeasonKey(targetDate.getMonth() + 1);
    const seasonList = SEASONAL_QUESTIONS[seasonKey] || [];
    const unusedSeasonal = [];
    seasonList.forEach((text, idx) => {
      const qid = `season_${seasonKey}_${idx + 1}`;
      const norm = normalizeQuestionText(text);
      if (!usedQidsSet.has(qid) && !usedTextsSet.has(norm)) {
        unusedSeasonal.push({ qid, text, category: `season_${seasonKey}` });
      }
    });

    if (unusedSeasonal.length > 0) {
      const pickedSeason = unusedSeasonal[0];
      const seasonLabel = SEASON_META[seasonKey]?.label || "✨ 계절 질문";
      return {
        id: `order_${safeOrder}`,
        qid: pickedSeason.qid,
        category: pickedSeason.category,
        order: safeOrder,
        isSpecial: false,
        source: "seasonal",
        badge: `${seasonLabel} · Q.${safeOrder} · D+${safeDays}`,
        text: pickedSeason.text,
        coupleDays: safeDays,
      };
    }
  }

  // 2) 일반 질문 풀에서 미출제 문항만 필터링
  const unusedGeneral = ROMANCE_QUESTIONS_POOL.filter(
    (q) => !usedQidsSet.has(q.qid) && !usedTextsSet.has(normalizeQuestionText(q.text))
  );

  // 3) 전체 1,000+ 문항이 모두 소진된 경우: 가장 오래전에 출제했던 문항부터 안전 순환
  if (unusedGeneral.length === 0) {
    const recentAvoid = new Set(history.recentCategories.slice(0, 3));
    const sortedByOldest = [...ROMANCE_QUESTIONS_POOL].sort((a, b) => {
      const tA = history.askedTimeMap.get(normalizeQuestionText(a.text)) || 0;
      const tB = history.askedTimeMap.get(normalizeQuestionText(b.text)) || 0;
      return tA - tB;
    });
    const diverseFallback = sortedByOldest.find((q) => !recentAvoid.has(q.category)) || sortedByOldest[0];

    return {
      id: `order_${safeOrder}`,
      qid: diverseFallback.qid,
      category: diverseFallback.category,
      order: safeOrder,
      isSpecial: false,
      source: "local_cycle",
      badge: `Q.${safeOrder} · D+${safeDays}`,
      text: diverseFallback.text,
      coupleDays: safeDays,
    };
  }

  // 4) 현재 사귄 일 수(safeDays) 적합도 우선 선별
  const phaseMatched = unusedGeneral.filter(
    (q) => safeDays >= q.minDays && safeDays <= q.maxDays
  );

  let candidatePool = phaseMatched;
  if (candidatePool.length === 0) {
    // 현재 구간 미출제 질문이 없으면 가장 근접한 구간(거리 최소 그룹)으로 자연 확장
    let minDist = Infinity;
    for (const q of unusedGeneral) {
      const dist = getPhaseDistance(q, safeDays);
      if (dist < minDist) minDist = dist;
    }
    candidatePool = unusedGeneral.filter((q) => getPhaseDistance(q, safeDays) <= minDist + 30);
  }

  // 5) 카테고리 분산 선택: 직전 3회차 카테고리 회피 + 적게 쓰인 카테고리 우선 균형 배분
  const recent3 = new Set(history.recentCategories.slice(0, 3));
  const recent1 = new Set(history.recentCategories.slice(0, 1));

  let diversePool = candidatePool.filter((q) => !recent3.has(q.category));
  if (diversePool.length === 0) {
    diversePool = candidatePool.filter((q) => !recent1.has(q.category));
  }
  if (diversePool.length === 0) {
    diversePool = candidatePool;
  }

  // 카테고리별 그룹화
  const byCategory = new Map();
  for (const q of diversePool) {
    const cat = q.category || "general";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(q);
  }

  // 사용 횟수가 적은 카테고리 우선 정렬 + 회차 시드 기반 결정론적 분산
  const categoryEntries = Array.from(byCategory.entries()).map(([cat, list]) => ({
    cat,
    list,
    usedCount: history.categoryCounts.get(cat) || 0,
    tieHash: getDayHash(`cat:${safeOrder}:${cat}`),
  }));

  categoryEntries.sort((a, b) => {
    if (a.usedCount !== b.usedCount) return a.usedCount - b.usedCount;
    return a.tieHash - b.tieHash;
  });

  const chosenCatEntry = categoryEntries[0];
  const chosenList = chosenCatEntry.list;
  const pickIdx = getDayHash(`item:${safeOrder}:${chosenCatEntry.cat}`) % chosenList.length;
  const selected = chosenList[pickIdx];

  return {
    id: `order_${safeOrder}`,
    qid: selected.qid,
    category: selected.category,
    order: safeOrder,
    isSpecial: false,
    source: "local",
    badge: `Q.${safeOrder} · D+${safeDays}`,
    text: selected.text,
    coupleDays: safeDays,
  };
}

/**
 * 회차 번호(order: 1, 2, 3...)에 해당하는 일반 질문 반환 (하위 호환 래퍼)
 */
export function getQuestionByOrder(
  order = 1,
  coupleDays = 30,
  targetDate = new Date(),
  options = {}
) {
  return pickNextQuestion({
    order,
    coupleDays,
    targetDate,
    ...options,
  });
}

/**
 * 기준 날짜와 커플 D-Day를 기반으로 "오늘의 질문" 1개를 도출합니다 (레거시 호환용).
 */
export function getTodayQuestion(ddayItems = [], targetDate = new Date()) {
  const curYear = targetDate.getFullYear();
  const curMonth = targetDate.getMonth() + 1;
  const curDate = targetDate.getDate();
  const dateStr = `${curYear}-${String(curMonth).padStart(2, "0")}-${String(curDate).padStart(2, "0")}`;

  const coupleDays = getCoupleDays(ddayItems, targetDate);

  const special = checkSpecialDayQuestion(ddayItems, targetDate);
  if (special) return special;

  const dayHash = getDayHash(dateStr);
  const dayOfWeek = targetDate.getDay();

  if (dayOfWeek === 0 && coupleDays > 40) {
    const seasonKey = getSeasonKey(curMonth);
    const seasonList = SEASONAL_QUESTIONS[seasonKey];
    const sIndex = dayHash % seasonList.length;
    return {
      id: `season-${seasonKey}-${sIndex}`,
      badge: SEASON_META[seasonKey]?.label || "✨ 계절 질문",
      text: seasonList[sIndex],
      coupleDays,
    };
  }

  const validQuestions = ROMANCE_QUESTIONS_POOL.filter(
    (q) => coupleDays >= q.minDays && coupleDays <= q.maxDays
  );
  const pool = validQuestions.length > 0 ? validQuestions : ROMANCE_QUESTIONS_POOL;
  const selected = pool[dayHash % pool.length];

  return {
    id: `daily-q-${(dayHash % 999) + 1}`,
    qid: selected.qid,
    badge: `오늘의 질문 · D+${coupleDays}`,
    text: selected.text,
    coupleDays,
  };
}

/**
 * 오늘이 특별한 기념일(50/100일, n주년, 생일, 크리스마스 등)인지 감지하여 스페셜 질문 반환
 * @param {Array} ddayItems - 디데이 항목들
 * @param {Date} [targetDate=new Date()] - 대상 날짜 객체 (기본 오늘)
 * @returns {Object|null} 스페셜 질문 객체 또는 null
 */
export function checkSpecialDayQuestion(ddayItems, targetDate = new Date()) {
  const coupleDays = getCoupleDays(ddayItems, targetDate);
  const curYear = targetDate.getFullYear();
  const curMonth = targetDate.getMonth() + 1;
  const curDate = targetDate.getDate();

  // 1. 디데이/기념일/생일 체크
  if (Array.isArray(ddayItems)) {
    for (const item of ddayItems) {
      if (!item || !item.date || typeof item.date !== "string") continue;
      const parts = item.date.split("-").map(Number);
      if (parts.length < 3 || parts.some(isNaN)) continue;
      const [y, m, d] = parts;

      // 생일
      if (item.type === "birthday" && m === curMonth && d === curDate) {
        return {
          id: `special_bday_${item.id}_${curYear}`,
          isSpecial: true,
          badge: `🎂 Special Q. ${item.title} 생일 특별 질문`,
          text: `오늘 생일을 맞이한 소중한 사람에게 세상에서 가장 사랑을 듬뿍 담아 전하고 싶은 축하와 고마운 마음은?`,
          coupleDays,
        };
      }

      // 사귄 날짜 카운트업 (dday.js 마일스톤 규칙 통일: 1년 이내 50일 단위, 이후 100일 단위)
      if ((item.type || "count_up") === "count_up") {
        const diffDays = calcUtcDiffDays(y, m, d, targetDate) + 1;
        const isFirstYear = diffDays <= 365;
        const isDayMilestone = diffDays > 0 && (isFirstYear ? diffDays % 50 === 0 : diffDays % 100 === 0);

        if (isDayMilestone) {
          return {
            id: `special_dday_${diffDays}`,
            isSpecial: true,
            badge: `💖 Special Q. 함께한 지 ${diffDays}일 기념 질문`,
            text: `우리 함께한 지 벌써 ${diffDays}일째! 처음 만났을 때와 비교해서 지금 서로에 대해 가장 깊어지고 좋아진 점은?`,
            coupleDays,
          };
        }

        if (m === curMonth && d === curDate && curYear > y) {
          const years = curYear - y;
          return {
            id: `special_anniversary_${years}y`,
            isSpecial: true,
            badge: `🎉 Special Q. 함께한 지 ${years}주년 기념 질문`,
            text: `우리가 연인이 된 지 벌써 ${years}주년! 지난 ${years}년 동안 가장 잊지 못할 추억과, 앞으로 함께 걸어갈 시간에 전하고 싶은 마음은?`,
            coupleDays,
          };
        }
      }

      // 맞춤 이벤트 당일
      if (item.type === "event" && y === curYear && m === curMonth && d === curDate) {
        return {
          id: `special_event_${item.id}_${curYear}`,
          isSpecial: true,
          badge: `🌟 Special Q. ${item.title} 특별 질문`,
          text: `오늘 맞이한 특별한 날('${item.title}'), 서로에게 전하고 싶은 가장 솔직하고 따뜻한 속마음은?`,
          coupleDays,
        };
      }
    }
  }

  // 2. 캘린더 시즌 특별 기념일 (크리스마스, 발렌타인 등)
  for (const s of CALENDAR_SEASON_QUESTIONS) {
    if (s.month === curMonth && s.date.includes(curDate)) {
      return {
        id: `special_season_${s.month}_${curDate}_${curYear}`,
        isSpecial: true,
        badge: `🎁 Special Q. ${s.badge.replace("질문", "").trim()}`,
        text: s.text,
        coupleDays,
      };
    }
  }

  return null;
}

/**
 * 지난 문답 목록을 가장 최근에 쓴 질문 우선으로 내림차순 정렬합니다.
 * (최신 작성/수정 시간순, 작성 시간 동일하거나 없으면 회차 번호 역순)
 * @param {Array} items
 * @returns {Array}
 */
export function sortCompletedQuestionsDescending(items) {
  if (!Array.isArray(items)) return [];
  const getTime = (item) => {
    let maxTime = item.lastUpdatedAt || item.completedAt || 0;
    if (item.answers && typeof item.answers === "object") {
      for (const ans of Object.values(item.answers)) {
        if (ans?.updatedAt && ans.updatedAt > maxTime) {
          maxTime = ans.updatedAt;
        }
      }
    }
    return maxTime;
  };

  return items.sort((a, b) => {
    const timeA = getTime(a);
    const timeB = getTime(b);

    if (timeA && timeB && timeA !== timeB) {
      return timeB - timeA;
    }
    if (timeA && !timeB) return -1;
    if (!timeA && timeB) return 1;

    const orderA = a.question?.order || 0;
    const orderB = b.question?.order || 0;
    return orderB - orderA;
  });
}
