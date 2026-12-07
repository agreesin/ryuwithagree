// =========================================================
// nudge.js - 원클릭 "콕 찌르기(Nudge)" 모듈
// - 로그인 후 수신 감시 시작, 로그아웃 시 정리
// - 연타 방지 락, 일관된 쿨타임 계산, 15분 미수신 창 및 공통 모달 제어 적용
// =========================================================

import { sendNudgeDoc, subscribeLatestNudge } from "./store.js";
import { getCurrentUser, getCurrentProfiles, getPartnerInfo } from "./state.js";
import {
  sendPushToPartner,
  showToastNotification,
  markFirestoreNotifHandled,
} from "./notify.js";
import { showError, openModal, closeModal, formatDateString } from "./ui.js";
import { switchViewTab } from "./calendar.js";
import { resetToLatestQuestion } from "./daily-question.js";

export const MAX_NUDGES = 5;
export const COOLDOWN_MS = 60 * 60 * 1000; // 1시간
const INCOMING_WINDOW_MS = 15 * 60 * 1000; // 15분 내 미열람 찌르기 수신 표시
const STORAGE_KEY_QUOTA = "diary_nudge_quota_v3";
const STORAGE_KEY_LAST_SEEN = "diary_nudge_last_seen_ts_v3";
const STORAGE_KEY_RECENT_QUOTES = "diary_nudge_recent_quotes_v1";
const RECENT_QUOTE_HISTORY_LIMIT = 40;

