// =========================================================
// changelog.js - 류이어리 업데이트 내역(Changelog) 관리 모듈
// =========================================================

import { openModal, closeModal } from "./ui.js";

// 업데이트 히스토리 데이터 (최신순, 비개발자용 컴팩트 요약)
export const CHANGELOG_DATA = [
  {
    version: "v4.1.4",
    date: "2026.12.06",
    type: "patch",
    tag: "안정화",
    title: "앱 경량화 및 내부 정리",
    desc: "불필요한 디자인 코드와 중복 요소를 정리해 앱을 더 가볍고 안정적으로 다듬었습니다.",
  },
  {
    version: "v4.1.3",
    date: "2026.12.06",
    type: "patch",
    tag: "안정화",
    title: "알림·보안·그림판 전반 개선",
    desc: "일기·댓글·공감·문답 알림이 겹치지 않게 나누고, 보안과 그림판·새로고침 동작을 보완했습니다.",
  },
  {
    version: "v4.1.2",
    date: "2026.12.06",
    type: "feature",
    tag: "오늘의 질문",
    title: "오늘의 질문 1,000개+ 확충 & AI 맞춤 질문",
    desc: "질문이 반복되던 오류를 고치고, 1,050여 개 질문과 최근 기록 기반 AI 맞춤 질문을 추가했습니다.",
  },
  {
    version: "v4.1.1",
    date: "2026.12.01",
    type: "patch",
    tag: "디자인",
    title: "로즈 블러쉬 핑크 & 벨벳 로즈 다크 테마",
    desc: "핑크 톤과 어울리는 다크 모드로 색감을 통일하고, 안내 팝업과 잠금화면 가독성을 높였습니다.",
  },
  {
    version: "v4.1.0",
    date: "2026.12.01",
    type: "major",
    tag: "디자인 개편",
    title: "미니멀 라인 아이콘 & 감성 디자인 리뉴얼",
    desc: "깔끔한 선 아이콘, 마루부리 글꼴, 반투명 하단 탭바, 표지형 로그인·잠금화면으로 새 단장했습니다.",
  },
  {
    version: "v4.0.2",
    date: "2026.12.01",
    type: "patch",
    tag: "알림·댓글",
    title: "댓글 오류 수정 & 잠금화면 알림 보호",
    desc: "댓글 수정·입력창 오류와 중복 알림을 해결하고, 미활동 시 잠금화면 알림 내용을 자동으로 숨깁니다.",
  },
  {
    version: "v4.0.1",
    date: "2026.11.30",
    type: "patch",
    tag: "편의 개선",
    title: "알림 '모두 읽음' 개선 & 지난 일정 접기",
    desc: "안 읽은 알림 수가 정확히 초기화되도록 고치고, 지난 일정 접기와 상단 빠른 일정 추가를 넣었습니다.",
  },
  {
    version: "v4.0.0",
    date: "2026.11.26",
    type: "major",
    tag: "대규모 개편",
    title: "일기 수정 · 임시저장 · 사진 확대 · 다크 모드",
    desc: "작성 중 자동 임시저장, 일기·댓글 수정, 사진 크게 보기, 다크 모드, 모바일 하단 탭바를 도입했습니다.",
  },
  {
    version: "v3.9.0",
    date: "2026.10.23",
    type: "major",
    tag: "성능·보안",
    title: "달력 속도 향상 및 보안 강화",
    desc: "달력과 기념일 목록이 더 빠르게 열리도록 최적화하고, 입력 데이터 보안을 한층 강화했습니다.",
  },
  {
    version: "v3.8.5",
    date: "2026.10.23",
    type: "patch",
    tag: "모바일 개선",
    title: "아이폰 화면 확대 방지 & 디데이 창 정리",
    desc: "아이폰 입력창 터치 시 화면이 확대되던 현상을 막고, 디데이 관리 창의 글씨와 닫기 버튼을 정돈했습니다.",
  },
  {
    version: "v3.8.3",
    date: "2026.10.23",
    type: "feature",
    tag: "디데이",
    title: "디데이 가까운 순 정렬 & 100일 안내",
    desc: "대표 기념일을 맨 위에 고정하고 가까운 일정순 정렬, '오늘' 강조 표시, 다음 기념일 안내를 추가했습니다.",
  },
  {
    version: "v3.8.0",
    date: "2026.10.22",
    type: "major",
    tag: "모바일 UX",
    title: "탭 스와이프 · 당겨서 새로고침 · 사진 최대 5장",
    desc: "좌우 스와이프 탭 전환, 당겨서 새로고침, 감성 글꼴, 최대 5장 사진 슬라이드, 오프라인 저장을 지원합니다.",
  },
  {
    version: "v3.7.0",
    date: "2026.10.13",
    type: "major",
    tag: "문답·달력",
    title: "지난 문답 보관함 개편 & 달력 빠른 일정 추가",
    desc: "지난 문답을 최신순으로 보기 쉽게 정리하고, 달력 날짜 터치 일정 추가와 디데이 배지 간소화를 적용했습니다.",
  },
  {
    version: "v3.6.0",
    date: "2026.10.12",
    type: "major",
    tag: "새 기능",
    title: "원클릭 '콕 찌르기' 추가",
    desc: "일기·문답을 재촉하거나 생각날 때 가볍게 신호를 보내는 콕 찌르기와 화면 흔들림·맞찌르기를 추가했습니다.",
  },
  {
    version: "v3.5.0",
    date: "2026.10.11",
    type: "major",
    tag: "새 기능",
    title: "오늘의 질문(블라인드 문답) 오픈",
    desc: "둘 다 답변해야 서로의 글이 열리는 블라인드 문답, 기념일 특별 질문, 문답 전용 댓글을 새로 열었습니다.",
  },
  {
    version: "v3.4.0",
    date: "2026.09.09",
    type: "major",
    tag: "새 기능",
    title: "월간 레포트 & 50일·100일 기념일 자동 계산",
    desc: "한 달 기록을 카드 뉴스로 돌아보는 월간 레포트와 50일·100일·매년 기념일 자동 계산 기능을 추가했습니다.",
  },
  {
    version: "v3.2.0",
    date: "2026.08.27",
    type: "major",
    tag: "피드 개편",
    title: "시간순 통합 피드 & 스마트 더보기",
    desc: "서로의 일기를 한눈에 보는 시간순 통합 피드와 6개씩 끊어 보는 더보기, 아이폰 탭 전환 안정화를 적용했습니다.",
  },
  {
    version: "v3.1.0",
    date: "2026.08.27",
    type: "major",
    tag: "로그인·푸시",
    title: "자체 푸시 알림 전환 & 아이폰 로그인 안정화",
    desc: "푸시 알림을 더 빠르고 안정적인 자체 방식으로 교체하고, 아이폰 홈 화면 앱 로그인 끊김을 해결했습니다.",
  },
  {
    version: "v2.6.0",
    date: "2026.08.25",
    type: "major",
    tag: "디데이·달력",
    title: "다중 기념일·생일·여행 일정 & 아이콘 선택",
    desc: "기념일·매년 반복 생일·여행 일정을 여러 개 등록해 달력에 표시하고, 12가지 일정 아이콘을 고를 수 있습니다.",
  },
  {
    version: "v2.5.0",
    date: "2026.08.25",
    type: "major",
    tag: "새 기능",
    title: "달력 · 검색 · 사진 첨부 · 하트 공감 · 보안 강화",
    desc: "월간 달력, 검색·필터, 사진 비율 유지 첨부, 하트 공감, 로고 홈 이동과 2차 암호 보안 강화를 추가했습니다.",
  },
  {
    version: "v2.3.0",
    date: "2026.08.25",
    type: "feature",
    tag: "알림·보안",
    title: "스마트폰 푸시 알림 · 알림 센터 · 2차 암호",
    desc: "잠금화면 푸시 알림, 알림 터치 시 해당 글 자동 이동, 구글 자동 로그인과 2차 암호 잠금을 도입했습니다.",
  },
  {
    version: "v2.2.0",
    date: "2026.08.23",
    type: "feature",
    tag: "새 기능",
    title: "상단 공지사항 · 닉네임 변경 · 댓글/답글",
    desc: "둘만의 공지사항 배너, 실시간 닉네임 변경, 일기별 댓글·답글 작성과 수정·삭제 기능을 추가했습니다.",
  },
  {
    version: "v2.0.0",
    date: "2026.08.22",
    type: "major",
    tag: "새 기능",
    title: "그림판 · 오늘의 기분 · 핑크 테마",
    desc: "손그림 그림판(실행취소 지원), 오늘의 기분 이모지 선택, 핑크 테마를 적용했습니다.",
  },
  {
    version: "v1.0.0",
    date: "2026.08.22",
    type: "release",
    tag: "최초 오픈",
    title: "류이어리 교환 일기장 오픈 🎉",
    desc: "구글 로그인으로 안전하게 주고받는 둘만의 실시간 교환 일기장이 시작되었습니다.",
  },
];

