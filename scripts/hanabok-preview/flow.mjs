import { chromium } from "../../backups/hb-preview/office/node_modules/playwright/index.mjs";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => console.error(error.message));
  page.on("dialog", dialog => dialog.accept());
  const open = product => page.goto("http://127.0.0.1:4176/?product=" + product);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  await open("erp");
  for (const amount of ["100000", "200000"]) {
    await click("지급 확인");
    await page.locator('input[type="number"]').fill(amount);
    await click("실제 지급 확인");
    await page.getByText(amount === "100000" ? "부분 지급" : "대기 중인 지급 건이 없습니다.").first().waitFor();
  }
  console.log("ERP OK");
  await open("members");
  await click("연결 신청");
  await page.getByText(/신청.*대기|신청.*접수/).first().waitFor();
  await page.getByRole("button", {name:"새로고침"}).last().click();
  await page.getByPlaceholder("예: 42").fill("42");
  await click("연결 승인");
  await page.getByPlaceholder(/거주 중인 주소/).fill("테스트로 11");
  await click("개인 주소 저장");
  await page.getByText(/개인 주소가 저장/).waitFor();
  console.log("Members OK");
  await open("office");
  await page.getByText("새 워드 문서").first().click();
  await page.locator("input:visible").first().fill("시험 문서");
  await click("생성");
  await page.getByText("편집기 준비 완료").first().waitFor({timeout: 20000});
  console.log("Office OK");
} finally { await browser.close(); }


