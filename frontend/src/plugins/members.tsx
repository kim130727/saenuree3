import { createHostMembersWorkspacePort, MembersWorkspace } from "@hanabok/members";
import "@hanabok/members/styles.css";
import { apiRequest, getCsrfToken } from "../api/client";
import type { MeResponse } from "../types/workspace";

const api = createHostMembersWorkspacePort(apiRequest, { getCsrfToken });
// Omit optional capabilities until the host provides the corresponding endpoints.
delete api.listOrgTree;
delete api.createOrgNode;
delete api.renameOrgNode;
delete api.deleteOrgNode;
delete api.assignMembersToOrgNode;
delete api.listAbundantLife;
delete api.upsertAbundantLife;

// The product filters its organization tree locally and does not render pagination.
const fetchPage = api.listMembers;
api.listMembers = async (params = {}) => {
  if (params.page || params.page_size) return fetchPage(params);
  const first = await fetchPage({ ...params, page_size: 100 });
  for (let page = 2; page <= Math.ceil(first.pagination.total / 100); page++) {
    const next = await fetchPage({ ...params, page, page_size: 100 });
    first.members.push(...next.members);
  }
  return first;
};

export default function Members({ me }: { me: MeResponse }) {
  if (!me.user) return null;
  return <MembersWorkspace api={api} host={{ church: me.church, user: me.user }}
    roleLabels={me.user.roles} />;
}
