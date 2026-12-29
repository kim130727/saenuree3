import { useState, type ChangeEvent } from "react";
import { ArrowLeft, CheckCircle2, ExternalLink, FileJson, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import hostProducts from "../../../products.json";
import {
  compareProductStates,
  parseDeploymentRecord,
  shortHash,
  type DeploymentRecord,
  type HostProductsManifest,
  type ProductSyncBadge,
} from "./updateStatus";

const REPO_URL = "https://github.com/kim130727/saenuree3";

const BADGE_STYLES: Record<ProductSyncBadge, string> = {
  DEPLOYED_CURRENT: "bg-emerald-100 text-emerald-900 border-emerald-200",
  CANDIDATE_PENDING_DEPLOY: "bg-amber-100 text-amber-900 border-amber-200",
  APPROVAL_PENDING: "bg-sky-100 text-sky-900 border-sky-200",
  DEPLOY_FAILED: "bg-rose-100 text-rose-900 border-rose-200",
  ROLLED_BACK: "bg-indigo-100 text-indigo-900 border-indigo-200",
  UNVERIFIED_DEPLOY: "bg-slate-100 text-slate-700 border-slate-200",
};

interface Props {
  userEmail: string | null;
}

export function AdminUpdateStatusView({ userEmail }: Props) {
  const manifest = hostProducts as HostProductsManifest;
  const [record, setRecord] = useState<DeploymentRecord | null>(null);
  const [recordError, setRecordError] = useState("");
  const [recordFileName, setRecordFileName] = useState("");

  const rows = compareProductStates(manifest, record);
  const erpMembersAligned = manifest["approval-erp"].members === manifest.members.version;

  async function handleRecordUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setRecordError("");
    try {
      const text = await file.text();
      const parsed = parseDeploymentRecord(text);
      setRecord(parsed);
      setRecordFileName(file.name);
    } catch (err) {
      setRecord(null);
      setRecordFileName("");
      setRecordError(err instanceof Error ? err.message : "배포 기록을 읽지 못했습니다.");
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <a
              href="#"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              홈으로
            </a>
            <div>
              <h1 className="text-lg font-bold text-slate-900">하나복 업데이트 현황</h1>
              <p className="text-xs text-slate-500">
                main 병합 조합(`products.json`)과 운영 배포 기록(`deploy-record.json`)을 읽기 전용으로 대조합니다.
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-500">
            {userEmail ? `로그인 계정: ${userEmail}` : "읽기 전용 공개 현황 (토큰 미보유)"}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">호스트 기준 규격</div>
            <div className="mt-1 flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldCheck className="h-5 w-5 text-emerald-700" />
              API 계약 v1 · 패키지 고정
            </div>
            <p className="mt-1 text-xs text-slate-600">
              ERP·교적 호환 버전:{" "}
              <span className={erpMembersAligned ? "font-semibold text-emerald-800" : "font-semibold text-rose-700"}>
                {manifest["approval-erp"].members} / {manifest.members.version} ({erpMembersAligned ? "일치" : "불일치"})
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">운영 배포 기록 상태</div>
            <div className="mt-1 text-base font-bold text-slate-900">
              {record ? `${record.status} (${record.environment})` : "아직 불러오지 않음"}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {record
                ? `${record.recordedAt} · 커밋 ${shortHash(record.hostCommit)}`
                : "GitHub Actions의 deploy-record.json 아티팩트를 선택해 대조할 수 있습니다."}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">관리자 승인·검증 경로</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <a
                href={`${REPO_URL}/actions/workflows/hanabok-sync.yml`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                동기화 실행
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`${REPO_URL}/actions/workflows/hanabok-deploy.yml`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                승인 배포
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`${REPO_URL}/pulls?q=is%3Apr+is%3Aopen+head%3Aautomation%2Fhanabok-packages`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                후보 PR
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">제품별 설치·배포 조합</h2>
              <p className="text-xs text-slate-500">
                main 병합 버전과 운영 배포 기록의 버전·커밋·SHA-256을 구분해 표시합니다.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
              <FileJson className="h-4 w-4 text-emerald-800" />
              {recordFileName ? `기록 교체 (${recordFileName})` : "배포 기록 JSON 불러오기"}
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleRecordUpload}
                className="sr-only"
              />
            </label>
          </div>

          {recordError && (
            <div role="alert" className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {recordError}
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">제품</th>
                  <th className="py-2.5 pr-4 font-semibold">main 병합 버전</th>
                  <th className="py-2.5 pr-4 font-semibold">운영 배포 버전</th>
                  <th className="py-2.5 pr-4 font-semibold">소스 커밋 / 해시 (main)</th>
                  <th className="py-2.5 font-semibold">상태</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900">{row.label}</div>
                      <div className="text-xs text-slate-500">{row.packageName}</div>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-800">
                      v{row.mergedVersion}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-700">
                      {row.deployedVersion ? `v${row.deployedVersion}` : "-"}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                      <div>commit {shortHash(row.mergedCommit, 12)}</div>
                      <div>sha256 {shortHash(row.mergedSha256, 16)}…</div>
                    </td>
                    <td className="py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${BADGE_STYLES[row.badge]}`}
                      >
                        {row.badgeLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {record && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">불러온 배포 기록 상세</h2>
            <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-slate-500">배포 ID / 승인 실행자</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900">
                  {record.deploymentId} · {record.actor}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-slate-500">호스트 커밋 / 직전 커밋</dt>
                <dd className="mt-1 font-mono text-slate-900">
                  {shortHash(record.hostCommit)} / {shortHash(record.previousCommit)}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-slate-500">사유</dt>
                <dd className="mt-1 text-slate-900">{record.reason}</dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-slate-500">계약 해시 (contracts/v1)</dt>
                <dd className="mt-1 font-mono text-slate-900">{shortHash(record.contractHash, 24)}…</dd>
              </div>
            </dl>
            {record.runUrl && (
              <div className="mt-3">
                <a
                  href={record.runUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
                >
                  GitHub Actions 실행 로그 열기
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </section>
        )}

        <footer className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
          이 화면은 브라우저로 GitHub 토큰을 전달하지 않으며 성도·재정·결재 데이터와 완전히 격리되어 있습니다.
          실제 배포 승인과 롤백 실행은 권한이 있는 관리자가 GitHub 보호 환경(`production`)에서 직접 진행합니다.
        </footer>
      </main>
    </div>
  );
}
