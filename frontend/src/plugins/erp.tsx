import { ErpWorkspace } from "@hanabok/erp";
import { apiRequest } from "../api/client";

export { ApprovalListCard } from "@hanabok/erp";

export default function Finance() {
  return <ErpWorkspace apiRequest={apiRequest} />;
}
