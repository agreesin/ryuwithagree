// =========================================================
// cloudflare-worker-question-ai.js
// 류이어리 질문 전용 Cloudflare Worker (Workers AI · 추가 결제 0원)
//
// [Cloudflare 대시보드 설정 방법]
// 1. Workers & Pages > 새 Worker 생성 (예: ryudiary-question-ai) 후 이 코드 전체 붙여넣기
// 2. Worker 설정 > Bindings > Add binding > Workers AI 선택 > Variable name: `AI`
// 3. (선택) Variables & Secrets:
//    - FIREBASE_PROJECT_ID : ryuwithagree (기본값)
//    - ALLOWED_ORIGINS     : 추가 허용 도메인 (쉼표 구분, 예: https://your-domain.com)
//    - ALLOWED_UIDS        : 허용할 Firebase 사용자 UID 목록 (쉼표 구분, 권장)
//    - AI_MODEL            : 우선 사용할 Workers AI 모델 ID 재정의 시 입력
// 4. 배포 후 생성된 `https://<worker-name>.<subdomain>.workers.dev` 주소를
//    프론트엔드 `question-ai.js`의 `AI_QUESTION_WORKER_URL`에 입력
// =========================================================

const DEFAULT_FIREBASE_PROJECT_ID = "ryuwithagree";
const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://ryuwithagree.firebaseapp.com",
  "https://ryuwithagree.web.app",
  "http://localhost",
  "http://127.0.0.1",
];

const DEFAULT_MODELS = [
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
];

// JWKS 메모리 캐시 (1시간 TTL)
let jwksCache = { keys: null, fetchedAt: 0 };
const JWKS_TTL_MS = 60 * 60 * 1000;

function isOriginAllowed(origin, env) {
  if (!origin) return false;
  const extra = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = [...DEFAULT_ALLOWED_ORIGINS, ...extra];

  return allowed.some((rule) => {
    if (rule === origin) return true;
    // localhost / 127.0.0.1은 포트 번호 무관하게 허용
    if ((rule === "http://localhost" || rule === "http://127.0.0.1") && origin.startsWith(`${rule}:`)) {
      return true;
    }
    return false;
  });
}

function buildCorsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "https://ryuwithagree.firebaseapp.com",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...buildCorsHeaders(origin),
    },
  });
}

function base64UrlToUint8Array(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart(part) {
  const bytes = base64UrlToUint8Array(part);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function fetchFirebaseJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && jwksCache.keys && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) throw new Error("Failed to fetch Firebase JWKS");
  const data = await res.json();
  jwksCache = { keys: Array.isArray(data.keys) ? data.keys : [], fetchedAt: now };
  return jwksCache.keys;
}

/**
 * Firebase Auth ID Token의 RS256 서명 및 클레임(aud, iss, exp, sub)을 검증합니다.
 */
async function verifyFirebaseIdToken(token, env) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed JWT");

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtPart(headerB64);
  const payload = decodeJwtPart(payloadB64);

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported JWT algorithm");
  }

  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) throw new Error("Invalid audience");
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error("Invalid issuer");
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) throw new Error("Token expired");
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) throw new Error("Invalid iat");
  if (!payload.sub || typeof payload.sub !== "string") throw new Error("Missing subject");

  let keys = await fetchFirebaseJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchFirebaseJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error("Signing key not found");

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);
  const verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, signingInput);
  if (!verified) throw new Error("Invalid JWT signature");

  const allowedUids = String(env.ALLOWED_UIDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedUids.length > 0 && !allowedUids.includes(payload.sub)) {
    throw new Error("UID not allowed");
  }

  return payload;
}

function normalizeText(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildPromptMessages(ctx) {
  const eventsLines = (ctx.relevantEvents || []).map((ev) => {
    const timing =
      ev.daysFromToday === 0
        ? "오늘 당일"
        : ev.daysFromToday > 0
          ? `${ev.daysFromToday}일 뒤 예정`
          : `${Math.abs(ev.daysFromToday)}일 전 지난 일정`;
    return `- [${ev.type}] ${ev.title} (${timing})`;
  });

  const diaryLines = (ctx.recentDiaries || []).map(
    (d) => `- (${d.date} ${d.speaker} ${d.mood}) ${d.title}: ${d.excerpt}`
  );

  const qaLines = (ctx.recentQA || []).map((qa) => {
    const ansSummary = (qa.answers || []).map((a) => `${a.speaker}: "${a.text}"`).join(" / ");
    return `- Q: ${qa.question} => ${ansSummary}`;
  });

  const usedSample = (ctx.usedQuestions || []).slice(0, 60).map((q) => `- ${q}`);

  const systemPrompt = [
    "당신은 두 연인의 교환일기 앱을 위한 감성적이고 센스 있는 한국어 커플 질문 작가입니다.",
    "아래 규칙을 반드시 지키세요:",
    "1. 질문은 딱 1문장(18~85자)의 자연스러운 한국어 존댓말('~인가요?', '~일까요?', '~었나요?', '~나요?')로 작성합니다.",
    "2. 최근 일기, 이전 문답 답변, 다가오는 일정/계절 중 가장 센스 있게 연결할 소재 1가지를 자연스럽게 녹여내세요. 억지로 모든 소재를 한꺼번에 우겨넣지 마세요.",
    "3. 두 사람 모두 각자의 시선에서 답할 수 있도록 '상대방', '우리', '서로' 같은 자연스러운 호칭을 사용하고, 임의의 이름이나 '참여자 A/B'라는 표현은 절대 질문 본문에 쓰지 마세요.",
    "4. 이미 출제된 질문 목록과 같거나 비슷한 질문은 절대 만들지 마세요.",
    "5. 무겁거나 부담스럽지 않게 따뜻함·재치·설렘이 느껴지는 질문을 만드세요.",
    '6. 반드시 다른 설명 없이 JSON 객체 한 줄만 출력하세요: {"text":"질문 내용","category":"ai_custom"}',
  ].join("\n");

  const userPrompt = [
    `[기본 정보] 회차: Q.${ctx.order} / 함께한 지: D+${ctx.coupleDays} / 날짜: ${ctx.dateStr} (${ctx.season})`,
    `[추천 분위기] ${ctx.suggestedTone || "따뜻하고 센스 있는 일상·추억 질문"}`,
    eventsLines.length > 0 ? `[가까운 기념일·일정]\n${eventsLines.join("\n")}` : "",
    diaryLines.length > 0 ? `[최근 일기 요약]\n${diaryLines.join("\n")}` : "",
    qaLines.length > 0 ? `[최근 문답과 답변]\n${qaLines.join("\n")}` : "",
    usedSample.length > 0 ? `[절대 중복 금지 기출 질문 일부]\n${usedSample.join("\n")}` : "",
    "위 맥락을 바탕으로 지금 이 커플에게 가장 센스 있고 신선한 질문 1개를 JSON으로 생성해 주세요.",
  ]
    .filter(Boolean)
    .join("\n\n");

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];
}

