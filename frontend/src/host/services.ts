import { initializeHostFirebase } from "./firebase";
import { hostCollections } from "./firestore";

const app = initializeHostFirebase({
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
});

export const firestore = app ? hostCollections(app) : null;
