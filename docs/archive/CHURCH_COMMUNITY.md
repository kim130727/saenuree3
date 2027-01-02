# Hanabok Community — 성도 참여 및 공동체 서비스 (`CHURCH_COMMUNITY.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 주요 기능
- 전자주보 열람, 설교 영상, 교회 행사/봉사/교육 신청, 온라인 모임 참여, 내 신청 내역 조회, 개인 문서 저장.
- **Hanabok Forms 재사용**: 행사 신청서(`event-application`), 봉사 신청서(`volunteer-application`), 교육 신청서(`education-application`)는 기존 `DocumentTemplate` + `DocumentSubmission` 동적 입력폼을 재사용하여 중복 모델을 방지한다.

## 2. 개인정보 및 민감정보 보호
- 개인적인 기도 제목 및 목회 상담 내용은 공개 게시물과 완전히 분리하며, 권한 없는 사용자 및 외부 AI 전송 대상에서 차단한다.
