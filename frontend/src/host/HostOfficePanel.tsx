import { useMemo, useState } from "react";
import { HanabokOfficeWorkspace } from "@hanabok/office";
import "@hanabok/office/styles.css";
import { createLocalOfficeWorkspacePort } from "./productAdapters";

interface Props {
  uid: string;
  userEmail: string | null;
  displayName: string;
  churchName: string;
}

export default function HostOfficePanel({ uid, userEmail, displayName, churchName }: Props) {
  const [notice, setNotice] = useState("");
  const { api, templatesApi } = useMemo(
    () =>
      createLocalOfficeWorkspacePort({
        uid,
        email: userEmail ?? "",
        displayName,
      }),
    [uid, userEmail, displayName],
  );

  return (
    <div className="space-y-3">
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="font-semibold text-amber-900 underline"
          >
            닫기
          </button>
        </div>
      )}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <HanabokOfficeWorkspace
          api={api}
          templatesApi={templatesApi}
          host={{
            church: { id: 1, name: churchName, slug: "saenuree3" },
            user: {
              id: 1,
              display_name: displayName || userEmail || "승인 사용자",
            },
          }}
          departments={[]}
          onSubmitApproval={() => {
            setNotice("전자결재 상신은 신뢰된 서버 연결 후 활성화됩니다. 편집한 문서는 사본 다운로드로 저장해 주세요.");
          }}
        />
      </div>
    </div>
  );
}
