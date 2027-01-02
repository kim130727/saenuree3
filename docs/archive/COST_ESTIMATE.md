# 비용 추정 및 무료/저비용 운영 계획 (`COST_ESTIMATE.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 초기 저비용 구성 (월 추가 비용 \$0 목표)
| 구성 요소 | 선택 기술 | 예상 월 비용 | 무료 한도 초과 시 고려사항 |
|---|---|---|---|
| 백엔드 서버 | 기존 `eapproval` EC2 / Django | 기존 유지 (\$0 추가) | 트래픽 증가 시 인스턴스 스펙 업그레이드 |
| 데이터베이스 | 기존 PostgreSQL (또는 Supabase Free 500MB) | \$0 | Supabase Free 500MB 초과 시 Pro (\$25/월) — 승인 필요 |
| 프론트엔드 호스팅 | Django 정적 서빙 또는 Cloudflare Pages Free | \$0 | Cloudflare Pages 무제한 대역폭(무료) |
| 파일 저장소 | Google Drive (개인/교회 계정) | \$0 ~ 기존 Workspace | 무료 15GB 초과 시 Google One 또는 Google Workspace for Nonprofits(비영리 무료 신청 검토) |
| 한글/오피스 편집 | `@rhwp/editor` WASM + 브라우저 기반 편집기 | \$0 | 서버사이드 ONLYOFFICE 도입 시 별도 서버(4GB+ RAM) 비용 발생 |
| AI 기능 (Phase 8) | 선택적 비활성화 기본 / 공식 API | 사용량 종량제 | 사용자 승인 없이 유료 API 활성화 금지 |

## 2. 유료 기능 활성화 정책
- 유료 결제 등록이 필요한 서비스(ONLYOFFICE Enterprise, Univer Pro, Supabase Pro, 유료 AI API 등)는 사용자 명시적 승인 없이 절대 활성화하지 않는다.