export const NUDGE_PRESETS = {
  question: [
    // 기존 32개 유지
    "나 다 썼는데? 딴짓하지 말고 얼른 써라 👀",
    "답변 쓰는데 30초도 안 걸리는데 튕기는 거야? 🤨",
    "비밀 답변 잠궈놨지롱 🔒 궁금하면 빨리 써!",
    "폰 쥐고 있는 거 다 아는데? 얼른 쓰고 와라 📱⚡",
    "지금 안 쓰면 내 답변 안 보여줌 퉤 😛",
    "문답 안 쓰고 도망가면 꿀밤 3대 예약 🌰",
    "답변 쓸 사람? 손 들어 🙋‍♂️ (너 지목 중)",
    "내 답변 진짜 궁금할 텐데? 안 써? 진짜 안 써? 🧐",
    "답변 작성 쿨타임 돌았음! 얼른 출석해라 💌",
    "답변 안 쓰면 오늘 저녁 치킨 다리 2개 다 내 거 🍗",
    "읽씹 금지 🚫 오늘의 질문 창으로 당장 복귀하시죠",
    "궁금해서 현기증 나니까 1분 안에 써줘라 제발! 😵‍💫",
    "너 답변 안 쓰면 영영 잠금 안 풀어줄 거야 🔐 흥!",
    "질문 보고 찔려서 도망친 거 아니지? 딱 기다려라 🏃💨",
    "오늘의 질문에 너를 위한 사랑의 암호 숨겨둠 💌 안 궁금해?!",
    "답변 등록 버튼이 너의 터치를 애타게 기다리고 있어 🥺",
    "3... 2... 1... 카운트다운 들어간다! 얼른 답변 제출해 ⏰",
    "답변 안 써주면 나 오늘 삐질 준비 이미 다 끝남 😤",
    "답변 쓰기 전까지 답장 안 할 테다 🙅‍♀️ (물론 뻥임)",
    "혹시 질문 읽고 감동해서 기절한 건 아니지? 🚑",
    "내 진심 듬뿍 담은 답변인데… 얼른 읽어봐줘 💖",
    "오늘의 질문 미제출자 1명 발견 🚨 바로 너!",
    "문답 쓰는데 걸리는 시간 단 10초! 지금 바로 고고 🚀",
    "답변 안 쓰면 오늘 밤 꿈속에 찾아가서 간지럽힌다 🦹",
    "내가 뭐라고 썼는지 궁금하지도 않아?! (충격) 😱",
    "답변 작성 완료하면 특급 뽀뽀 1회 적립 💋",
    "연애 모의고사 1번 문항 미제출! 불합격 처리합니다 📝",
    "알림 보고 흠칫했지? 양심에 찔리면 얼른 써 🎯",
    "손가락 아픈 거 아니면 지금 당장 타자 쳐줘 ⌨️",
    "오늘의 질문 패스권 같은 건 없습니다 고객님 🚫",
    "너 쓸 때까지 1초에 한 번씩 생각풍선 날릴 거임 💭",
    "자꾸 미루면 내가 대신 상상해서 써버린다? 😈",
    // 장난 & 티키타카 (+30)
    "어이 거기~ 답변 안 쓰고 슬쩍 스크롤 내리려는 거 다 봤다 👀",
    "답변 안 쓰면 다음 데이트 때 사진 100장 찍기 벌칙 간다 📸",
    "혹시 손가락이 타자 치는 법을 까먹은 건 아니지? ⌨️🤔",
    "내 답변 열면 깜짝 놀랄 텐데~ 아~ 안 궁금하면 말고~ 😏",
    "답변 제출까지 남은 시간: 지금 당장! ⏳🔥",
    "아직도 안 썼어? 내 인내심 게이지가 3% 남았습니다 🪫",
    "지금 안 쓰면 내일 하루 종일 문답 얘기만 한다 📢",
    "답변 안 쓰면 아이스크림 한 입 찬스 영구 박탈함 🍦🚫",
    "너 혹시 대서사시 쓰는 중이야? 논문 말고 한 줄만 써줘 📜",
    "답변 잠금 해제 버튼이 심심해서 하품하는 중 🥱",
    "야! 문답 창이 너만 기다리다 목 빠지겠다 🦒",
    "안 쓸수록 찌르기 강도가 쎄집니다 (현재 1단계) 👉💥",
    "답변 제출하면 소원권 0.1장 적립해 드림 🎫 (10장 모으면 대박)",
    "지금 다른 앱 보고 있는 거 딱 걸렸지? 이리로 컴온 📱🏃",
    "답변 쓰기 vs 나한테 잔소리 10분 듣기! 선택은 너의 몫 ⚖️",
    "자꾸 튕기면 내 답변에 스포일러 1글자씩 뿌린다? 🤫",
    "지금 안 쓰면 나 혼자 삐져서 이불 뒤집어쓴다 🛏️😤",
    "혹시 오늘의 질문이 너무 어려워서 힌트 필요해? (힌트: 나!) 💡",
    "네 답변 기다리다가 라면 물 다 쫄겠다 🍜🔥",
    "답변 한 줄 쓰는 데 칼로리 0.01kcal밖에 안 듦! 얼른 써 🏃‍♀️",
    "아직도 미제출? 삐빅- 늑장 주의보 발령합니다 🚨",
    "내가 제일 먼저 썼는데 우승 상품은 너의 빠른 답변임 🏆",
    "자꾸 미루면 내가 옆에서 10초마다 '썼어?' 물어볼 거임 🦜",
    "답변 창 열어놓고 딴짓하는 거 CCTV에 다 찍혔음 📹👀",
    "답변 안 쓰면 다음 커피 내기 무조건 너 패배 처리 ☕💸",
    "혹시 내 답변이 너무 달달할까 봐 심장 준비 중이야? 💓",
    "지금 써주면 오늘 하루 너 말 다 들어줄지도? (아마도) 🤞",
    "딱 20초만 투자하면 오늘의 호기심이 해결됩니다 ✨",
    "너 안 쓰면 나도 삐져서 내일 답변 늦게 쓸 거야! (못 참겠지만) 😝",
    "에이 설마 까먹은 건 아니겠지~ 기억력 테스트 시작 🧠⚡",
    // 달달 & 심쿵 (+28)
    "네 생각이 담긴 답변이 너무 보고 싶어서 콕 찔러봤어 💌",
    "내 답변 보면 분명 웃을 텐데… 얼른 열어봐 줬으면 좋겠어 🤭💕",
    "오늘 질문 보자마자 네 얼굴부터 떠올랐어! 네 답도 궁금해 🥰",
    "서로 답변 열리는 그 순간이 제일 설레지 않아? 빨리 같이 보자 🔓💖",
    "바쁘면 천천히 써도 돼! 근데… 사실 조금 많이 궁금해 🥺💘",
    "네가 뭐라고 적었을지 상상만 해도 입꼬리가 올라가네 😊",
    "오늘의 질문에 내 마음 조금 많이 담아놨어, 꼭 읽어줘 🌷",
    "두 줄이어도 좋고 한 줄이어도 좋아, 네 진심이 궁금해 ✨",
    "너의 답변이 도착해야 오늘 하루가 진짜 완성될 것 같아 🧩💞",
    "답변 열어보면 내가 너 얼마나 좋아하는지 티 날걸? 🙈💓",
    "잠깐 쉬는 김에 오늘 질문 하나만 같이 나눠볼래? ☕💌",
    "우리가 나눈 문답 하나하나가 다 보물 같아, 오늘 것도 채우자 💎",
    "네 문장 읽는 시간이 하루 중에 제일 따뜻해 ☀️💖",
    "혹시 내가 썼던 답이랑 똑같으면 어쩌지? 얼른 확인해 보자 🍀",
    "네가 어떤 마음으로 답할지 두근두근 기다리는 중이야 💓",
    "오늘도 우리만의 작은 비밀 하나 더 쌓아보자 🔐💕",
    "답변 쓰고 나면 내가 세상에서 제일 크게 칭찬해 줄게 🤗✨",
    "네가 적어주는 말은 짧아도 오래오래 기억에 남아 🌙💌",
    "오늘 질문 꽤 괜찮지 않아? 너랑 얘기 나누고 싶어서 기다렸어 🫶",
    "내가 쓴 답변 끝부분에 작은 마음 숨겨놨어, 찾아봐줘 💝",
    "답변 열리면 같이 한마디도 달면서 놀자 💬💞",
    "너랑 이렇게 질문 주고받는 게 너무 좋아서 또 재촉하러 왔어 🥺",
    "우리 나중에 이 문답들 다시 읽으면 엄청 웃길 거야, 얼른 기록하자 📖✨",
    "네 답변을 기다리는 시간마저 설레는데… 그래도 빨리 보고 싶어! 💘",
    "오늘 하루 제일 기대되는 알림 = 네 문답 답변 알림 🔔💖",
    "사랑 가득 담아서 먼저 써뒀어! 이제 네 차례야 💌🫶",
    "네 생각 하나 더 알게 될 생각하니까 벌써 신난다 🎈💕",
    "답변 등록하면 내 마음속 VIP 포인트 무한 적립해 드립니다 👑💖",
    // 밈 & 패러디 (+30)
    "📦 [배송 안내] 내 비밀 답변이 문답함에 도착했습니다. 답변 작성 후 수령하세요",
    "이 답변 아직 이븐하게 익지 않았어요… 너의 답변이 들어가야 완성입니다 👨‍🍳🔥",
    "내가 먼저 썼고 너만 쓰면 바로 공개? 이거 완전 럭키비키잖아 🍀✨",
    "맑은 눈으로 너의 답변을 기다리는 중… 👀 (압박 아님 암튼 아님)",
    "오늘의 질문 미제출? 지금 기강 잡으러 왔습니다 🫡📢",
    "🚨 [긴급 속보] 문답 잠금 해제 직전… 마지막 퍼즐 조각의 행방 묘연",
    "답변을 아직도 안 쓰다니, 유죄입니다. 당장 답변 제출형에 처합니다 ⚖️🔨",
    "중요한 건 꺾이지 않는 문답 출석률! 얼른 가보자고 🔥💪",
    "폼 미쳤다… 내 답변 진짜 잘 썼는데 안 보면 손해야 진짜로 😎✨",
    "어쩔문답 저쩔문답~ 아무튼 안 쓰면 계속 찌를 거임 😜👉",
    "알잘딱깔센하게 1분 컷으로 답변 제출 부탁드립니다 고객님 💼✨",
    "✈️ [기내 방송] 곧 문답 공개 구간에 진입합니다. 안전벨트 매고 답변 작성 바랍니다",
    "킹받게 계속 알림 보낼 거야~ 답변 쓸 때까지 숨 참음 (흡!) 😤💨",
    "오늘의 퀘스트 [문답 답변 남기기] 미완료! 보상: 상대방 답변 열람권 🗡️🛡️",
    "이거 완전 느좋(느낌 좋은) 질문인데 안 쓰면 아깝잖아 ✨📸",
    "너 T야? 답변 안 쓰고 이렇게 내 애간장을 태워도 되는 거야?! 🥺💔",
    "배달앱보다 빠르게 내 답변이 도착했습니다 🛵 지금 바로 열어보세요!",
    "오히려 좋아! 늦게 쓴 만큼 두 배로 정성스럽게 써주겠지 뭐~ 😏✏️",
    "📞 [고객센터] 고객님의 문답 답변이 누락되어 확인차 연락드렸습니다",
    "오늘의 질문 열어두고 잠수 탄 용의자 공개 수배합니다 🕵️‍♂️🔍",
    "마라탕후루보다 달달한 답변 써놨는데 안 먹고 뭐 해?! 🍓✨",
    "야생의 [오늘의 질문]이 나타났다! ▶답변하기 ▶도망치기(선택 불가) 👾",
    "🌦️ [기상청] 답변 미제출 시 삐짐 전선이 빠르게 북상할 예정입니다",
    "내향인도 이 질문은 못 참지! 지금 바로 키보드 꺼내라 ⌨️🔥",
    "재촉에 진심인 편… 이미 답변 창 열어두고 대기 중입니다 🪑👀",
    "무야호~! 답변 쓰면 그만큼 신나시는 거지~! 🎉🙌",
    "플러팅 유죄 인간아, 내 답변 보고 심쿵할 준비 됐으면 얼른 써 💘⚖️",
    "📢 [재난 문자] 문답함 잠금 장기화 경보. 즉시 접속해 해제하시기 바랍니다",
    "손절은 없고 평생절인데… 문답 안 쓰면 잠깐 10분만 삐짐절 함 😤⏳",
    "오늘의 질문 스킵? 그런 기능은 개발자가 안 만들었습니다 🚫💻",
  ],
  diary: [
    // 기존 32개 유지
    "설마 오늘 일기 안 쓰고 잘 생각은 아니지? 🛌 딱 걸림",
    "오늘 하루를 그냥 날려먹겠다고? 용납 못 함 🙅",
    "일기 스트릭 끊기면 진짜 큰일 난다? 🔥 당장 써!",
    "인스타 볼 시간은 있고 일기 쓸 1분은 없나 보네? 🧐",
    "오늘 일기 안 쓰면 내일 하루 종일 잔소리 폭격 간다 📢",
    "점 하나라도 찍고 자라 ✏️ 일기장 우는 소리 들린다",
    "기억력 믿지 마라 🧠 내일 되면 오늘 일 다 까먹음",
    "일기 안 쓰면 벌금 500원 💸 지금 바로 입금해",
    "오늘 하루 정리 안 하고 자면 꿈에 쫓아간다 👻",
    "나 일기 다 썼는데! 너만 쓰면 오늘 완벽한데! 📖✨",
    "침대에서 뒹굴거리지 말고 딱 3줄만 쓰고 자자 😴",
    "일기장 앞에서 고민하지 말고 아무 말이나 써봐 💬",
    "쇼츠 그만 넘기고 일기 쓰러 와라 📱🚫",
    "오늘 무슨 일 있었는지 나한테 브리핑해줘 🎤 얼른!",
    "일기장에 네 흔적이 없으면 오늘 하루가 미완성이야 🧩",
    "눕기 전에 일기장부터! 양치질처럼 필수 코스입니다 🪥",
    "오늘 우리 추억을 기억 상실증에 맡길 셈이야? 😭",
    "일기 쓴 사람한테만 내일 특급 칭찬 스티커 증정 ⭐",
    "'오늘 피곤했다' 한 줄이라도 괜찮으니까 써줘 📝",
    "일기장 앱 켜는 데 1초, 쓰는 데 30초! 게으름 금지 🦥",
    "일기 안 쓰면 내일 데이트 코스 전적으로 내 마음대로 정함 🎡",
    "너의 오늘 하루가 너무 궁금하단 말이야 🥺",
    "폰 배터리 나가기 전에 일기장부터 구원해라 🔋⚡",
    "오늘 너의 기분 이모지는 뭐야? 궁금해 죽겠음 🎭",
    "미루기 장인 납셨네! 오늘은 미루지 말고 지금 써 🏃",
    "너 일기 쓰기 전까진 잠 못 자게 계속 찌를 거임 😴👉",
    "감성 폭발하는 밤 감성으로 얼른 한 편 적어봐 🌙",
    "오늘 찍은 사진이라도 한 장 올려줘라 📸 보고 싶음",
    "일기 쓰면 소원이 이루어질지도? (일단 써봐) 🪄",
    "연애 일기 결석 처리 경고 1회 삐빅- 🚨",
    "오늘 하루 너 없었으면 어쩔 뻔했어? 얼른 기록해줘 💖",
    "눈꺼풀 무겁다고 핑계 대지 말고 손가락 움직여! 👁️",
    // 장난 & 티키타카 (+30)
    "유튜브 한 편만 덜 보고 오늘 하루 3줄만 남겨줘 🎬✏️",
    "오늘 먹은 제일 맛있는 거 하나만 적어도 일기 인정해 드림 🍽️",
    "그림판으로 졸라맨 하나라도 그려서 올려봐 🎨🤣",
    "지금 이불 속에서 폰 보고 있는 거 다 알아~ 일기 쓰고 자! 🛌📱",
    "내일 아침에 '아 어제 일기 까먹었다!' 하기 전에 지금 써라 ⏰",
    "오늘 일기 안 쓰면 내가 대신 '오늘 너무 게을렀음'이라고 기억한다 😈",
    "일기장 페이지가 텅 비어서 바람이 쌩쌩 부는 중 🍃📖",
    "지금 안 쓰면 내일 디저트 첫 입은 무조건 내 거 🍰🏃",
    "제목 고민하지 마! 제목 안 써도 자동으로 채워주니까 본문만 써 🪄",
    "야! 하루 24시간 중에 1분만 일기장에 기부해라 💸⏳",
    "오늘 별일 없었어도 '별일 없었다 근데 보고 싶었다' 쓰면 완벽함 ✍️",
    "사진첩에 잠자고 있는 오늘 사진 1장만 풀어줘봐 📸✨",
    "지금 안 쓰면 내가 댓글로 잔소리 500자 남길 준비 중 💬🔥",
    "일기 쓰기 미루기 세계 신기록 세우려고? 그만하고 어서 써 🏅",
    "오늘의 기분 선택하고 한 줄만 쳐도 출석 인정! 엄청 쉽지? 😉",
    "혹시 자는 척하면서 알림만 몰래 읽은 건 아니지? 🙈👀",
    "일기장: '저 오늘 밥(글) 아직 못 먹었어요… 꼬르륵' 🥣📖",
    "네 일기 올라올 때까지 새로고침 당겨서 내 손가락 운동 중 🔄💪",
    "오늘 하루 요약: 30자 이내로 제출하시오! (시간 제한 없음) 📝",
    "일기 안 쓰면 다음 주말에 내 플레이리스트만 무한 재생한다 🎧😜",
    "지금 쓰면 내가 세상에서 제일 빨리 공감 하트 눌러줄게 ❤️⚡",
    "오늘 있었던 제일 웃긴 일 하나만 풀어줘, 웃고 싶단 말이야 😆",
    "글 쓰기 귀찮으면 그림판으로 오늘 기분만 그려서 올려봐 🖌️🎭",
    "카톡 볼 힘으로 일기 딱 두 문장만 적고 눕자! 파이팅 💪📱",
    "일기 안 쓰고 자면 베개가 불편해지는 저주(?) 걸어둠 🛏️🔮",
    "네 일기 기다리다 피드가 너무 조용해서 귀뚜라미 우는 중 🦗",
    "오늘 날씨 얘기라도 좋으니까 네 흔적 남겨줘 ☁️✍️",
    "일기 출석 도장 안 찍으면 오늘 하루 종료 버튼이 안 눌립니다 🛑",
    "아직도 안 썼어? 지금 바로 에디터 열기 버튼 누르세요! 👆",
    "나중에 1년 뒤에 오늘 뭐 했는지 궁금할걸? 미래의 우리를 위해 써줘 🕰️",
    // 달달 & 감성 (+28)
    "오늘 네 하루가 어땠는지 내가 제일 먼저 알고 싶어 🌙💖",
    "힘들었던 일도 좋았던 일도 여기 다 털어놔, 내가 꼭 안아줄게 🤗",
    "네가 쓴 일기 읽고 댓글 다는 게 내 하루 중 제일 행복한 시간이야 💌",
    "오늘 하루도 정말 수고 많았어! 네 이야기로 하루 마무리하자 🌷✨",
    "짧아도 괜찮아, 오늘 네가 어떤 기분이었는지 들려줘 🥺💞",
    "네 일기 한 편이 나한테는 어떤 책보다 재밌고 소중해 📖💘",
    "오늘 네가 본 하늘이나 먹은 음식 사진 하나만 보여줄래? 📸☀️",
    "멀리 있어도 네 일기 읽으면 바로 옆에 있는 기분이 들어 🫶",
    "오늘 하루 네 마음속에 남았던 작은 순간 하나만 나눠줘 ✨🌙",
    "피곤했지? 딱 한 줄만 적어두고 푹 쉬어, 내가 따뜻한 댓글 달아놓을게 💤💖",
    "우리가 채워가는 이 페이지들이 나중에 진짜 멋진 추억이 될 거야 📚💕",
    "오늘 너한테 좋은 일 있었는지 궁금해서 슬쩍 찔러봤어 🍀😊",
    "네 글씨체 대신 네 말투가 담긴 일기가 보고 싶어 ✍️💓",
    "오늘도 네 하루에 작은 점 하나 찍어줘, 내가 하트로 채워줄게 ❤️",
    "잠들기 전에 네 목소리 대신 네 일기 한 편 읽고 자고 싶어 🌌💌",
    "오늘 네가 제일 많이 웃었던 순간이 언제였는지 궁금해 🥰",
    "혹시 오늘 조금 지쳤으면 여기다 투정 부려도 돼! 다 들어줄게 🫂",
    "네 일기에 제일 먼저 달려가서 1등 댓글 달려고 대기 중이야 🏃‍♂️💬",
    "하루 끝에 서로의 이야기를 읽을 수 있어서 참 다행이야 🕯️💞",
    "오늘 있었던 소소한 TMI 대방출 환영합니다! 뭐든 다 좋아 🎀",
    "네가 찍은 사진 한 장이면 오늘 피로가 싹 풀릴 것 같아 📸💊",
    "오늘의 너를 놓치고 싶지 않아서 일기장 앞에서 기다리는 중이야 🌷",
    "일기 써주면 내가 정성 100% 댓글로 답장 보낼게 💌✨",
    "별일 없던 평범한 날도 너랑 기록하면 특별해지더라 🌈💖",
    "오늘 너의 하루를 내 마음속 서랍에 예쁘게 담아두고 싶어 🗂️💕",
    "아무리 바빠도 네 하루 안부가 제일 궁금해, 한 줄만 들려줘 🥹",
    "오늘도 우리 달력에 예쁜 기록 도장 하나 쾅 찍어보자 🗓️✨",
    "네 이야기가 올라오면 바로 알림 타고 달려갈 준비 완료! 🚀💘",
    // 밈 & 패러디 (+30)
    "오늘 일기가 아직 이븐하게 쓰이지 않았어요… 한 줄만 더 구워주세요 👨‍🍳🔥",
    "오늘 하루 마무리로 일기까지 쓴다? 이거 완전 럭키비키잖아 🍀✨",
    "맑은 눈으로 타임라인 새로고침 중… 👀 (언제 올라오나~)",
    "일기 스트릭 기강 잡으러 왔습니다! 지금 바로 작성 개시 🫡✏️",
    "🚨 [속보] 오늘자 일기 피드 공백 사태… 작성자 빠른 등판 촉구",
    "일기 미작성 죄로 '오늘 제일 맛있었던 메뉴 상세 서술형'에 처합니다 ⚖️🍜",
    "중요한 건 꺾이지 않는 1일 1일기! 오늘도 가보자고 🔥📖",
    "오늘 사진 1장에 한 줄 일기? 완전 느좋 감성 미쳤다 📸✨",
    "어쩔일기 저쩔일기~ 아무튼 자기 전에 한 편 쓰고 자라 😜🛌",
    "알잘딱깔센하게 3줄 요약 일기 부탁드립니다 작가님 ✍️✨",
    "킹받게 자기 직전까지 찔러버릴 거임~ 얼른 쓰고 꿀잠 자자 😴👉",
    "일일 퀘스트 [오늘의 일기 기록] 마감 임박! 경험치 2배 이벤트 중 ⚔️✨",
    "너 T야? 내 일기 기다리는 마음도 몰라주고 안 쓸 거야?! 🥺💔",
    "오히려 좋아! 하루가 끝나갈 때 쓰면 오늘 일 다 담을 수 있잖아 🌙📖",
    "📦 [알림] 오늘의 추억이 보관함 밖에서 대기 중입니다. 일기장에 수납하세요",
    "🌦️ [기상청] 오늘 밤 일기 미작성 시 서운함 주의보가 발효될 수 있습니다",
    "일기 폼 미쳤다 소리 들을 준비 됐어? 아무 말이나 써도 내가 극찬해 줌 👏",
    "📞 [편집부] 작가님, 오늘자 원고 마감 시간입니다! 한 줄이라도 보내주세요",
    "📢 [긴급 안내] 오늘의 감정 이모지가 아직 선택되지 않았습니다. 즉시 기록 요망",
    "쇼츠 알고리즘한테 내 일기 지분 뺏길 수 없다! 지금 당장 탈출해 🏃‍♂️📱",
    "그림판까지 있는데 낙서 하나 안 올리면 유죄입니다 🎨⚖️",
    "배달보다 빠른 일기 업로드를 기대합니다 🛵💨 (별점 5점 예약)",
    "오늘의 감성 한 스푼 + TMI 두 스푼 = 완벽한 일기 레시피 🥄✨",
    "무야호~! 일기 쓰면 내일 아침 기분이 그만큼 상쾌하시다는 거지~! ☀️🙌",
    "재촉에 진심인 편… 이미 댓글 입력창에 커서 깜빡이는 중입니다 💬👀",
    "야생의 [귀차니즘]을 물리치고 일기 작성 버튼을 누르세요! 👾💥",
    "✈️ [기내 방송] 오늘 하루 착륙 전, 일기장 작성을 완료해 주시기 바랍니다",
    "마라탕후루보다 중독성 있는 건 너의 오늘 일기! 얼른 올려줘 🍡💖",
    "오늘 일기 패스하면 벌칙으로 다음 데이트 사진작가 당첨 📸😆",
    "오늘의 기록 저장 완료까지 단 30초! 지금 바로 고고싱 🚀📝",
  ],
  free: [
    // 기존 32개 유지
    "그냥 찔러봤어 ㅋㅋㅋ 딴 생각 말고 내 생각해라 👉",
    "심심해서 찔렀는데 불만 있냐! 😜",
    "지금 뭐 해? 딴짓하다가 찔려서 깜짝 놀랐지? 📱👀",
    "생존 확인 완료 🩺 살아있으면 반응해라 오바!",
    "답장 안 하면 5번 다 찌를 때까지 연타 갈긴다? 👉👉",
    "이 찌르기는 무료지만 리액션은 필수임 ⚡",
    "멍때리지 말고 나한테 집중해라 집중 🧘",
    "아무 이유 없이 찌르는 게 제일 꿀잼이지롱 ㅋㅋㅋ 👻",
    "할 일 없어서 찌른 거 맞음 🤷‍♀️ 놀아줘!",
    "나 지금 심심해 죽는 중 🫠 얼른 와서 놀아줘라",
    "찌르기 1스택 적립 완료! 5스택 차면 소원 들어주기 🎫",
    "툭 👈 보고 싶어서 찔렀다 왜!",
    "딩동! 관심과 사랑을 요구합니다 🔔❤️",
    "앗 야생의 찌르기가 나타났다! 👾 반응을 선택하세요",
    "딴 생각 금지령 발령! 온 머릿속을 내 생각으로 채워라 🧠✨",
    "갑자기 네 생각나서 찔렀지롱 💕",
    "지금 이 순간 나한테 사랑한다고 말할 타이밍 💬",
    "내 생각 하고 있었던 거 다 알고 있음 텔레파시 찌릿 ⚡📡",
    "툭! 앗 손이 미끄러져서 너를 찔러버렸네? 🤭",
    "일하는 중/공부하는 중이면 잠깐 기지개 켜고 쉬어라 🙆",
    "당 충전 대신 내 사랑 충전 완료 🍫🔋",
    "아무 생각 없이 폰 보다가 찔려서 심쿵했지? 💓",
    "나 안 보고 싶어? 왜 연락 안 해? (삐짐 게이지 30%) 🥺",
    "오늘의 행운의 찌르기 당첨을 축하드립니다 🎉 리액션 필수!",
    "찌르기 방어 실패! 데미지 100 입으셨습니다 🛡️💥",
    "너 지금 내 얼굴 떠올렸지? 딱 걸렸다 ㅋㅋㅋ 😏",
    "콕! 콕! 콕! 쓰리콤보 들어가기 전에 연락해라 👊",
    "이 알림을 본 즉시 미소를 지으시오 😊 (명령임)",
    "심장 어택 💘 심호흡 세 번 하고 반응해줘",
    "나 방금 너한테 반했음. 그러니까 책임져 🥰",
    "너 전용 껌딱지 등장! 딱 붙어서 안 떨어질 거다 🐾",
    "얼른 답장 안 하면 찾아간다 🏠🏃‍♀️",
    // 장난 & 티키타카 (+30)
    "찌르기 버튼이 자꾸 나를 유혹해서 눌렀음, 내 탓 아님 😇👉",
    "지금 혹시 맛있는 거 혼자 먹고 있는 건 아니지?! 🍔👀",
    "나 지금 관심 고프다… 관심 한 스푼만 주고 가라 🥄🥺",
    "툭! 툭! 거기 누구 계세요~ 내 애인 찾습니다 🚪🔍",
    "맞찌르기 안 오면 내 승리 처리합니다 (현재 1:0) 🏆😜",
    "심심함 경보 3단계 발령! 즉시 놀아줄 사람 구함 📢🫠",
    "방금 알림 울려서 누구지?! 하고 봤더니 나지롱~ 메롱 😛",
    "딴짓하다 걸리면 간식 사주기 벌칙 있음 🍪👀",
    "손가락 운동 겸 너 찌르기 1회 완료! (건강한 연애) 💪👉",
    "혹시 나 몰래 재밌는 거 보고 있으면 나도 알려줘! 🍿📱",
    "삐빅- 애정 결핍 감지! 긴급 대화가 필요합니다 🚨💬",
    "지금 폰 들고 있는 거 다 보여~ 어서 맞찌르기 눌러봐 👆⚡",
    "그냥 버튼이 예뻐서 눌러봤어 (사실 네가 보고 싶어서) 🤭",
    "나 없이 10분 이상 버티기 금지 법안 통과됨 📜🚫",
    "콕! 반응 속도 측정 중입니다… 3, 2, 1! ⏱️🏃",
    "오늘 저녁 뭐 먹을지 같이 고민해 줄 사람? 바로 너! 🍽️✨",
    "내 생각 안 하고 있었으면 지금 당장 시작해라! 실시! 🫡",
    "앗 실수로 찔렀네~ (사실 100% 고의임) 😈💖",
    "심심해서 손가락이 알아서 너한테 날아갔어 🚀👉",
    "지금 웃었지? 알림 보고 피식 웃은 거 다 알고 있음 😏",
    "찌르기 택배 왔습니다~ 수령 서명은 맞찌르기로 해주세요 ✍️📦",
    "나 지금 심심해서 벽이랑 대화하기 1분 전임 🧱🆘",
    "오늘 나한테 아직 예쁘다/멋지다 안 해줬지? 지금 기회 드림 ✨",
    "어이! 거기 귀여운 사람~ 잠깐 이리 좀 와봐 👀👉",
    "이 찌르기를 무시하면 10분 뒤에 더 귀여운 멘트로 또 온다? 💣",
    "지금 뭐 하는지 3글자로 보고하시오! (예: 너생각) 🎤",
    "내 머릿속 임대료 안 내고 계속 살기 있냐?! 🏠💕",
    "맞찌르기 대결 신청합니다! 도망가기 없음 🥊😜",
    "알림 소리 듣고 깜짝 놀랐다면 미안~ 근데 귀여우니까 봐줘 🙈",
    "오늘도 콕 찌르기 출석 체크 완료! 너도 도장 찍어줘 💮",
    // 달달 & 심쿵 (+30)
    "아무 이유 없음! 그냥 네가 너무 좋아서 찔렀음 💘",
    "잠깐 눈 감고 기지개 한 번 펴기! (내 생각은 덤) 🧘✨",
    "오늘 하루도 잘 버티고 있지? 언제나 네 편인 거 알지 🫂💖",
    "물 한 잔 마시고 잠깐 쉬어가~ 네 건강이 제일 중요해 💧🌷",
    "갑자기 보고 싶음이 한도 초과해서 눌러버렸어 🥺💕",
    "네가 있어서 오늘 하루가 훨씬 따뜻해, 고마워 ☀️🫶",
    "지금 옆에 있으면 꼬옥 안아주고 싶다 🤗💘",
    "힘든 일 있으면 나한테 다 말해줘, 내가 제일 먼저 달려갈게 🏃‍♂️💞",
    "오늘도 세상에서 제일 많이 응원하고 있어! 파이팅 📣✨",
    "아무 때나 생각나는 사람이 너라서 참 다행이야 🍀💖",
    "밥은 꼭 챙겨 먹었어? 거르면 내가 속상해 🍚🥺",
    "잠깐이라도 네 얼굴 보고 싶어서 텔레파시 보내는 중 📡💓",
    "네 웃는 얼굴 떠올리니까 피로가 싹 사라지네 😊✨",
    "오늘따라 네가 유난히 더 보고 싶은 날이야 🌙💌",
    "바쁜 하루 속에서도 잠깐 숨 돌리고 가자, 내가 응원할게 🌿💕",
    "내가 제일 좋아하는 알림은 언제나 너한테 오는 알림이야 🔔💘",
    "지금 이 순간에도 너 생각 중! (거의 24시간 풀가동) 🧠💖",
    "다음에 만나면 맛있는 거 먹고 재밌게 놀자, 벌써 기대돼 🎡🥰",
    "세상에서 제일 소중한 사람한테 안부 톡! 잘 지내고 있지? 🌷",
    "오늘 하루도 반짝반짝 빛나는 너를 응원해 ⭐💞",
    "그냥 네 이름만 떠올려도 기분이 좋아지더라 🙈💓",
    "지칠 땐 잠시 멈춰서 내 생각하고 힘내! 사랑 충전 100% 🔋❤️",
    "오늘 밤에도 좋은 꿈 꿨으면 좋겠어 (꿈에 나 나오면 더 좋고) 🌙✨",
    "멀리 떨어져 있어도 마음만은 늘 네 옆에 딱 붙어 있어 🫶💖",
    "네가 웃을 때가 세상에서 제일 좋아, 오늘도 많이 웃어줘 😊🌸",
    "갑자기 고백 타임: 나 너 진짜 많이 좋아해! 💌💘",
    "오늘 하루 수고한 너에게 특급 포옹 쿠폰 1매 발송합니다 🎟️🤗",
    "너랑 함께하는 평범한 하루하루가 나한테는 제일 큰 행복이야 🌈💕",
    "심심할 때나 힘들 때나 언제든 나 불러줘, 바로 달려갈게 🚀❤️",
    "이 찌르기에는 내 진심 100%랑 애정 200%가 담겨 있음 💝✨",
    // 밈 & 패러디 (+28)
    "🔋 [배터리 경고] 상대방의 애정 수치가 부족합니다. 지금 바로 반응해 주세요",
    "방금 네 생각나서 찔렀는데 타이밍 딱 맞았다? 이거 완전 럭키비키잖아 🍀✨",
    "맑은 눈으로 너의 맞찌르기를 기다리는 중… 👀👉",
    "지금 안 보고 싶다고 하면 유죄입니다. 플러팅 유죄 인간아 ⚖️💘",
    "우리 사랑이 아직 이븐하게 익지 않았어요… 지금 바로 대화 추가요 👨‍🍳❤️",
    "🚨 [긴급 속보] 보고 싶음 수치 역대 최고치 경신… 즉각 연락 요망",
    "중요한 건 꺾이지 않는 애정 표현! 오늘도 콕 찌르고 갑니다 🔥💪",
    "너 T야? 내가 이렇게 귀엽게 찔렀는데 그냥 지나갈 거야?! 🥺💔",
    "어쩔콕 저쩔콕~ 그냥 심심해서 찔렀는데 어쩔 건데! 😜👉",
    "연애 기강 잡으러 왔습니다! 지금 즉시 애정 표현 1회 실시 🫡❤️",
    "오늘 네 미모/매력 폼 미쳤다 진짜… 알림으로라도 칭찬하고 싶었어 😎✨",
    "📦 [로켓배송] 당신을 향한 사랑과 관심이 문 앞에 도착했습니다",
    "🌦️ [기상청] 현재 내 마음엔 너 보고 싶음 주의보가 발령 중입니다 ☁️💘",
    "킹받게 계속 찔러볼까~ 아니면 달달하게 안아줄까~ 골라봐 😈🤗",
    "오히려 좋아! 심심해서 찔렀더니 너랑 얘기할 핑계가 생겼네 🥳💬",
    "알잘딱깔센하게 '나도 보고 싶어' 한 마디만 답장 부탁드립니다 💼💕",
    "✈️ [기내 방송] 현재 우리 커플 설렘 고도 10,000m를 순항 중입니다 ✈️💓",
    "마라탕후루보다 더 달달한 내 마음 배달 완료 🍓💘",
    "📢 [재난 문자] 과도한 보고 싶음 발생. 즉시 상대방에게 연락하시기 바랍니다",
    "오늘의 히든 퀘스트 [맞찌르기 발동] 발견! 수락하시겠습니까? ⚔️✨",
    "이 타이밍에 콕 찌르기? 완전 느좋 감성 터졌다 ✨📱",
    "📞 [고객센터] 고객님께서 주문하신 관심과 애정이 정상 접수되었습니다",
    "무야호~! 너 생각만 하면 그만큼 신나시는 거지~! 🎉🙌",
    "애정 표현에 진심인 편… 하루에 5번 찌르기도 부족합니다 🥺🔥",
    "손절은 없고 평생절! 오늘도 내 옆에 딱 붙어 있어라 🐾💖",
    "배달앱 별점 5.0점짜리 찌르기 도착했습니다 🛵⭐ 리뷰(답장) 필수!",
    "너한테 반한 죄로 무기징역 선고받음… 출소 불가입니다 ⚖️💘",
    "당신의 하루에 행운 버프 +100, 사랑 버프 +999 시전 완료! 🪄✨",
  ],
};

