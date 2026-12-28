import { getApps, initializeApp, type FirebaseOptions } from "firebase/app";

// The host owns the sole web app. No product gets credentials or a database client.
export function initializeHostFirebase(options: FirebaseOptions) {
  const { projectId, appId, apiKey } = options;
  if (!projectId && !appId && !apiKey && !options.authDomain) return null;
  if (projectId !== "saenuree3" || !appId || !apiKey) {
    throw new Error("새누리3교회 Firebase 웹 앱 설정을 확인하세요.");
  }
  const existing = getApps().find(app => app.name === "[DEFAULT]");
  if (existing && (existing.options.projectId !== projectId || existing.options.appId !== appId)) {
    throw new Error("다른 Firebase 앱이 이미 연결되어 있습니다.");
  }
  return existing ?? initializeApp(options);
}
