import { useMemo } from "react";
import { ErpWorkspace } from "@hanabok/erp";
import "@hanabok/erp/style.css";
import type { HostWorkspacePorts } from "./ports";
import { createHostErpApiRequest } from "./productAdapters";

interface Props {
  uid: string;
  ports: HostWorkspacePorts;
}

export default function HostErpPanel({ uid, ports }: Props) {
  const apiRequest = useMemo(() => createHostErpApiRequest(ports, uid), [ports, uid]);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <ErpWorkspace apiRequest={apiRequest} />
    </div>
  );
}
