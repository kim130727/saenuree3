import { Suspense, lazy, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  Cloud,
  CloudOff,
  Download,
  Code2,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderClosed,
  Globe,
  HardDrive,
  Home,
  LayoutTemplate,
  LogOut,
  Menu,
  Music,
  Newspaper,
  Pencil,
  Plus,
  Presentation,
  Search,
  Send,
  Settings,
  Star,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from "lucide-react";
import { workspaceApi } from "./api/client";
import { ApprovalSubmitModal } from "./components/ApprovalSubmitModal";
import { ApprovalBoard } from "./approvals/ApprovalBoard";
import { folders as approvalFolders, isPilot, labels, loadBoard, nameOf } from "./approvals/pilot";
import { BulletinCmsWorkspace } from "./components/BulletinCmsWorkspace";
import { ChurchDataWorkspace } from "./components/ChurchDataWorkspace";
import { LoginView } from "./components/LoginView";
import { MeetingWorkspace } from "./components/MeetingWorkspace";
import { PublicChurchHome } from "./components/PublicChurchHome";
import { TemplatesWorkspace } from "./components/TemplatesWorkspace";
import { WorshipStudioWorkspace } from "./components/WorshipStudioWorkspace";

const DevStudio = lazy(() => import("./devstudio/DevStudio"));
const studioRoute = () => /^\/dev-studio(\/admin)?\/?$/.test(window.location.pathname);

const HwpEditorPanel = lazy(() => import("./components/HwpEditorPanel"));
const SpreadsheetPanel = lazy(() => import("./components/SpreadsheetPanel"));
const PdfPreviewPanel = lazy(() => import("./components/PdfPreviewPanel"));
const DocxEditorPanel = lazy(() => import("./components/DocxEditorPanel"));
const PptxEditorPanel = lazy(() => import("./components/PptxEditorPanel"));
const OnlyOfficePanel = lazy(() => import("./components/OnlyOfficePanel"));
const HtmlMarkdownEditorPanel = lazy(() => import("./components/HtmlMarkdownEditorPanel"));
import type {
  ApprovalSummaryItem,
  DashboardResponse,
  MeResponse,
  OfficeDocumentItem,
  StorageFolderItem,
} from "./types/workspace";

type NavKey =
  | "home"
  | "my-docs"
  | "dept-docs"
  | "hwp"
  | "word"
  | "excel"
  | "ppt"
  | "templates"
  | "approvals"
  | "bulletins"
  | "meetings"
  | "sermons"
  | "worship"
  | "data"
  | "calendar"
  | "members"
  | "settings"
  | "dev-studio";

interface NavItem {
  key: NavKey;
  label: string;
  icon: ReactNode;
  phaseBadge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { key: "home", label: "홈", icon: <Home className="w-5 h-5" /> },
  { key: "my-docs", label: "내 문서", icon: <FolderClosed className="w-5 h-5" /> },
  { key: "dept-docs", label: "부서 문서", icon: <Users className="w-5 h-5" /> },
  { key: "hwp", label: "한글 (HWP/HWPX)", icon: <FileText className="w-5 h-5" /> },
  { key: "word", label: "워드 (DOCX)", icon: <FileCode2 className="w-5 h-5" /> },
  { key: "excel", label: "엑셀 (XLSX)", icon: <FileSpreadsheet className="w-5 h-5" /> },
  { key: "ppt", label: "파워포인트 (PPTX)", icon: <Presentation className="w-5 h-5" /> },
  { key: "templates", label: "문서 템플릿 / 신청", icon: <LayoutTemplate className="w-5 h-5" /> },
  { key: "approvals", label: "전자결재", icon: <CheckSquare className="w-5 h-5" /> },
  { key: "bulletins", label: "전자주보 / 홈페이지", icon: <Newspaper className="w-5 h-5" /> },
  { key: "meetings", label: "화상회의 (웨일온)", icon: <Video className="w-5 h-5" /> },
  { key: "sermons", label: "설교 관리", icon: <BookOpen className="w-5 h-5" /> },
  { key: "worship", label: "예배 준비", icon: <Music className="w-5 h-5" /> },
  { key: "data", label: "사역 데이터", icon: <BarChart3 className="w-5 h-5" /> },
  { key: "calendar", label: "일정", icon: <Calendar className="w-5 h-5" />, phaseBadge: "P8" },
  { key: "members", label: "회원 및 조직", icon: <Users className="w-5 h-5" /> },
  { key: "settings", label: "설정 (로컬 저장소)", icon: <Settings className="w-5 h-5" /> },
  { key: "dev-studio", label: "Church Dev Studio", icon: <Code2 className="w-5 h-5" /> },
];

export function App() {
  const [approvalHash, setApprovalHash] = useState(location.hash);
  const approvalRoute = location.hostname === "saenuree3.kim130727.workers.dev" && location.hash.startsWith("#approvals-");
  const standaloneEditorDocId = (() => {
    try {
      const raw = new URLSearchParams(window.location.search).get("editorDocId");
      if (!raw) return null;
      const parsed = Number(raw);
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  })();

  const [me, setMe] = useState<MeResponse | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [viewMode, setViewMode] = useState<"public" | "login" | "workspace">(
    standaloneEditorDocId || studioRoute() || approvalRoute ? "workspace" : "public"
  );
  const [standaloneLoadError, setStandaloneLoadError] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [activeNav, setActiveNav] = useState<NavKey>(approvalRoute ? "approvals" : studioRoute() ? "dev-studio" : "home");
  useEffect(() => {
    const sync = () => {
      setApprovalHash(location.hash);
      if (location.hash.startsWith("#approvals-") && isPilot()) {
        setActiveNav("approvals");
        setViewMode("workspace");
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    if (activeNav !== "approvals" && location.hash.startsWith("#approvals-") && isPilot()) {
      history.replaceState(null, "", location.pathname + location.search);
      setApprovalHash("");
    }
    if (activeNav === "dev-studio" && !studioRoute()) {
      window.history.replaceState(null, "", "/dev-studio");
    } else if (activeNav !== "dev-studio" && studioRoute()) {
      window.history.replaceState(null, "", "/" + location.hash);
    }
  }, [activeNav]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [approvalUnavailable, setApprovalUnavailable] = useState(false);
  const [documents, setDocuments] = useState<OfficeDocumentItem[]>([]);
  const [approvals, setApprovals] = useState<{
    inbox: ApprovalSummaryItem[];
    my_documents: ApprovalSummaryItem[];
    received: ApprovalSummaryItem[];
    completed: ApprovalSummaryItem[];
    rejected: ApprovalSummaryItem[];
    legacy_links: Record<string, string>;
  } | null>(null);
  const [folders, setFolders] = useState<StorageFolderItem[]>([]);

  // 새 문서 생성 모달 상태
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDocType, setNewDocType] = useState("MD");
  const [newVisibility, setNewVisibility] = useState("PRIVATE");
  const [newContent, setNewContent] = useState("");

  // 파일 업로드 input ref
  const hwpUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [approvalDocTarget, setApprovalDocTarget] = useState<OfficeDocumentItem | null>(null);

  // 멀티 탭 오피스 문서 편집기 상태 (Phase 4 — AI 사이드바 미포함)
  const [openTabs, setOpenTabs] = useState<
    Array<{
      doc: OfficeDocumentItem;
      canEdit: boolean;
      content: string;
      useOnlyOffice?: boolean;
    }>
  >([]);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const openedDoc = openTabs.find((t) => t.doc.id === activeTabId) || null;
  const [saveMessage, setSaveMessage] = useState("");

  // Drive 설정 폼
  const [driveEmail, setDriveEmail] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderIdInput, setFolderIdInput] = useState("");

  const loadSession = async () => {
    setLoadingAuth(true);
    try {
      const data = await workspaceApi.me();
      setMe(data);
    } catch {
      setMe({
        authenticated: false,
        csrf_token: "",
        church: { id: 0, name: "새누리3교회", slug: "saenuree3" },
        user: null,
      });
    } finally {
      setLoadingAuth(false);
    }
  };

  useEffect(() => {
    void loadSession();
  }, []);

  const refreshData = async () => {
    if (!me?.authenticated) return;
    const [dashData, apprData, folderData, notifData] = await Promise.all([
      workspaceApi.dashboard(),
      workspaceApi.approvalsSummary(),
      workspaceApi.listStorageFolders(),
      workspaceApi.listNotifications(),
    ]);
    if (isPilot() && activeNav === "home") {
      try {
        const board = await loadBoard(false);
        setApprovalUnavailable(false);
        const boxes = approvalFolders(board);
        dashData.approvals = {
          inbox_count: boxes.inbox.length, my_docs_count: boxes.mine.length, received_count: boxes.received.length,
          completed_count: boxes.completed.length, rejected_count: boxes.rejected.length,
          pending_items: boxes.inbox.map(d => ({
            id: d.id, title: d.title, status: d.status, status_label: labels[d.status],
            created_by: nameOf(d.author), updated_at: d.updated_at, legacy_url: "#approvals-" + d.id,
          })),
        };
      } catch {
        setApprovalUnavailable(true);
        dashData.approvals = { inbox_count: 0, my_docs_count: 0, received_count: 0, completed_count: 0, rejected_count: 0, pending_items: [] };
      }
    }
    setDashboard(dashData);
    setApprovals(apprData);
    setFolders(folderData.folders);
    setUnreadNotifications(notifData.unread_count);
    setDriveEmail(dashData.storage.google_drive_email || me.user?.email || "");
  };

  const refreshDocuments = async (nav: NavKey, q: string) => {
    if (!me?.authenticated) return;
    const params: { scope?: string; doc_type?: string; q?: string } = {};
    if (nav === "my-docs") params.scope = "mine";
    if (nav === "dept-docs") params.scope = "department";
    if (nav === "hwp") params.doc_type = "HWP,HWPX";
    if (nav === "word") params.doc_type = "DOCX";
    if (nav === "excel") params.doc_type = "XLSX";
    if (nav === "ppt") params.doc_type = "PPTX";
    if (q.trim()) params.q = q.trim();
    const res = await workspaceApi.listDocuments(params);
    setDocuments(res.documents);
  };

  useEffect(() => {
    if (me?.authenticated) {
      void refreshData();
      void refreshDocuments(activeNav, searchQuery);
    }
  }, [me?.authenticated, activeNav]);

  // 새 브라우저 탭(?editorDocId=...)으로 열린 경우 해당 문서를 자동 로드
  useEffect(() => {
    if (!standaloneEditorDocId || !me?.authenticated) return;
    setStandaloneLoadError("");
    void loadDocInline(standaloneEditorDocId).catch((err) => {
      setStandaloneLoadError(err instanceof Error ? err.message : "문서를 불러오지 못했습니다.");
    });
  }, [standaloneEditorDocId, me?.authenticated]);

  // 전용 편집 탭에서 브라우저 탭 제목을 문서 제목으로 동기화
  useEffect(() => {
    if (standaloneEditorDocId && openedDoc) {
      document.title = `${openedDoc.doc.title} — Church Workspace`;
    }
  }, [standaloneEditorDocId, openedDoc?.doc.title]);

  // 다른 브라우저 탭에서 문서를 저장하고 돌아왔을 때 목록 자동 갱신
  useEffect(() => {
    if (standaloneEditorDocId || !me?.authenticated) return;
    const onFocus = () => {
      void refreshData();
      void refreshDocuments(activeNav, searchQuery);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [standaloneEditorDocId, me?.authenticated, activeNav, searchQuery]);

  const handleLogin = async (username: string, password: string) => {
    const res = await workspaceApi.login(username, password);
    setMe(res);
    setViewMode("workspace");
  };

  const handleSignup = async (payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
  }) => {
    const res = await workspaceApi.signup(payload);
    setMe(res);
    setViewMode("workspace");
  };

  const handleLogout = async () => {
    await workspaceApi.logout();
    setMe((prev) => (prev ? { ...prev, authenticated: false, user: null } : null));
    setOpenTabs([]);
    setActiveTabId(null);
    setViewMode("public");
  };

  const openCreateModalForType = (docType?: string) => {
    if (docType && ["HWPX", "DOCX", "XLSX", "PPTX", "HTML", "MD", "TXT"].includes(docType)) {
      setNewDocType(docType);
    } else if (docType === "HWP") {
      setNewDocType("HWPX");
    }
    setCreateOpen(true);
  };

  const handleCreateDoc = async () => {
    if (!newTitle.trim()) return;
    // 팝업 차단 방지를 위해 클릭 이벤트 내에서 새 탭을 먼저 확보
    const preOpenedWin = window.open("", "_blank");
    const deptId =
      newVisibility === "DEPARTMENT" && me?.user?.departments[0]
        ? me.user.departments[0].department_id
        : null;
    try {
      const res = await workspaceApi.createDocument({
        title: newTitle.trim(),
        doc_type: newDocType,
        visibility: newVisibility,
        department_id: deptId,
        content: newContent,
      });
      setCreateOpen(false);
      setNewTitle("");
      setNewContent("");
      await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
      if (["HTML", "MD", "TXT", "HWP", "HWPX", "DOCX", "XLSX", "PPTX", "PDF"].includes(res.document.doc_type)) {
        if (preOpenedWin && !preOpenedWin.closed) {
          preOpenedWin.location.href = `${window.location.origin}/?editorDocId=${res.document.id}`;
        } else if (standaloneEditorDocId) {
          window.location.href = `${window.location.origin}/?editorDocId=${res.document.id}`;
        } else {
          await handleOpenDoc(res.document.id);
        }
      } else {
        preOpenedWin?.close();
      }
    } catch (err) {
      preOpenedWin?.close();
      throw err;
    }
  };

  const handleUploadHwpFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadError("");
    try {
      const res = await workspaceApi.uploadDocument({
        file,
        visibility: "PRIVATE",
      });
      await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
      await handleOpenDoc(res.document.id);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "파일 업로드에 실패했습니다.");
    }
  };

  const updateTab = (
    docId: number,
    updater: (tab: {
      doc: OfficeDocumentItem;
      canEdit: boolean;
      content: string;
      useOnlyOffice?: boolean;
    }) => {
      doc: OfficeDocumentItem;
      canEdit: boolean;
      content: string;
      useOnlyOffice?: boolean;
    },
  ) => {
    setOpenTabs((prev) => prev.map((t) => (t.doc.id === docId ? updater(t) : t)));
  };

  const handleCloseTab = (docId: number) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.doc.id !== docId);
      if (activeTabId === docId) {
        setActiveTabId(next.length > 0 ? next[next.length - 1].doc.id : null);
      }
      return next;
    });
  };

  const loadDocInline = async (docId: number) => {
    setSaveMessage("");
    if (openTabs.some((t) => t.doc.id === docId)) {
      setActiveTabId(docId);
      return;
    }
    const detail = await workspaceApi.getDocument(docId);
    const nextTab = {
      doc: detail.document,
      canEdit: detail.can_edit,
      content: detail.text_content ?? "",
    };
    setOpenTabs((prev) => (prev.some((t) => t.doc.id === docId) ? prev : [...prev, nextTab]));
    setActiveTabId(docId);
  };

  const openEditorInNewBrowserTab = (docId: number): boolean => {
    const url = `${window.location.origin}/?editorDocId=${docId}`;
    const win = window.open(url, "_blank");
    return Boolean(win);
  };

  const handleOpenDoc = async (docId: number) => {
    // 기본 동작: 오피스 문서는 넓은 전체 화면 작업이 가능하도록 새 브라우저 탭으로 연다.
    if (!standaloneEditorDocId) {
      const opened = openEditorInNewBrowserTab(docId);
      if (opened) return;
    }
    // 팝업 차단 등으로 새 탭 열기가 실패하면 현재 화면에 안전하게 폴백
    await loadDocInline(docId);
  };

  const handleSaveDoc = async () => {
    if (!openedDoc) return;
    setSaveMessage("저장 중...");
    try {
      const updated = await workspaceApi.updateDocument(openedDoc.doc.id, {
        content: openedDoc.content,
        expected_etag: openedDoc.doc.remote_etag,
        note: "Workspace 웹 편집 저장",
      });
      updateTab(openedDoc.doc.id, (t) => ({ ...t, doc: updated.document }));
      setSaveMessage(`저장 완료 (v${updated.document.version})`);
      await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : "저장 실패");
    }
  };

  const handleToggleStar = async (doc: OfficeDocumentItem) => {
    await workspaceApi.updateDocument(doc.id, { is_starred: !doc.is_starred });
    await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
  };

  const handleRenameDoc = async (doc: OfficeDocumentItem) => {
    const nextTitle = window.prompt("새 문서 제목을 입력하세요:", doc.title);
    if (nextTitle === null) return;
    const trimmed = nextTitle.trim();
    if (!trimmed || trimmed === doc.title) return;
    try {
      const res = await workspaceApi.updateDocument(doc.id, { title: trimmed });
      updateTab(doc.id, (t) => ({ ...t, doc: res.document }));
      await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "문서 이름 변경에 실패했습니다.");
    }
  };

  const handleDeleteDoc = async (doc: OfficeDocumentItem) => {
    const ok = window.confirm(`"${doc.title}" 문서를 삭제하시겠습니까?\n삭제된 문서는 목록에서 제거됩니다.`);
    if (!ok) return;
    try {
      await workspaceApi.deleteDocument(doc.id);
      handleCloseTab(doc.id);
      if (standaloneEditorDocId && standaloneEditorDocId === doc.id) {
        window.close();
        window.location.href = "/";
        return;
      }
      await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "문서 삭제에 실패했습니다.");
    }
  };

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-lg">
        Church Workspace 불러오는 중...
      </div>
    );
  }

  if (viewMode === "public") {
    return (
      <PublicChurchHome
        isAuthenticated={Boolean(me?.authenticated)}
        onEnterWorkspaceOrLogin={() =>
          setViewMode(me?.authenticated ? "workspace" : "login")
        }
      />
    );
  }

  if (!me?.authenticated || !me.user || viewMode === "login") {
    return (
      <LoginView
        churchName={me?.church.name || "새누리3교회"}
        onLogin={handleLogin}
        onSignup={handleSignup}
        onBackToHome={() => setViewMode("public")}
      />
    );
  }

  const renderEditorPanel = (openedDoc: typeof openTabs[number], fullScreen = false) => {
    const handleEditorClose = () => {
      if (standaloneEditorDocId) {
        window.close();
        // 스크립트로 열리지 않은 탭이라 window.close()가 무시될 경우 워크스페이스 홈으로 이동
        window.location.href = "/";
        return;
      }
      handleCloseTab(openedDoc.doc.id);
    };
    const fallbackClass = fullScreen
      ? "flex-1 min-h-0 w-full bg-white flex items-center justify-center text-sm text-slate-600"
      : "bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-600";

    return (
      <>
        {(openedDoc.doc.doc_type === "HWP" || openedDoc.doc.doc_type === "HWPX") && (
          <Suspense
            fallback={
              <div className={fallbackClass}>
                한글 웹 에디터(@rhwp/editor) 청크를 불러오는 중...
              </div>
            }
          >
            <HwpEditorPanel
              key={openedDoc.doc.id}
              document={openedDoc.doc}
              canEdit={openedDoc.canEdit}
              fullScreen={fullScreen}
              onUpdated={(updated) => {
                updateTab(openedDoc.doc.id, (t) => ({ ...t, doc: updated }));
                void refreshData();
                void refreshDocuments(activeNav, searchQuery);
              }}
              onSubmitApproval={() => setApprovalDocTarget(openedDoc.doc)}
              onCreateNew={() => openCreateModalForType(openedDoc.doc.doc_type)}
              onRename={() => void handleRenameDoc(openedDoc.doc)}
              onDelete={() => void handleDeleteDoc(openedDoc.doc)}
              onClose={handleEditorClose}
            />
          </Suspense>
        )}

        {openedDoc.useOnlyOffice && (
          <Suspense
            fallback={
              <div className={fallbackClass}>
                ONLYOFFICE 어댑터를 불러오는 중...
              </div>
            }
          >
            <OnlyOfficePanel
              key={openedDoc.doc.id}
              document={openedDoc.doc}
              fullScreen={fullScreen}
              onClose={handleEditorClose}
            />
          </Suspense>
        )}

        {!openedDoc.useOnlyOffice && openedDoc.doc.doc_type === "DOCX" && (
          <Suspense
            fallback={
              <div className={fallbackClass}>
                워드(@betteroffice/docx-react) WASM 편집기를 불러오는 중...
              </div>
            }
          >
            <DocxEditorPanel
              key={openedDoc.doc.id}
              document={openedDoc.doc}
              canEdit={openedDoc.canEdit}
              fullScreen={fullScreen}
              onUpdated={(updated) => {
                updateTab(openedDoc.doc.id, (t) => ({ ...t, doc: updated }));
                void refreshData();
                void refreshDocuments(activeNav, searchQuery);
              }}
              onSwitchOnlyOffice={() =>
                updateTab(openedDoc.doc.id, (t) => ({ ...t, useOnlyOffice: true }))
              }
              onSubmitApproval={() => setApprovalDocTarget(openedDoc.doc)}
              onCreateNew={() => openCreateModalForType("DOCX")}
              onRename={() => void handleRenameDoc(openedDoc.doc)}
              onDelete={() => void handleDeleteDoc(openedDoc.doc)}
              onClose={handleEditorClose}
            />
          </Suspense>
        )}

        {!openedDoc.useOnlyOffice && openedDoc.doc.doc_type === "PPTX" && (
          <Suspense
            fallback={
              <div className={fallbackClass}>
                파워포인트(@betteroffice/pptx-react) WASM 편집기를 불러오는 중...
              </div>
            }
          >
            <PptxEditorPanel
              key={openedDoc.doc.id}
              document={openedDoc.doc}
              canEdit={openedDoc.canEdit}
              fullScreen={fullScreen}
              onUpdated={(updated) => {
                updateTab(openedDoc.doc.id, (t) => ({ ...t, doc: updated }));
                void refreshData();
                void refreshDocuments(activeNav, searchQuery);
              }}
              onSwitchOnlyOffice={() =>
                updateTab(openedDoc.doc.id, (t) => ({ ...t, useOnlyOffice: true }))
              }
              onSubmitApproval={() => setApprovalDocTarget(openedDoc.doc)}
              onCreateNew={() => openCreateModalForType("PPTX")}
              onRename={() => void handleRenameDoc(openedDoc.doc)}
              onDelete={() => void handleDeleteDoc(openedDoc.doc)}
              onClose={handleEditorClose}
            />
          </Suspense>
        )}

        {!openedDoc.useOnlyOffice && openedDoc.doc.doc_type === "XLSX" && (
          <Suspense
            fallback={
              <div className={fallbackClass}>
                엑셀(@betteroffice/xlsx-react) WASM 편집기를 불러오는 중...
              </div>
            }
          >
            <SpreadsheetPanel
              key={openedDoc.doc.id}
              document={openedDoc.doc}
              canEdit={openedDoc.canEdit}
              fullScreen={fullScreen}
              onUpdated={(updated) => {
                updateTab(openedDoc.doc.id, (t) => ({ ...t, doc: updated }));
                void refreshData();
                void refreshDocuments(activeNav, searchQuery);
              }}
              onSubmitApproval={() => setApprovalDocTarget(openedDoc.doc)}
              onCreateNew={() => openCreateModalForType("XLSX")}
              onRename={() => void handleRenameDoc(openedDoc.doc)}
              onDelete={() => void handleDeleteDoc(openedDoc.doc)}
              onClose={handleEditorClose}
            />
          </Suspense>
        )}

        {openedDoc.doc.doc_type === "PDF" && (
          <Suspense
            fallback={
              <div className={fallbackClass}>
                PDF 뷰어를 불러오는 중...
              </div>
            }
          >
            <PdfPreviewPanel
              key={openedDoc.doc.id}
              document={openedDoc.doc}
              fullScreen={fullScreen}
              onClose={handleEditorClose}
            />
          </Suspense>
        )}

        {!openedDoc.useOnlyOffice &&
          ["HTML", "MD", "TXT"].includes(openedDoc.doc.doc_type) && (
            <Suspense
              fallback={
                <div className={fallbackClass}>
                  HTML / Markdown 시각적 편집기를 불러오는 중...
                </div>
              }
            >
              <HtmlMarkdownEditorPanel
                key={openedDoc.doc.id}
                document={openedDoc.doc}
                content={openedDoc.content}
                canEdit={openedDoc.canEdit}
                fullScreen={fullScreen}
                saveMessage={saveMessage}
                onChange={(nextContent) =>
                  updateTab(openedDoc.doc.id, (t) => ({ ...t, content: nextContent }))
                }
                onSave={handleSaveDoc}
                onSubmitApproval={() => setApprovalDocTarget(openedDoc.doc)}
                onRename={() => void handleRenameDoc(openedDoc.doc)}
                onDelete={() => void handleDeleteDoc(openedDoc.doc)}
                onClose={handleEditorClose}
              />
            </Suspense>
          )}

        {!openedDoc.useOnlyOffice &&
          !["HWP", "HWPX", "DOCX", "PPTX", "XLSX", "PDF", "HTML", "MD", "TXT"].includes(
            openedDoc.doc.doc_type
          ) && (
            <section className="bg-white rounded-2xl border-2 border-indigo-200 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">{openedDoc.doc.title}</h2>
                  <p className="text-xs text-slate-500">
                    {openedDoc.doc.doc_type} · v{openedDoc.doc.version}
                  </p>
                </div>
                <button
                  onClick={handleEditorClose}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
                이 형식(<strong>{openedDoc.doc.doc_type}</strong>)의 브라우저 내장 편집기는 추후 확장 어댑터로
                연결됩니다.
              </div>
            </section>
          )}
      </>
    );
  };

  const renderCreateDocModal = () => {
    if (!createOpen) return null;
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">새 문서 만들기</h2>
            <button onClick={() => setCreateOpen(false)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">문서 제목</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="예: 2026년 청년부 수련회 계획서"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">문서 형식</label>
                <select
                  value={newDocType}
                  onChange={(e) => setNewDocType(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="HWPX">한글 (.hwpx)</option>
                  <option value="DOCX">워드 (.docx)</option>
                  <option value="XLSX">엑셀 (.xlsx)</option>
                  <option value="PPTX">파워포인트 (.pptx)</option>
                  <option value="MD">Markdown (.md)</option>
                  <option value="HTML">전자주보 / 홈페이지 HTML (.html)</option>
                  <option value="TXT">텍스트 (.txt)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">공개 범위</label>
                <select
                  value={newVisibility}
                  onChange={(e) => setNewVisibility(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="PRIVATE">개인 문서</option>
                  <option value="DEPARTMENT" disabled={!me.user?.departments.length}>
                    부서 문서
                  </option>
                  <option value="OFFICIAL">공식 문서</option>
                </select>
              </div>
            </div>
            {(newDocType === "MD" || newDocType === "TXT" || newDocType === "HTML") && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">초기 내용</label>
                <textarea
                  rows={4}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="문서 초안을 입력하세요..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => void handleCreateDoc()}
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 cursor-pointer"
            >
              생성
            </button>
          </div>
        </div>
      </div>
    );
  };

  // 새 브라우저 탭 전용 전체 화면 오피스 작업 모드 (?editorDocId=...)
  if (standaloneEditorDocId) {
    return (
      <div className="h-dvh w-screen overflow-hidden bg-white text-slate-900 flex flex-col">
        <header className="h-9 bg-slate-50 border-b border-slate-200 px-3 flex items-center justify-between gap-3 shrink-0 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-indigo-700 text-xs shrink-0">Church Office</span>
            <span className="text-slate-300">|</span>
            <span className="text-xs font-semibold text-slate-800 truncate">
              {openedDoc ? openedDoc.doc.title : "문서 불러오는 중..."}
            </span>
            {openedDoc?.canEdit && (
              <button
                type="button"
                onClick={() => void handleRenameDoc(openedDoc.doc)}
                className="p-1 rounded text-slate-400 hover:text-indigo-700 hover:bg-slate-200/70 cursor-pointer shrink-0"
                title="문서 이름 변경"
              >
                <Pencil className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openCreateModalForType(openedDoc?.doc.doc_type)}
              className="px-2 py-0.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              title="새 오피스 문서 생성"
            >
              <Plus className="w-3 h-3" />
              새 파일
            </button>
            {openedDoc?.canEdit && (
              <button
                type="button"
                onClick={() => void handleDeleteDoc(openedDoc.doc)}
                className="px-2 py-0.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="현재 문서 삭제"
              >
                <Trash2 className="w-3 h-3" />
                삭제
              </button>
            )}
            <span className="hidden md:inline text-[11px] text-slate-500 ml-1">
              {me.user.display_name} ({me.church.name})
            </span>
            <a
              href="/"
              className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700"
            >
              워크스페이스 홈
            </a>
            <button
              type="button"
              onClick={() => {
                window.close();
                window.location.href = "/";
              }}
              className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
            >
              탭 닫기
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
          {standaloneLoadError ? (
            <div className="flex-1 flex items-center justify-center p-6 bg-slate-50">
              <div className="max-w-lg w-full bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
                <div className="text-rose-700 font-semibold text-sm">{standaloneLoadError}</div>
                <a
                  href="/"
                  className="inline-block px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                >
                  워크스페이스로 돌아가기
                </a>
              </div>
            </div>
          ) : openedDoc ? (
            renderEditorPanel(openedDoc, true)
          ) : (
            <div className="flex-1 flex items-center justify-center p-6 bg-slate-50">
              <div className="max-w-lg w-full bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
                문서를 새 작업 탭으로 불러오는 중...
              </div>
            </div>
          )}
        </main>

        {renderCreateDocModal()}

        {approvalDocTarget && (
          <ApprovalSubmitModal
            targetType="document"
            targetId={approvalDocTarget.id}
            defaultTitle={approvalDocTarget.title}
            onSubmitted={async () => {
              await refreshData();
            }}
            onClose={() => setApprovalDocTarget(null)}
          />
        )}
      </div>
    );
  }

  const isDriveConnected = dashboard?.storage.google_drive_status === "CONNECTED";

  return (
    <div className="workspace min-h-screen flex bg-slate-50 text-slate-900">
      {/* 좌측 사이드바 (데스크톱 고정 / 모바일 드로어) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 transform transition-transform lg:sticky top-0 h-dvh shrink-0 lg:translate-x-0 flex flex-col ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full invisible lg:visible"
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-100">
          <button aria-label="교회 홈페이지" onClick={() => setViewMode("public")} className="church-wordmark" />
          <button
            className="lg:hidden p-1.5 text-slate-500"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="메뉴 닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3">
          <button
            onClick={() => {
              setCreateOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center justify-center gap-2 shadow-xs cursor-pointer"
          >
            <Plus className="w-5 h-5" />새 문서 만들기
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-6 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setActiveNav(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  {item.label}
                </span>
                {item.phaseBadge && (
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                    {item.phaseBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* 메인 영역 */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* 상단 바 */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              className="lg:hidden p-2 rounded-lg hover:bg-slate-100"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="메뉴 열기"
            >
              <Menu className="w-5 h-5" />
            </button>
            <form
              className="relative flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                setActiveNav("my-docs");
                void refreshDocuments("my-docs", searchQuery);
              }}
            >
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="문서 제목 검색..."
                className="w-full pl-10 pr-4 py-2 rounded-lg bg-slate-100 focus:bg-white border border-transparent focus:border-indigo-400 focus:outline-none text-sm"
              />
            </form>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setViewMode("public")}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              title="공개 교회 홈페이지 및 전자주보 보기"
            >
              <Globe className="w-3.5 h-3.5 text-indigo-600" />
              공개 홈페이지
            </button>

            <button
              onClick={async () => {
                if (unreadNotifications > 0) {
                  await workspaceApi.markNotificationsRead();
                  setUnreadNotifications(0);
                }
              }}
              className="relative p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              title="알림"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveNav("settings")}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer bg-emerald-50 text-emerald-700 border-emerald-200"
            >
              {isDriveConnected ? <Cloud className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
              {isDriveConnected ? "Google Drive 연결됨" : "로컬 저장소 (기본)"}
            </button>

            <div className="text-right hidden md:block">
              <div className="text-sm font-semibold text-slate-800">{me.user.display_name}</div>
              <div className="text-xs text-slate-500">{me.user.roles.join(" · ")}</div>
            </div>

            <button
              onClick={handleLogout}
              className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
              title="로그아웃"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* 본문 컨텐츠 (모바일 하단 탭 공간 확보) */}
        <main className="flex-1 p-4 lg:p-8 pb-24 lg:pb-8 max-w-6xl w-full mx-auto space-y-6">
          {/* 홈 대시보드 */}
          {activeNav === "home" && dashboard && (
            <>
              <section className="workspace-banner">
                <p className="flex items-center gap-2 text-sm"><Calendar size={16} />
                  {new Date().toLocaleDateString("ko-KR", { dateStyle: "full" })}
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold my-2">안녕하세요, <span className="inline-block max-w-full">{me.user.display_name}님</span></h1>
                <p>{me.church.name} 사역 대시보드</p>
              </section>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                  icon={<Send size={19} />}
                  label="결재 대기 문서"
                  value={dashboard.approvals.inbox_count}
                  accent="text-indigo-600"
                  onClick={() => setActiveNav("approvals")}
                />
                <StatCard
                  icon={<FileText size={19} />}
                  label="내 문서"
                  value={dashboard.document_counts.mine}
                  accent="text-slate-900"
                  onClick={() => setActiveNav("my-docs")}
                />
                <StatCard
                  icon={<FolderClosed size={19} />}
                  label="부서 문서"
                  value={dashboard.document_counts.department}
                  accent="text-emerald-700"
                  onClick={() => setActiveNav("dept-docs")}
                />
                <StatCard
                  icon={<CheckSquare size={19} />}
                  label="완료된 결재"
                  value={dashboard.approvals.completed_count}
                  accent="text-sky-700"
                  onClick={() => setActiveNav("approvals")}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* 최근 문서 */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-bold text-lg text-slate-900">최근 문서</h2>
                    <button
                      onClick={() => setActiveNav("my-docs")}
                      className="text-sm text-indigo-600 hover:underline cursor-pointer"
                    >
                      전체 보기
                    </button>
                  </div>
                  {dashboard.recent_documents.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">
                      아직 생성된 문서가 없습니다.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {dashboard.recent_documents.map((doc) => (
                        <li key={doc.id} className="py-3 flex items-center justify-between gap-3">
                          <button
                            onClick={() => void handleOpenDoc(doc.id)}
                            className="text-left flex-1 min-w-0 hover:text-indigo-600 cursor-pointer"
                          >
                            <div className="font-medium truncate">{doc.title}</div>
                            <div className="text-xs text-slate-500">
                              {doc.doc_type} · {doc.visibility_label} · v{doc.version}
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleOpenDoc(doc.id)}
                              className="px-2 py-1 rounded bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-xs font-medium cursor-pointer"
                              title="편집기 열기"
                            >
                              편집
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRenameDoc(doc)}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 cursor-pointer"
                              title="이름 변경"
                              aria-label="이름 변경"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStar(doc)}
                              className="p-1.5 text-slate-400 hover:text-amber-500 cursor-pointer"
                              aria-label="즐겨찾기"
                            >
                              <Star
                                className={`w-4 h-4 ${doc.is_starred ? "fill-amber-400 text-amber-400" : ""}`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDoc(doc)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="삭제"
                              aria-label="문서 삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* 기존 eapproval 결재 대기 문서 */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-bold text-lg text-slate-900">결재 대기 문서 (전자결재)</h2>
                    <a
                      href={isPilot() ? "#approvals-new" : "/approvals/new/"}
                      className="text-sm text-indigo-600 hover:underline inline-flex items-center gap-1"
                    >
                      새 결재 기안 <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  {approvalUnavailable ? (
                    <p role="alert" className="text-sm text-red-700">결재함을 불러오지 못했습니다. 전자결재에서 새로고침하세요.</p>
                  ) : dashboard.approvals.pending_items.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">
                      현재 처리 대기 중인 결재 문서가 없습니다.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {dashboard.approvals.pending_items.map((item) => (
                        <li key={item.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-medium truncate">{item.title}</div>
                            <div className="text-xs text-slate-500">
                              기안자: {item.created_by} · {item.status_label}
                            </div>
                          </div>
                          <a
                            href={item.legacy_url || `/approvals/${item.id}/`}
                            className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
                          >
                            결재 처리
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}

          {/* 문서 목록 (내 문서 / 부서 문서 / 오피스 유형별) */}
          {["my-docs", "dept-docs", "hwp", "word", "excel", "ppt"].includes(activeNav) && (
            <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">
                    {NAV_ITEMS.find((n) => n.key === activeNav)?.label}
                  </h1>
                  {activeNav === "hwp" && (
                    <p className="text-sm text-slate-600 mt-1">
                      HWP·HWPX 문서를 편집하거나 PDF로 저장하세요.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={hwpUploadInputRef}
                    type="file"
                    accept=".hwp,.hwpx,.xlsx,.pdf,.docx,.pptx,.html,.md,.txt"
                    onChange={(e) => void handleUploadHwpFile(e)}
                    className="hidden"
                  />
                  {["hwp", "word", "excel", "ppt", "my-docs"].includes(activeNav) && (
                    <button
                      onClick={() => hwpUploadInputRef.current?.click()}
                      className="px-3.5 py-2 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      파일 업로드
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (activeNav === "hwp") setNewDocType("HWPX");
                      else if (activeNav === "word") setNewDocType("DOCX");
                      else if (activeNav === "excel") setNewDocType("XLSX");
                      else if (activeNav === "ppt") setNewDocType("PPTX");
                      setCreateOpen(true);
                    }}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />새 문서
                  </button>
                </div>
              </div>
              {uploadError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                  {uploadError}
                </div>
              )}

              {documents.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-sm">
                  표시할 문서가 없습니다.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="documents w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 pr-4">제목</th>
                        <th className="py-2.5 px-3">형식</th>
                        <th className="py-2.5 px-3">공개 범위</th>
                        <th className="py-2.5 px-3">버전</th>
                        <th className="py-2.5 pl-3 text-right">작업</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {documents.map((doc) => (
                        <tr key={doc.id} className="hover:bg-slate-50">
                          <td className="py-3 pr-4 font-medium break-all">
                            <button
                              onClick={() => void handleOpenDoc(doc.id)}
                              className="hover:text-indigo-600 text-left cursor-pointer"
                            >
                              {doc.title}
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-semibold">
                              {doc.doc_type}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {doc.visibility_label}
                            {doc.department ? ` (${doc.department.name})` : ""}
                          </td>
                          <td className="py-3 px-3 text-slate-500">v{doc.version}</td>
                          <td className="py-3 pl-3 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void handleOpenDoc(doc.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 text-xs font-semibold cursor-pointer"
                              title="편집기에서 열기"
                            >
                              편집
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRenameDoc(doc)}
                              className="inline-flex p-1.5 text-slate-500 hover:text-indigo-600 cursor-pointer"
                              title="이름 변경"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setApprovalDocTarget(doc)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold cursor-pointer"
                              title="전자결재 상신"
                            >
                              <Send className="w-3.5 h-3.5" />
                              상신
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStar(doc)}
                              className="inline-flex p-1.5 text-slate-400 hover:text-amber-500 cursor-pointer"
                              title="즐겨찾기"
                            >
                              <Star
                                className={`w-4 h-4 ${doc.is_starred ? "fill-amber-400 text-amber-400" : ""}`}
                              />
                            </button>
                            <a
                              href={`/api/v1/documents/${doc.id}/download/`}
                              className="inline-flex p-1.5 text-slate-500 hover:text-indigo-600"
                              title="다운로드"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDoc(doc)}
                              className="inline-flex p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="문서 삭제"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* 전자결재 통합 화면 (기존 eapproval 연동) */}
          {activeNav === "approvals" && isPilot() && <ApprovalBoard hash={approvalHash} />}
          {activeNav === "approvals" && !isPilot() && approvals && (
            <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold">전자결재</h1>
                  <p className="text-sm text-slate-500 mt-1">
                    결재 순서와 문서별 처리 상태를 확인하세요.
                  </p>
                </div>
                <div className="flex gap-2">
                  <a
                    href={approvals.legacy_links.new_document}
                    className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
                  >
                    새 결재 상신
                  </a>
                  <a
                    href={approvals.legacy_links.docs}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
                  >
                    전체 문서 보기
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <ApprovalListCard
                  title={`결재 대기 (${approvals.inbox.length})`}
                  items={approvals.inbox}
                  showActions
                  onAction={async (approvalId, action) => {
                    const comment =
                      action === "reject"
                        ? window.prompt("반려 사유를 입력하세요:") || "반려 처리"
                        : "승인";
                    await workspaceApi.actOnApproval(approvalId, action, comment);
                    await refreshData();
                  }}
                />
                <ApprovalListCard
                  title={`내 기안 문서 (${approvals.my_documents.length})`}
                  items={approvals.my_documents}
                />
                <ApprovalListCard
                  title={`수신/열람 (${approvals.received.length})`}
                  items={approvals.received}
                />
                <ApprovalListCard
                  title={`완료 / 반려 (${approvals.completed.length + approvals.rejected.length})`}
                  items={[...approvals.completed, ...approvals.rejected].slice(0, 10)}
                />
              </div>
            </section>
          )}

          {/* 회원 및 조직 */}
          {activeNav === "members" && (
            <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">회원 및 조직</h1>
                <a href="/accounts/profiles/" className="text-sm text-indigo-600 hover:underline">
                  기존 회원/교육 관리 화면 →
                </a>
              </div>
              <div className="text-sm text-slate-600">
                현재 로그인 계정: <strong>{me.user.display_name}</strong> ({me.user.username}) · 권한:{" "}
                <strong>{me.user.roles.join(", ")}</strong>
              </div>
              <div className="pt-2">
                <h2 className="font-semibold text-sm text-slate-700 mb-2">내 소속 부서</h2>
                {me.user.departments.length === 0 ? (
                  <p className="text-sm text-slate-500">배정된 부서가 없습니다. Django 관리자에서 부서를 배정할 수 있습니다.</p>
                ) : (
                  <ul className="space-y-2">
                    {me.user.departments.map((d) => (
                      <li
                        key={d.department_id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-sm"
                      >
                        <span className="font-medium">{d.department__name}</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                          {d.role}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* 설정 (Church Drive 연결 및 기본 폴더 지정) */}
          {activeNav === "settings" && (
            <div className="space-y-6">
              <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-5 h-5 text-indigo-600" />
                  <h1 className="text-xl font-bold">Church Drive 및 저장소 설정</h1>
                </div>
                <p className="text-sm text-slate-600">
                  최소 권한 스코프(<code>drive.file</code>) 원칙에 따라 개인 계정과 교회 공식 저장소를 분리 관리합니다.
                  {!dashboard?.storage.google_drive_oauth_configured && (
                    <span className="block mt-1 text-amber-700">
                      현재 로컬 개발 환경에서는 Google OAuth 환경변수가 미설정되어 있어 로컬 테스트 스토리지 어댑터로 안전하게 동작합니다.
                    </span>
                  )}
                </p>

                <div className="flex flex-wrap items-end gap-3 pt-2">
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Google 계정 이메일
                    </label>
                    <input
                      type="email"
                      value={driveEmail}
                      onChange={(e) => setDriveEmail(e.target.value)}
                      placeholder="pastor@church.org"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <button
                    onClick={async () => {
                      await workspaceApi.connectStorage({
                        action: isDriveConnected ? "disconnect" : "connect",
                        provider: "google_drive",
                        account_email: driveEmail,
                      });
                      await refreshData();
                    }}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                      isDriveConnected
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : "bg-indigo-600 text-white hover:bg-indigo-700"
                    }`}
                  >
                    {isDriveConnected ? "Google Drive 연결 해제" : "Google Drive 연결 등록"}
                  </button>
                </div>
              </section>

              <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h2 className="font-bold text-lg">기본 저장 폴더 관리</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder="폴더명 (예: 설교 원고함)"
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <input
                    type="text"
                    value={folderIdInput}
                    onChange={(e) => setFolderIdInput(e.target.value)}
                    placeholder="폴더 ID (예: sermons_default)"
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <button
                    onClick={async () => {
                      if (!folderName.trim() || !folderIdInput.trim()) return;
                      await workspaceApi.createStorageFolder({
                        name: folderName.trim(),
                        external_folder_id: folderIdInput.trim(),
                        purpose: "PERSONAL_DEFAULT",
                        provider: isDriveConnected ? "google_drive" : "local",
                      });
                      setFolderName("");
                      setFolderIdInput("");
                      await refreshData();
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    기본 폴더 등록
                  </button>
                </div>

                {folders.length > 0 && (
                  <ul className="divide-y divide-slate-100 pt-2">
                    {folders.map((f) => (
                      <li key={f.id} className="py-2.5 flex items-center justify-between text-sm">
                        <div>
                          <span className="font-medium">{f.name}</span>{" "}
                          <span className="text-xs text-slate-500">({f.folder_path})</span>
                        </div>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {f.purpose_label} · {f.provider}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* 문서 템플릿 (Phase 3 — Church Forms) */}
          {activeNav === "templates" && (
            <TemplatesWorkspace
              departments={me.user.departments}
              onOpenOfficeDocument={async (docId) => {
                await handleOpenDoc(docId);
              }}
            />
          )}

          {/* 전자주보 / 홈페이지 CMS (v1.1) */}
          {activeNav === "bulletins" && (
            <BulletinCmsWorkspace
              onOpenPublicHome={() => setViewMode("public")}
              onOpenHtmlDesigner={async ({ title, public_html }) => {
                const res = await workspaceApi.createDocument({
                  title,
                  doc_type: "HTML",
                  visibility: "OFFICIAL",
                  content: public_html,
                });
                await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
                await handleOpenDoc(res.document.id);
              }}
            />
          )}

          {/* 화상회의 — 네이버 웨일온 (v1.1) */}
          {activeNav === "meetings" && (
            <MeetingWorkspace
              departments={me.user.departments}
              onGoToMinutesTemplate={() => setActiveNav("templates")}
            />
          )}

          {/* Worship Studio (Phase 6 — 설교 관리 / 예배 준비) */}
          {(activeNav === "sermons" || activeNav === "worship") && (
            <WorshipStudioWorkspace mode={activeNav} churchName={me.church.name} />
          )}

          {/* Church Data (Phase 7 — 사역 데이터 통계 및 연간 보고서) */}
          {activeNav === "data" && <ChurchDataWorkspace churchName={me.church.name} />}

          {activeNav === "dev-studio" && (
            <Suspense fallback={<p>Church Dev Studio 불러오는 중…</p>}>
              <DevStudio userId={me.user.id} />
            </Suspense>
          )}

          {/* 예정 모듈 안내 */}
          {activeNav === "calendar" && (
            <section className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <h1 className="text-xl font-bold text-slate-900">
                {NAV_ITEMS.find((n) => n.key === activeNav)?.label}
              </h1>
              <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
                이 모듈은 <code>docs/ROADMAP.md</code> 계획에 따라 다음 단계에서 순차 구현됩니다.
                현재 Phase 1에서는 통합 인증, 부서 권한, Storage Adapter 기반 문서 관리 및 기존 전자결재 통합이 활성화되어 있습니다.
              </p>
            </section>
          )}

        </main>
      </div>

      {/* 인라인(팝업 차단·파일 업로드 등) 오피스 편집기 전체 화면 오버레이 — 테두리/여백 없이 100% 꽉 차게 표시 */}
      {openedDoc && (
        <div className="fixed inset-0 z-40 h-dvh w-screen overflow-hidden bg-white text-slate-900 flex flex-col">
          <header className="h-9 bg-slate-50 border-b border-slate-200 px-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
              <span className="font-bold text-indigo-700 text-xs shrink-0 mr-1">Church Office</span>
              {openTabs.map((tab) => {
                const isActive = tab.doc.id === activeTabId;
                return (
                  <div
                    key={tab.doc.id}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium shrink-0 border transition-colors ${
                      isActive
                        ? "bg-white border-indigo-300 text-indigo-800 shadow-2xs"
                        : "bg-slate-100 border-transparent text-slate-600 hover:bg-slate-200/70"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTabId(tab.doc.id)}
                      className="inline-flex items-center gap-1 max-w-[180px] cursor-pointer"
                    >
                      <span className="text-[10px] font-bold text-slate-500">{tab.doc.doc_type}</span>
                      <span className="truncate">{tab.doc.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCloseTab(tab.doc.id)}
                      className="p-0.5 rounded hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={`${tab.doc.title} 탭 닫기`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openCreateModalForType(openedDoc.doc.doc_type)}
                className="px-2 py-0.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="새 오피스 문서 생성"
              >
                <Plus className="w-3 h-3" />
                새 파일
              </button>
              {openedDoc.canEdit && (
                <button
                  type="button"
                  onClick={() => void handleRenameDoc(openedDoc.doc)}
                  className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  title="문서 이름 변경"
                >
                  <Pencil className="w-3 h-3" />
                  이름 변경
                </button>
              )}
              {openedDoc.canEdit && (
                <button
                  type="button"
                  onClick={() => void handleDeleteDoc(openedDoc.doc)}
                  className="px-2 py-0.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  title="현재 문서 삭제"
                >
                  <Trash2 className="w-3 h-3" />
                  삭제
                </button>
              )}
              <button
                type="button"
                onClick={() => openEditorInNewBrowserTab(openedDoc.doc.id)}
                className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-medium cursor-pointer"
                title="새 브라우저 탭으로 분리"
              >
                <ExternalLink className="w-3 h-3" />
                새 탭
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenTabs([]);
                  setActiveTabId(null);
                }}
                className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
              >
                닫기
              </button>
            </div>
          </header>

          <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
            {openTabs.map(tab => {
              const active = tab.doc.id === activeTabId;
              // Keep the WASM session and its unsaved edits alive until this tab closes.
              const keepAlive = !tab.useOnlyOffice && ["DOCX", "XLSX", "PPTX"].includes(tab.doc.doc_type);
              if (!active && !keepAlive) return null;
              return (
                <div key={tab.doc.id} hidden={!active}
                  className={active ? "flex flex-col flex-1 min-h-0 w-full" : "hidden"}>
                  {renderEditorPanel(tab, true)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 새 문서 생성 모달 */}
      {renderCreateDocModal()}
      {/* 모바일 하단 빠른 내비게이션 (Phase 9 모바일 UX 최적화) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 py-1.5">
        {(
          [
            { key: "home", label: "홈", icon: <Home className="w-5 h-5" /> },
            { key: "my-docs", label: "문서", icon: <FolderClosed className="w-5 h-5" /> },
            { key: "templates", label: "템플릿", icon: <LayoutTemplate className="w-5 h-5" /> },
            { key: "approvals", label: "결재", icon: <CheckSquare className="w-5 h-5" /> },
            { key: "data", label: "사역", icon: <BarChart3 className="w-5 h-5" /> },
          ] as Array<{ key: NavKey; label: string; icon: ReactNode }>
        ).map((tab) => {
          const active = activeNav === tab.key;
          return (
            <button
              key={tab.key}
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveNav(tab.key)}
              className={`flex flex-col items-center justify-center py-1 text-xs font-medium ${
                active ? "text-indigo-600" : "text-slate-500"
              }`}
            >
              {tab.icon}
              <span className="mt-0.5">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 오피스 문서 결재 상신 모달 */}
      {approvalDocTarget && (
        <ApprovalSubmitModal
          targetType="document"
          targetId={approvalDocTarget.id}
          defaultTitle={approvalDocTarget.title}
          onSubmitted={async () => {
            await Promise.all([refreshData(), refreshDocuments(activeNav, searchQuery)]);
          }}
          onClose={() => setApprovalDocTarget(null)}
        />
      )}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  accent,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  accent: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="stat bg-white rounded-2xl border border-slate-200 p-4 text-left hover:border-indigo-300 transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-2 text-sm font-semibold"><span>{icon}</span>{label}</div>
      <div className={`text-3xl font-bold mt-2 ${accent}`}>{value}</div>
    </button>
  );
}

function ApprovalListCard({
  title,
  items,
  showActions = false,
  onAction,
}: {
  title: string;
  items: ApprovalSummaryItem[];
  showActions?: boolean;
  onAction?: (approvalId: number, action: "approve" | "reject") => Promise<void>;
}) {
  return (
    <div className="approval-list rounded-xl border border-slate-200 p-4">
      <h3 className="font-semibold text-sm text-slate-800 mb-3">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400 py-4 text-center">문서가 없습니다.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="py-2 flex items-center justify-between gap-2 text-sm">
              <a href={item.detail_url || `/approvals/${item.id}/`} className="truncate hover:text-indigo-600">
                {item.title}
              </a>
              <div className="flex items-center gap-1.5 shrink-0">
                {showActions && onAction ? (
                  <>
                    <button
                      onClick={() => void onAction(item.id, "approve")}
                      className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      승인
                    </button>
                    <button
                      onClick={() => void onAction(item.id, "reject")}
                      className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                    >
                      반려
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-slate-500">{item.status_label}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default App;
