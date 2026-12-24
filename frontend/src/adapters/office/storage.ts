import { createContext, useContext } from "react";
import type { workspaceApi } from "../../api/client";

export type OfficeStorageAdapter = Pick<typeof workspaceApi, "getDocumentBytes" | "saveDocumentBytes"> & {
  getOnlyOfficeConfig(id: number): Promise<{ configured: boolean }>;
};

export const OfficeStorage = createContext<OfficeStorageAdapter | null>(null);

export function useOfficeStorage() {
  const storage = useContext(OfficeStorage);
  if (!storage) throw new Error("문서 저장소를 연결해 주세요.");
  return storage;
}
