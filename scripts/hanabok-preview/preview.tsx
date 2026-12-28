import { createRoot } from "react-dom/client";
import { useState } from "react";
import { createMembersDemo, createPaymentsDemo } from "../../contracts/v1/demo";
import revisions from "./revisions.json";
import "./preview.css";

const labels = { office: "오피스", erp: "ERP 지급", members: "교적 연결" };
const query = new URLSearchParams(location.search).get("product");
const product = query === "office" || query === "members" ? query : "erp";

async function loadProduct() {
  if (product === "office") {
    const [{ HanabokOfficeWorkspace }, { createMockOfficeInstance, DEMO_DEPARTMENTS, DEMO_USERS }] =
      await Promise.all([
        import("@hanabok/office"),
        import("../../../office/demo/adapters/mockOfficeWorkspace"),
        import("@hanabok/office/styles.css"),
      ]);
    const api = createMockOfficeInstance().getPort("editor");
    const user = DEMO_USERS.editor;
    return <HanabokOfficeWorkspace fullScreen api={api} templatesApi={api}
      departments={DEMO_DEPARTMENTS} host={{
        church: { id: 0, name: "가상 교회", slug: "demo" },
        user: { id: user.id, display_name: user.display_name },
      }} />;
  }
  if (product === "members") {
    const [{ MyMemberPanel, LinkReviewPanel }] = await Promise.all([
      import("@hanabok/members"), import("@hanabok/members/styles.css"),
    ]);
    const demo = createMembersDemo();
    function MemberTrial() {
      const [revision, refresh] = useState(0);
      return <>
        <p>연결 신청 후 심사 목록을 새로고침하세요. 가상 교인 번호 42로 승인하면 주소를 수정할 수 있습니다.</p>
        <MyMemberPanel key={revision} api={demo.mine} />
        <LinkReviewPanel api={demo.review} candidates={[demo.inspectAsManager()]}
          onDecided={() => refresh(n => n + 1)} />
      </>;
    }
    return <MemberTrial />;
  }
  const [{ PaymentQueue }] = await Promise.all([
    import("@hanabok/erp"), import("@hanabok/erp/style.css"),
  ]);
  return <>
    <p>교육 자료 구입비 30만 원 중 10만 원을 지급하고, 남은 20만 원을 지급해 보세요.</p>
    <PaymentQueue api={createPaymentsDemo()} />
  </>;
}

const root = createRoot(document.getElementById("root")!);
function render(content: React.ReactNode) {
  root.render(<div className="trial">
    <nav aria-label="테스트 제품">
      <strong>하나복 테스트</strong>
      {Object.entries(labels).map(([key, name]) =>
        <a key={key} href={"?product=" + key} aria-current={key === product ? "page" : undefined}>{name}</a>)}
      <a href={"http://127.0.0.1:" + ({office:4177,erp:4178,members:4179})[product]} target="_blank" rel="noreferrer">전체 데모 ↗</a><small>{revisions[product].commit.slice(0, 7)} · 가상 데이터 · 화면 전환 및 새로고침 시 초기화</small>
    </nav>
    <div className={product === "office" ? "trial-office" : "trial-content"}>{content}</div>
  </div>);
}
render("불러오는 중…");
loadProduct().then(render).catch(error => render(<p role="alert">{String(error)}</p>));

