export type ProductKey = "office" | "approval-erp" | "members";

export interface HostProductEntry {
  name: string;
  version: string;
  repository: string;
  source: string;
  api: string;
  sha256: string;
  commit: string;
  package: string;
  members?: string;
}

export type HostProductsManifest = Record<ProductKey, HostProductEntry>;

export type DeploymentStatus = "PENDING" | "DEPLOYED" | "DEPLOY_FAILED" | "ROLLED_BACK";

export interface DeployedProductEntry {
  package: string;
  version: string;
  commit: string;
  sha256: string;
  api: string;
  members?: string;
}

export interface DeploymentRecord {
  schemaVersion: 1;
  deploymentId: string;
  status: DeploymentStatus;
  environment: "production" | "staging" | "rehearsal";
  recordedAt: string;
  hostCommit: string;
  previousCommit: string | null;
  actor: string;
  reason: string;
  target: "cloudflare-workers";
  contractHash: string;
  files: {
    productsJsonSha256: string;
    packageJsonSha256: string;
    packageLockSha256: string;
  };
  products: Record<ProductKey, DeployedProductEntry>;
  runUrl: string | null;
  rollbackOf: string | null;
}

export type ProductSyncBadge =
  | "DEPLOYED_CURRENT"
  | "CANDIDATE_PENDING_DEPLOY"
  | "APPROVAL_PENDING"
  | "DEPLOY_FAILED"
  | "ROLLED_BACK"
  | "UNVERIFIED_DEPLOY";

export interface ProductComparisonRow {
  key: ProductKey;
  label: string;
  packageName: string;
  repository: string;
  mergedVersion: string;
  mergedCommit: string;
  mergedSha256: string;
  deployedVersion: string | null;
  deployedCommit: string | null;
  deployedSha256: string | null;
  badge: ProductSyncBadge;
  badgeLabel: string;
}

const PRODUCT_KEYS: readonly ProductKey[] = ["office", "approval-erp", "members"];
const COMMIT_RE = /^[a-f0-9]{40}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const SEMVER_RE = /^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$/;
const STATUSES = new Set<DeploymentStatus>(["PENDING", "DEPLOYED", "DEPLOY_FAILED", "ROLLED_BACK"]);
const ENVIRONMENTS = new Set(["production", "staging", "rehearsal"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function parseDeploymentRecord(rawJson: string): DeploymentRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("올바른 JSON 형식의 배포 기록 파일이 아닙니다.");
  }
  assert(isRecord(parsed), "배포 기록은 JSON 객체여야 합니다.");
  assert(parsed.schemaVersion === 1, "지원하지 않는 배포 기록 스키마 버전입니다.");
  assert(typeof parsed.deploymentId === "string" && parsed.deploymentId.length > 0, "deploymentId가 비어 있습니다.");
  assert(typeof parsed.status === "string" && STATUSES.has(parsed.status as DeploymentStatus), "알 수 없는 배포 상태입니다.");
  assert(typeof parsed.environment === "string" && ENVIRONMENTS.has(parsed.environment), "알 수 없는 배포 환경입니다.");
  assert(typeof parsed.recordedAt === "string" && parsed.recordedAt.length > 0, "recordedAt이 비어 있습니다.");
  assert(typeof parsed.hostCommit === "string" && COMMIT_RE.test(parsed.hostCommit), "hostCommit 형식이 올바르지 않습니다.");
  assert(
    parsed.previousCommit === null || (typeof parsed.previousCommit === "string" && COMMIT_RE.test(parsed.previousCommit)),
    "previousCommit 형식이 올바르지 않습니다.",
  );
  assert(typeof parsed.actor === "string" && parsed.actor.length > 0, "actor가 비어 있습니다.");
  assert(typeof parsed.reason === "string" && parsed.reason.length > 0, "reason이 비어 있습니다.");
  assert(parsed.target === "cloudflare-workers", "지원하지 않는 배포 대상입니다.");
  assert(typeof parsed.contractHash === "string" && SHA256_RE.test(parsed.contractHash), "contractHash 형식이 올바르지 않습니다.");
  assert(isRecord(parsed.files), "files 해시 정보가 누락되었습니다.");
  for (const field of ["productsJsonSha256", "packageJsonSha256", "packageLockSha256"]) {
    const val = parsed.files[field];
    assert(typeof val === "string" && SHA256_RE.test(val), `${field} 해시 형식이 올바르지 않습니다.`);
  }
  assert(isRecord(parsed.products), "products 정보가 누락되었습니다.");
  for (const key of PRODUCT_KEYS) {
    const item = parsed.products[key];
    assert(isRecord(item), `${key} 제품 항목이 누락되었습니다.`);
    assert(typeof item.package === "string" && item.package.startsWith("@hanabok/"), `${key} 패키지명이 올바르지 않습니다.`);
    assert(typeof item.version === "string" && SEMVER_RE.test(item.version), `${key} 버전 형식이 올바르지 않습니다.`);
    assert(typeof item.commit === "string" && COMMIT_RE.test(item.commit), `${key} 커밋 형식이 올바르지 않습니다.`);
    assert(typeof item.sha256 === "string" && SHA256_RE.test(item.sha256), `${key} 해시 형식이 올바르지 않습니다.`);
    assert(item.api === "v1", `${key} API 계약 버전이 v1이 아닙니다.`);
  }
  const erp = parsed.products["approval-erp"] as Record<string, unknown>;
  const members = parsed.products.members as Record<string, unknown>;
  assert(erp.members === members.version, "approval-erp.members 호환 버전이 members.version과 일치하지 않습니다.");
  assert(
    parsed.runUrl === null || (typeof parsed.runUrl === "string" && parsed.runUrl.startsWith("https://")),
    "runUrl은 https 주소 또는 null이어야 합니다.",
  );
  assert(
    parsed.rollbackOf === null || (typeof parsed.rollbackOf === "string" && parsed.rollbackOf.length > 0),
    "rollbackOf 형식이 올바르지 않습니다.",
  );
  return parsed as unknown as DeploymentRecord;
}

