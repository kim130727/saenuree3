import { useMemo } from "react";
import { MembersWorkspace } from "@hanabok/members";
import "@hanabok/members/styles.css";
import type { HostWorkspacePorts } from "./ports";
import { createHostMembersWorkspacePortFromFirestore } from "./productAdapters";

interface Props {
  userEmail: string | null;
  displayName: string;
  churchName: string;
  ports: HostWorkspacePorts;
}

export default function HostMembersPanel({ userEmail, displayName, churchName, ports }: Props) {
  const api = useMemo(() => createHostMembersWorkspacePortFromFirestore(ports), [ports]);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <MembersWorkspace
        api={api}
        host={{
          church: { id: 1, name: churchName, slug: "saenuree3" },
          user: {
            id: 1,
            display_name: displayName || userEmail || "승인 사용자",
          },
        }}
      />
    </div>
  );
}
