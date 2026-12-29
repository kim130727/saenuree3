# 공개 홈페이지의 정적 Worker

루트와 frontend의 Wrangler 설정은 같은 frontend/worker/static.mjs를 사용한다. frontend/dist만 제공한다. 사용자 인증은 웹 앱이 Firebase Authentication에 직접 연결한다. 기존 업무 API는 410을 반환한다. 로그인과 회원가입 주소는 각각 /#login과 /#signup으로 이동한다. [빌드 환경 설정](HANABOK_FIRESTORE.md)을 확인한다.

배포 전에 main 자동 배포와 기존 호스팅의 Git 연결 상태를 확인한다. 공개 홈페이지에 포함하면 안 되는 보존 자료는 backend/media 및 기존 이미지다. 운영 전환은 별도 승인 후 진행한다. 로컬 코드 변경만으로 기존 원격 서비스가 종료되지는 않는다.