export function compareProductStates(
  merged: HostProductsManifest,
  deployed: DeploymentRecord | null,
): ProductComparisonRow[] {
  return PRODUCT_KEYS.map((key) => {
    const m = merged[key];
    const d = deployed?.products[key] ?? null;
    const exactMatch =
      d !== null &&
      d.version === m.version &&
      d.commit.toLowerCase() === m.commit.toLowerCase() &&
      d.sha256.toLowerCase() === m.sha256.toLowerCase();

    let badge: ProductSyncBadge;
    let badgeLabel: string;
    if (!deployed || !d) {
      badge = "UNVERIFIED_DEPLOY";
      badgeLabel = "운영 기록 미불러옴";
    } else if (deployed.status === "DEPLOY_FAILED") {
      badge = "DEPLOY_FAILED";
      badgeLabel = "배포 실패 (복구 필요)";
    } else if (deployed.status === "PENDING") {
      badge = "APPROVAL_PENDING";
      badgeLabel = "운영 승인 대기";
    } else if (deployed.status === "ROLLED_BACK") {
      badge = "ROLLED_BACK";
      badgeLabel = "복구 완료";
    } else if (exactMatch) {
      badge = "DEPLOYED_CURRENT";
      badgeLabel = "최신 배포 완료";
    } else {
      badge = "CANDIDATE_PENDING_DEPLOY";
      badgeLabel = "main 병합됨 · 미배포";
    }

    return {
      key,
      label: m.name,
      packageName: m.package,
      repository: m.repository,
      mergedVersion: m.version,
      mergedCommit: m.commit,
      mergedSha256: m.sha256.toLowerCase(),
      deployedVersion: d?.version ?? null,
      deployedCommit: d?.commit ?? null,
      deployedSha256: d?.sha256.toLowerCase() ?? null,
      badge,
      badgeLabel,
    };
  });
}

export function shortHash(value: string | null, length = 12): string {
  if (!value) return "-";
  return value.slice(0, length);
}