const SITUATION_META = {
  question: { actionLabel: "얼른 답변 쓰러 가기 🏃💨" },
  diary: { actionLabel: "후다닥 일기 쓰러 가기 ✏️" },
  free: { actionLabel: "나도 맞찌르기! 👉💥" },
};

let freeNudgeBtn = null;
let freeNudgeBadge = null;
let dqNudgeBtn = null;
let dqNudgeBadge = null;
let diaryNudgeBanner = null;
let diaryNudgeBtn = null;
let diaryNudgeBadge = null;
let diaryNudgePartnerName = null;

let rxModalEl = null;
let rxSenderNameEl = null;
let rxPokeIndexEl = null;
let rxMessageTextEl = null;
let rxActionBtn = null;
let rxDismissBtn = null;

let timerInterval = null;
let unsubscribeNudges = null;
let cachedEntries = [];
let recentQuoteHistory = loadRecentQuoteHistory();
let isSendingNudge = false;

function loadRecentQuoteHistory() {
  const base = { question: [], diary: [], free: [] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RECENT_QUOTES);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      for (const key of ["question", "diary", "free"]) {
        if (Array.isArray(parsed[key])) {
          base[key] = parsed[key]
            .filter((s) => typeof s === "string" && s.length > 0)
            .slice(-RECENT_QUOTE_HISTORY_LIMIT);
        }
      }
    }
  } catch {
    // localStorage 접근 불가 시 메모리 폴백
  }
  return base;
}