function extractRawTextFromAiResult(result) {
  if (!result) return "";
  if (typeof result === "string") return result;
  if (typeof result.response === "string") return result.response;
  if (result.response && typeof result.response === "object") {
    return JSON.stringify(result.response);
  }
  if (Array.isArray(result.choices) && result.choices[0]?.message?.content) {
    return String(result.choices[0].message.content);
  }
  if (typeof result.result?.response === "string") return result.result.response;
  if (result.result?.response && typeof result.result.response === "object") {
    return JSON.stringify(result.result.response);
  }
  return "";
}

function parseGeneratedQuestion(rawOutput) {
  const cleaned = String(rawOutput || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```json\s*|```/gi, "")
    .trim();

  let candidateText = "";
  let category = "ai_custom";

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed && typeof parsed.text === "string") {
        candidateText = parsed.text;
        if (typeof parsed.category === "string" && parsed.category.trim()) {
          category = parsed.category.trim().slice(0, 32);
        }
      }
    } catch {
      // JSON 파싱 실패 시 일반 텍스트 폴백
    }
  }

  if (!candidateText) {
    const firstLine = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length >= 12);
    candidateText = firstLine || "";
  }

  candidateText = candidateText
    .replace(/\s+/g, " ")
    .replace(/^["'「『“”]+|["'」』“”]+$/g, "")
    .replace(/^(?:질문|Q\.?\s*\d*|오늘의\s*질문)\s*[:：\-]?\s*/i, "")
    .replace(/^["'「『“”]+|["'」』“”]+$/g, "")
    .trim();

  if (candidateText.length < 12 || candidateText.length > 130) return null;
  if ((candidateText.match(/[가-힣]/g) || []).length < 5) return null;
  if (/참여자\s*[AB]/i.test(candidateText)) return null;

  return { text: candidateText, category };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return new Response(
        JSON.stringify({
          ok: true,
          service: "ryudiary-question-ai",
          hasAiBinding: Boolean(env.AI && typeof env.AI.run === "function"),
        }),
        { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }
      );
    }

    if (request.method === "OPTIONS") {
      if (!isOriginAllowed(origin, env)) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method Not Allowed" }, 405, origin);
    }

    if (!isOriginAllowed(origin, env)) {
      return jsonResponse({ error: "Origin Not Allowed" }, 403, origin);
    }

    if (!env.AI || typeof env.AI.run !== "function") {
      return jsonResponse({ error: "Workers AI binding (AI) is not configured" }, 503, origin);
    }

    // 1. Firebase ID Token 검증
    const authHeader = request.headers.get("Authorization") || "";
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch) {
      return jsonResponse({ error: "Missing Authorization header" }, 401, origin);
    }

    try {
      await verifyFirebaseIdToken(bearerMatch[1], env);
    } catch (err) {
      return jsonResponse({ error: `Unauthorized: ${err.message}` }, 401, origin);
    }

    // 2. 요청 페이로드 검증
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400, origin);
    }

    const ctx = body?.context;
    if (!ctx || typeof ctx !== "object") {
      return jsonResponse({ error: "Missing context object" }, 400, origin);
    }

    const usedSet = new Set((ctx.usedQuestions || []).map(normalizeText).filter(Boolean));
    const messages = buildPromptMessages(ctx);
    const modelCandidates = [
      String(env.AI_MODEL || "").trim(),
      ...DEFAULT_MODELS,
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    // 3. Workers AI 호출 (모델 자동 폴백)
    for (const modelId of modelCandidates) {
      try {
        const aiPayload = {
          messages,
          temperature: 0.85,
          max_tokens: 256,
        };
        if (/gemma-4|qwen3/i.test(modelId)) {
          aiPayload.chat_template_kwargs = { enable_thinking: false };
        }

        const aiResult = await env.AI.run(modelId, aiPayload);

        const rawText = extractRawTextFromAiResult(aiResult);
        const parsed = parseGeneratedQuestion(rawText);
        if (!parsed) continue;
        if (usedSet.has(normalizeText(parsed.text))) continue;

        return jsonResponse(
          {
            text: parsed.text,
            category: parsed.category,
            model: modelId,
          },
          200,
          origin
        );
      } catch (err) {
        console.warn(`[question-ai-worker] model ${modelId} failed:`, err?.message || err);
      }
    }

    return jsonResponse({ error: "AI generation unavailable" }, 502, origin);
  },
};
