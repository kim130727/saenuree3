import { createHostOfficeAdapter, HanabokOfficeWorkspace } from "@hanabok/office";
import "@hanabok/office/styles.css";
import { getCsrfToken } from "../api/client";
import type { MeResponse, OfficeDocumentItem } from "../types/workspace";

const api = createHostOfficeAdapter({ getCsrfToken });

export default function Office({ me, onSubmitApproval }: {
  me: MeResponse;
  onSubmitApproval: (doc: OfficeDocumentItem) => void;
}) {
  if (!me.user) return null;
  return <HanabokOfficeWorkspace api={api} templatesApi={api}
    host={{ church: me.church, user: me.user }} departments={me.user.departments}
    onSubmitApproval={onSubmitApproval} />;
}
