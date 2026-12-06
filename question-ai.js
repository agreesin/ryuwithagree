// =========================================================
// question-ai.js - Cloudflare Workers AI 맞춤 질문 생성 클라이언트
//
// - 질문 전용 Cloudflare Worker URL을 연결하면 전체 회차의 30%(끝자리 3·6·9)에서
//   최근 일기·이전 문답 답변·기념일/일정 기반 맞춤 질문을 생성합니다.
// - URL 미설정, 오프라인, 타임아웃(8.5초), 응답 오류, 중복 문구 감지 시
//   조용히 null을 반환하여 로컬 1,000+ 질문 풀로 무중단 폴백합니다.
// =========================================================

import { normalizeQuestionText } from "./questions.js";

/**
 * 질문 전용 Cloudflare Worker 엔드포인트 URL
 * - 새 Worker 배포 후 아래 문자열에 `https://<worker-name>.<subdomain>.workers.dev` 주소를 입력하면
 *   AI 맞춤 질문(30%) 기능이 자동으로 활성화됩니다.
 * - 비어 있는 상태에서는 네트워크 호출 없이 로컬 1,000+ 질문 풀만 동작합니다.
 */
export const AI_QUESTION_WORKER_URL = "https://ryudiary-question-ai.ehd8109.workers.dev";

const DEFAULT_TIMEOUT_MS = 8500;

export function isAiQuestionConfigured() {
  const url = String(AI_QUESTION_WORKER_URL || "").trim();
  return /^https:\/\/.+/i.test(url);
}

/**
 * AI 응답 문구를 정제하고 기본 품질·중복 여부를 검증합니다.
 */
export function sanitizeAiQuestionText(rawText) {
  let text = String(rawText || "")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // 앞뒤 따옴표·라벨 접두사 제거
  text = text.replace(/^["'「『“”]+|["'」』“”]+$/g, "").trim();
  text = text.replace(/^(?:질문|Q\.?\s*\d*|오늘의\s*질문)\s*[:：\-]?\s*/i, "").trim();
  text = text.replace(/^["'「『“”]+|["'」』“”]+$/g, "").trim();

  if (text.length < 10 || text.length > 140) return null;
  // 한글이 최소 4자 이상 포함되어야 유효한 한국어 질문으로 인정
  const hangulCount = (text.match(/[가-힣]/g) || []).length;
  if (hangulCount < 4) return null;

  return text;
}

/**
 * 질문 전용 Cloudflare Worker를 호출해 컨텍스트 기반 맞춤 질문 1개를 생성합니다.
 * @param {Object} params
 * @param {string} params.idToken - Firebase Auth ID Token
 * @param {Object} params.context - buildAiQuestionContext() 반환 객체
 * @param {Set<string>} [params.usedTextsSet] - 기출 정규화 문구 셋
 * @param {number} [params.timeoutMs=8500]
 * @returns {Promise<Object|null>}
 */
export async function requestAiQuestion({
  idToken,
  context,
  usedTextsSet = new Set(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!isAiQuestionConfigured()) return null;
  if (!idToken || !context) return null;
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const endpoint = AI_QUESTION_WORKER_URL.trim().replace(/\/+$/, "");
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ context }),
      signal: controller ? controller.signal : undefined,
    });

    if (!res.ok) {
      console.warn("[question-ai] Worker 응답 실패:", res.status);
      return null;
    }

    const data = await res.json();
    const cleanText = sanitizeAiQuestionText(data?.text);
    if (!cleanText) {
      console.warn("[question-ai] AI 응답 텍스트 검증 탈락");
      return null;
    }

    const norm = normalizeQuestionText(cleanText);
    if (usedTextsSet && usedTextsSet.has(norm)) {
      console.warn("[question-ai] 기출 질문과 중복되어 로컬 풀로 폴백");
      return null;
    }

    const safeOrder = Math.max(1, parseInt(context.order, 10) || 1);
    const safeDays = Math.max(1, parseInt(context.coupleDays, 10) || 1);

    return {
      id: `order_${safeOrder}`,
      qid: `ai_${safeOrder}_${Date.now()}`,
      category: typeof data?.category === "string" && data.category ? data.category : "ai_custom",
      order: safeOrder,
      isSpecial: false,
      isAi: true,
      source: "ai",
      badge: `✨ Q.${safeOrder} · D+${safeDays}`,
      text: cleanText,
      coupleDays: safeDays,
    };
  } catch (err) {
    console.warn("[question-ai] AI 질문 생성 실패(로컬 풀 폴백):", err?.name || err?.message || err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