function saveRecentQuoteHistory() {
  try {
    localStorage.setItem(STORAGE_KEY_RECENT_QUOTES, JSON.stringify(recentQuoteHistory));
  } catch {
    // 저장 용량/권한 제한 안전 무시
  }
}

export function getQuotaState() {
  const user = getCurrentUser();
  if (!user) {
    return {
      remaining: MAX_NUDGES,
      isCoolingDown: false,
      cooldownMinutes: 0,
      usedCount: 0,
    };
  }

  const key = `${STORAGE_KEY_QUOTA}_${user.uid}`;
  let state = null;
  try {
    const raw = localStorage.getItem(key);
    state = raw ? JSON.parse(raw) : null;
  } catch {
    state = null;
  }

  if (!state) {
    state = { count: 0, cooldownUntil: null, lastPokeTime: 0 };
  }

  const now = Date.now();

  if (state.count > 0) {
    const isTimerExpired = state.cooldownUntil && now >= state.cooldownUntil;
    const isOneHourPassed = state.lastPokeTime && now - state.lastPokeTime >= COOLDOWN_MS;
    if (isTimerExpired || isOneHourPassed) {
      state.count = 0;
      state.cooldownUntil = null;
      try {
        localStorage.setItem(key, JSON.stringify(state));
      } catch {
        // 무시
      }
    }
  }

  if (state.count >= MAX_NUDGES && state.cooldownUntil && now < state.cooldownUntil) {
    const msLeft = state.cooldownUntil - now;
    const cooldownMinutes = Math.max(1, Math.ceil(msLeft / 60000));
    return {
      remaining: 0,
      isCoolingDown: true,
      cooldownMinutes,
      usedCount: MAX_NUDGES,
    };
  }

  const count = Math.min(MAX_NUDGES, Math.max(0, state.count || 0));
  const remaining = Math.max(0, MAX_NUDGES - count);

  return {
    remaining,
    isCoolingDown: false,
    cooldownMinutes: 0,
    usedCount: count,
  };
}