const changelogBtn = document.getElementById("changelog-btn");
const changelogModal = document.getElementById("changelog-modal");
const changelogCloseBtn = document.getElementById("changelog-close-btn");
const changelogList = document.getElementById("changelog-list");

/**
 * 업데이트 내역 목록 렌더링
 */
function renderChangelogList() {
  if (!changelogList) return;
  changelogList.innerHTML = "";

  for (const item of CHANGELOG_DATA) {
    const li = document.createElement("li");
    li.className = `changelog-item ${item.type}`;

    li.innerHTML = `
      <div class="changelog-header-row">
        <span class="changelog-version">${item.version}</span>
        <span class="changelog-tag ${item.type}">${item.tag}</span>
        <span class="changelog-date">${item.date}</span>
      </div>
      <h4 class="changelog-item-title">${item.title}</h4>
      <p class="changelog-item-desc">${item.desc}</p>
    `;

    changelogList.appendChild(li);
  }
}

/**
 * 업데이트 내역 모듈 초기화
 */
export function initChangelog() {
  renderChangelogList();

  if (changelogBtn && changelogModal) {
    changelogBtn.addEventListener("click", () => {
      renderChangelogList();
      openModal(changelogModal);
    });
  }

  if (changelogCloseBtn && changelogModal) {
    changelogCloseBtn.addEventListener("click", () => {
      closeModal(changelogModal);
    });
  }
}
