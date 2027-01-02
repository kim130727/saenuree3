# 통합 알림 시스템 (`NOTIFICATION_SYSTEM.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 알림 유형
- `BULLETIN_PUBLISHED`: 신규 전자주보 발행
- `NOTICE`: 교회 공지사항
- `EVENT`: 행사 시작/신청 안내
- `MEETING`: 온라인 회의 시작 안내
- `APPROVAL`: 결재 요청·완료·반려
- `APPLICATION`: 사역/교육 신청 결과

## 2. 채널 및 수신 동의
- **1차 구현**: 앱 내부 알림(`Notification` 모델 + 상단 알림 센터 + 읽음 처리) 및 사용자별 수신 동의 설정(`NotificationPreference`: 인앱/PWA Push/이메일).
- **PWA Web Push (향후 확장)**: `web-push` (MIT) 및 VAPID 키 설정 후 활성화. iOS Safari 16.4+는 홈 화면에 추가된 PWA에서만 Web Push를 지원하므로 안내 문구를 제공한다.
- 초기에는 경량 동기/Django 기반 알림 생성을 우선하며, 대량 푸시 발송이 필요해질 때 `celery` + `django-celery-beat` 도입을 검토한다.