function consumePoke() {
  const user = getCurrentUser();
  if (!user) throw new Error("로그인이 필요합니다.");

  const key = `${STORAGE_KEY_QUOTA}_${user.uid}`;
  let state = null;
  try {
    const raw = localStorage.getItem(key);
    state = raw ? JSON.parse(raw) : null;
  } catch {
    state = null;
  }

  if (!state) {
    state = { count: 0, cooldownUntil: null, lastPokeTime: 0 };
  }

  const now = Date.now();

  if (state.count > 0) {
    const isTimerExpired = state.cooldownUntil && now >= state.cooldownUntil;
    const isOneHourPassed = state.lastPokeTime && now - state.lastPokeTime >= COOLDOWN_MS;
    if (isTimerExpired || isOneHourPassed) {
      state.count = 0;
      state.cooldownUntil = null;
    }
  }

  if (state.count >= MAX_NUDGES && state.cooldownUntil && now < state.cooldownUntil) {
    const mins = Math.max(1, Math.ceil((state.cooldownUntil - now) / 60000));
    throw new Error(`5번 다 찔렀다! ${mins}분 뒤에 쿨타임 충전됨 ⏳⚡`);
  }

  state.count = (state.count || 0) + 1;
  state.lastPokeTime = now;

  // 5회 모두 소진 시 정확한 1시간(60분) 쿨타임 시작, 1~4회 사용 시에도 60분 후 자동 충전
  if (state.count >= MAX_NUDGES) {
    state.cooldownUntil = now + COOLDOWN_MS;
  } else if (!state.cooldownUntil || state.cooldownUntil <= now) {
    state.cooldownUntil = now + COOLDOWN_MS;
  }

  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // 무시
  }

  updateAllNudgeBadges();

  const isCoolingDown = state.count >= MAX_NUDGES && state.cooldownUntil > now;
  const cooldownMinutes = state.cooldownUntil
    ? Math.max(1, Math.ceil((state.cooldownUntil - now) / 60000))
    : 0;

  return {
    usedCount: state.count,
    remaining: Math.max(0, MAX_NUDGES - state.count),
    isCoolingDown,
    cooldownMinutes,
  };
}

