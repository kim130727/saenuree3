import { initializeApp } from "firebase/app";
import { browserSessionPersistence, connectAuthEmulator, initializeAuth } from "firebase/auth";
import { initializeHostFirebase } from "./firebase";
import { hostCollections } from "./firestore";

const demo = import.meta.env.VITE_FIREBASE_AUTH_EMULATOR === "true";
function configure() {
  if (demo) {
    if (!import.meta.env.DEV || !["127.0.0.1", "localhost"].includes(location.hostname)) return null;
    return initializeApp({ projectId: "demo-saenuree3", apiKey: "demo-only", appId: "demo-web" });
  }
  return initializeHostFirebase({
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  });
}

function services() {
  try {
    const app = configure();
    if (!app) return null;
    const auth = initializeAuth(app, { persistence: browserSessionPersistence });
    if (demo) connectAuthEmulator(auth, "http://127.0.0.1:19099", { disableWarnings: true });
    return { auth, firestore: demo ? null : hostCollections(app) };
  } catch {
    console.warn("Firebase 설정을 확인하세요. 공개 홈페이지는 계속 이용할 수 있습니다.");
    return null;
  }
}

const host = services();
export const auth = host?.auth ?? null;
export const firestore = host?.firestore ?? null;
