import type { FirebaseApp } from "firebase/app";
import { collection, doc, getFirestore, type Timestamp } from "firebase/firestore/lite";

export const churchPath = "churches/saenuree3";

export interface ChurchSettings {
  name: string;
  schemaVersion: 1;
  timeZone: "Asia/Seoul";
  currency: "KRW";
}

export interface WorkspacePreferences {
  home: "home" | "office" | "members" | "erp" | "approvals";
  updatedAt: Timestamp;
}

// Constructing a reference does not read data or assume a Django session is a Firebase UID.
export function hostCollections(app: FirebaseApp) {
  if (app.options.projectId !== "saenuree3") throw new Error("잘못된 Firestore 프로젝트입니다.");
  const church = doc(getFirestore(app), churchPath);
  return {
    church,
    users: collection(church, "users"),
    preferences: collection(church, "preferences"),
    departments: collection(church, "departments"),
    members: collection(church, "members"),
    documents: collection(church, "documents"),
    budgets: collection(church, "budgets"),
    expenses: collection(church, "expenses"),
  };
}