export function updateAllNudgeBadges() {
  const quota = getQuotaState();
  const badgeText = quota.isCoolingDown
    ? `⏳ ${quota.cooldownMinutes}분`
    : `${quota.remaining}/${MAX_NUDGES}`;

  if (freeNudgeBadge) freeNudgeBadge.textContent = badgeText;
  if (freeNudgeBtn) freeNudgeBtn.classList.toggle("cooling-down", quota.isCoolingDown);

  if (dqNudgeBadge) dqNudgeBadge.textContent = badgeText;
  if (dqNudgeBtn) dqNudgeBtn.classList.toggle("cooling-down", quota.isCoolingDown);

  if (diaryNudgeBadge) diaryNudgeBadge.textContent = badgeText;
  if (diaryNudgeBtn) diaryNudgeBtn.classList.toggle("cooling-down", quota.isCoolingDown);
}

function getRandomQuote(type) {
  const category = NUDGE_PRESETS[type] ? type : "free";
  const list = NUDGE_PRESETS[category];
  if (!list || list.length === 0) return "콕!";

  const history = Array.isArray(recentQuoteHistory[category]) ? recentQuoteHistory[category] : [];
  const recentSet = new Set(history);
  let available = list.filter((q) => !recentSet.has(q));

  // 최근 이력으로 모두 소진된 경우 직전 문구 1개만 제외하고 새 사이클 시작
  if (available.length === 0) {
    const lastSent = history[history.length - 1] || "";
    available = list.filter((q) => q !== lastSent);
    if (available.length === 0) available = list;
    recentQuoteHistory[category] = [];
  }

  const picked = available[Math.floor(Math.random() * available.length)];
  const nextHistory = [...(recentQuoteHistory[category] || []), picked];
  const maxKeep = Math.min(RECENT_QUOTE_HISTORY_LIMIT, Math.max(1, list.length - 1));
  recentQuoteHistory[category] =
    nextHistory.length > maxKeep ? nextHistory.slice(-maxKeep) : nextHistory;
  saveRecentQuoteHistory();

  return picked;
}

