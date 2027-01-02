# 새누리3교회 공개 홈페이지 기술 문서

[저장소 안내](../README.md) · [향후 개발](../todo/README.md)

[시작 화면](../frontend/src/main.tsx)은 ChurchHome을 렌더링한다. [정적 Worker](../frontend/worker/static.mjs)와 공개 콘텐츠가 이 리포의 배포 범위다. 업무 포털은 hanabok-os에서 관리한다. 이전 패키지 조립 및 Django 운영 절차는 현재 배포에 적용하지 않는다.

## 설계와 검증

- [Hanabok Design — 새누리3교회 화면 디자인](CHURCH_DESIGN.md)
- [공개 홈페이지의 정적 Worker](CLOUDFLARE_DEPLOY.md)
- [아키텍처 결정 기록 (`DECISIONS.md` — ADR)](DECISIONS.md)
- [새누리3교회 공통 Firestore](HANABOK_FIRESTORE.md)
- [하나복 버전 관리와 통합 검증](HANABOK_VERSION_POLICY.md)
- [오픈소스 참조 저장소 분석 및 관리 문서](OPEN_SOURCE_REFERENCES.md)
- [공개 콘텐츠 및 개인정보 보호 정책](PUBLIC_CONTENT_POLICY.md)

## [이전 설계와 이관 자료](archive/README.md)

초기 통합 플랫폼을 기준으로 작성한 기록이다. 당시 완료 표기와 배포 경로는 현재 제품의 동작을 보장하지 않는다.