export async function triggerQuickNudge(type = "free", triggerBtn = null) {
  if (isSendingNudge) return;

  const user = getCurrentUser();
  if (!user) {
    showError("로그인이 필요합니다.");
    return;
  }

  const partner = getPartnerInfo();
  if (!partner.uid) {
    showError("상대방 프로필이 아직 등록되지 않았습니다.");
    return;
  }

  // 전송 전 쿨타임만 사전 검사하고, 실제 횟수 차감은 Firestore 전송 성공 후 수행 (실패 시 횟수 보존)
  const preQuota = getQuotaState();
  if (preQuota.isCoolingDown) {
    showToastNotification(
      `5번 다 찔렀다! ${preQuota.cooldownMinutes}분 뒤에 쿨타임 충전됨 ⏳⚡`,
      "⏳"
    );
    return;
  }

  isSendingNudge = true;
  if (triggerBtn) triggerBtn.disabled = true;

  const fingerEl = triggerBtn?.querySelector(".nudge-btn-finger");
  if (fingerEl) {
    fingerEl.classList.remove("bounce");
    void fingerEl.offsetWidth;
    fingerEl.classList.add("bounce");
  }

  const message = getRandomQuote(type);
  const nextPokeIndex = Math.min(MAX_NUDGES, preQuota.usedCount + 1);

  try {
    const profiles = getCurrentProfiles() || {};
    const myName =
      user && profiles[user.uid] ? profiles[user.uid] : user?.displayName || "참여자";

    await sendNudgeDoc({
      id: Date.now().toString(),
      senderUid: user.uid,
      senderName: myName,
      receiverUid: partner.uid,
      type,
      message,
      pokeIndex: nextPokeIndex,
      timestamp: Date.now(),
    });

    const pokeResult = consumePoke();

    const pushTitle = `👉 ${myName}님이 콕! 찔렀어요! (${pokeResult.usedCount}/${MAX_NUDGES})`;
    sendPushToPartner({
      title: pushTitle,
      message,
      privateTitle: "💌 류이어리",
      privateMessage: "새로운 알림이 도착했습니다.",
      tag: "diary-nudge",
      target: {
        type: "nudge",
        nudgeType: type,
      },
    }).catch((err) => {
      console.warn("[nudge] 백그라운드 푸시 전송 경고:", err);
    });

    const countInfo = pokeResult.isCoolingDown
      ? `(5번 다 찔렀다! ${pokeResult.cooldownMinutes}분 뒤 충전 ⏳)`
      : `(남은 찌르기: ${pokeResult.remaining}회)`;

    showToastNotification(`👉 "${message}" ${countInfo}`, "👉");
  } catch (err) {
    console.error("[nudge] 찌르기 전송 오류:", err);
    showError("콕 찌르기를 보내지 못했습니다: " + err.message);
  } finally {
    isSendingNudge = false;
    if (triggerBtn) triggerBtn.disabled = false;
    updateAllNudgeBadges();
  }
}

export function startNudgeSubscription() {
  if (unsubscribeNudges) return;

  unsubscribeNudges = subscribeLatestNudge(
    (data) => {
      if (!data) return;
      const currentUser = getCurrentUser();
      if (!currentUser) return;

      if (data.receiverUid !== currentUser.uid) return;

      const seenKey = `${STORAGE_KEY_LAST_SEEN}_${currentUser.uid}`;
      let lastSeen = 0;
      try {
        lastSeen = Number(localStorage.getItem(seenKey)) || 0;
      } catch {
        // 무시
      }

      const nudgeTime = Number(data.timestamp) || 0;
      const now = Date.now();
      if (nudgeTime <= lastSeen || now - nudgeTime > INCOMING_WINDOW_MS) {
        return;
      }

      try {
        localStorage.setItem(seenKey, String(nudgeTime));
      } catch {
        // 무시
      }

      document.body.classList.remove("duo-shake");
      void document.body.offsetWidth;
      document.body.classList.add("duo-shake");
      setTimeout(() => {
        document.body.classList.remove("duo-shake");
      }, 700);

      markFirestoreNotifHandled();
      showReceivedNudgeModal(data);
    },
    (err) => {
      console.warn("[nudge] 찌르기 리스너 경고:", err);
    }
  );
}

export function stopNudgeSubscription() {
  if (unsubscribeNudges) {
    unsubscribeNudges();
    unsubscribeNudges = null;
  }
  cachedEntries = [];
  if (diaryNudgeBanner) diaryNudgeBanner.hidden = true;
}

function showReceivedNudgeModal(data) {
  if (!rxModalEl) return;

  const senderName = data.senderName || "상대방";
  const pokeIndex = data.pokeIndex || 1;
  const message = data.message || "나를 콕! 찔렀어요!";
  const type = data.type || "free";

  if (rxSenderNameEl) rxSenderNameEl.textContent = senderName;
  if (rxPokeIndexEl) rxPokeIndexEl.textContent = `오늘 ${pokeIndex}번째 콕! ⚡`;
  if (rxMessageTextEl) rxMessageTextEl.textContent = `"${message}"`;

  const meta = SITUATION_META[type] || SITUATION_META.free;
  if (rxActionBtn) {
    rxActionBtn.textContent = meta.actionLabel;
    rxActionBtn.onclick = () => {
      closeModal(rxModalEl);

      if (type === "question") {
        resetToLatestQuestion();
        switchViewTab("question");
        setTimeout(() => {
          document.getElementById("dq-my-input")?.focus();
        }, 300);
      } else if (type === "diary") {
        switchViewTab("feed");
        const openBtn = document.getElementById("composer-compact-open-btn");
        const editorSec = document.getElementById("editor-section");
        if (editorSec && editorSec.hidden && openBtn) {
          openBtn.click();
        } else {
          setTimeout(() => document.getElementById("body-input")?.focus(), 250);
        }
      } else {
        triggerQuickNudge("free", freeNudgeBtn);
      }
    };
  }

  openModal(rxModalEl);
}

export function updateDiaryNudgeStatus(entries = cachedEntries) {
  cachedEntries = entries;
  if (!diaryNudgeBanner) return;

  const user = getCurrentUser();
  const partner = getPartnerInfo();
  if (!user || !partner.uid) {
    diaryNudgeBanner.hidden = true;
    return;
  }

  if (diaryNudgePartnerName) {
    diaryNudgePartnerName.textContent = partner.name;
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const partnerWroteToday = (entries || []).some(
    (e) =>
      (e.uid === partner.uid || e.authorUid === partner.uid) &&
      Number(e.createdAt) >= todayStart
  );

  diaryNudgeBanner.hidden = partnerWroteToday;
  updateAllNudgeBadges();
}

export function initNudge() {
  freeNudgeBtn = document.getElementById("free-nudge-btn");
  freeNudgeBadge = document.getElementById("free-nudge-quota-badge");
  dqNudgeBtn = document.getElementById("dq-nudge-btn");
  dqNudgeBadge = document.getElementById("dq-nudge-quota-badge");
  diaryNudgeBanner = document.getElementById("diary-nudge-banner");
  diaryNudgeBtn = document.getElementById("diary-nudge-btn");
  diaryNudgeBadge = document.getElementById("diary-nudge-quota-badge");
  diaryNudgePartnerName = document.getElementById("diary-nudge-partner-name");

  rxModalEl = document.getElementById("nudge-received-modal");
  rxSenderNameEl = document.getElementById("nudge-rx-sender-name");
  rxPokeIndexEl = document.getElementById("nudge-rx-poke-index");
  rxMessageTextEl = document.getElementById("nudge-rx-message-text");
  rxActionBtn = document.getElementById("nudge-rx-action-btn");
  rxDismissBtn = document.getElementById("nudge-rx-dismiss-btn");

  if (freeNudgeBtn) {
    freeNudgeBtn.addEventListener("click", () => triggerQuickNudge("free", freeNudgeBtn));
  }
  if (dqNudgeBtn) {
    dqNudgeBtn.addEventListener("click", () => triggerQuickNudge("question", dqNudgeBtn));
  }
  if (diaryNudgeBtn) {
    diaryNudgeBtn.addEventListener("click", () => triggerQuickNudge("diary", diaryNudgeBtn));
  }

  if (rxDismissBtn && rxModalEl) {
    rxDismissBtn.addEventListener("click", () => closeModal(rxModalEl));
  }

  if (timerInterval) clearInterval(timerInterval);
  let lastCheckedDateStr = formatDateString();
  timerInterval = setInterval(() => {
    updateAllNudgeBadges();
    const todayStr = formatDateString();
    if (todayStr !== lastCheckedDateStr) {
      lastCheckedDateStr = todayStr;
      updateDiaryNudgeStatus();
    }
  }, 10000);

  window.addEventListener("diary:open-nudge", (e) => {
    const nudgeType = e.detail?.nudgeType || "free";
    if (nudgeType === "question") {
      resetToLatestQuestion();
      switchViewTab("question");
      setTimeout(() => {
        const input = document.getElementById("dq-my-input");
        if (input && !input.closest("[hidden]")) {
          input.focus();
        } else {
          document
            .getElementById("daily-question-section")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 260);
      return;
    }

    if (nudgeType === "diary") {
      switchViewTab("feed");
      const openBtn = document.getElementById("composer-compact-open-btn");
      const editorSec = document.getElementById("editor-section");
      if (editorSec && editorSec.hidden && openBtn) {
        openBtn.click();
      } else {
        setTimeout(() => document.getElementById("body-input")?.focus(), 250);
      }
      return;
    }

    switchViewTab("feed");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (freeNudgeBtn) {
      freeNudgeBtn.classList.remove("highlight-flash");
      void freeNudgeBtn.offsetWidth;
      freeNudgeBtn.classList.add("highlight-flash");
      setTimeout(() => freeNudgeBtn.classList.remove("highlight-flash"), 1800);
    }
  });

  updateAllNudgeBadges();
}
