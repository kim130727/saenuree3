import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Code2, Globe, Newspaper, Plus, Share2 } from "lucide-react";
import { workspaceApi } from "../api/client";

interface BulletinCmsWorkspaceProps {
  onOpenPublicHome: () => void;
  onOpenHtmlDesigner?: (bulletin: { title: string; public_html: string }) => Promise<void>;
}

export function BulletinCmsWorkspace({
  onOpenPublicHome,
  onOpenHtmlDesigner,
}: BulletinCmsWorkspaceProps) {
  const [bulletins, setBulletins] = useState<
    Awaited<ReturnType<typeof workspaceApi.listBulletins>>["bulletins"]
  >([]);
  const [sections, setSections] = useState<
    Awaited<ReturnType<typeof workspaceApi.listCmsSections>>["sections"]
  >([]);
  const [socialPosts, setSocialPosts] = useState<
    Awaited<ReturnType<typeof workspaceApi.listSocialPosts>>["posts"]
  >([]);
  const [canManage, setCanManage] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // 주보 초안 폼
  const [bDate, setBDate] = useState(new Date().toISOString().slice(0, 10));
  const [bTitle, setBTitle] = useState("");
  const [bSermon, setBSermon] = useState("");
  const [bPreacher, setBPreacher] = useState("");
  const [bScripture, setBScripture] = useState("");
  const [bNews, setBNews] = useState("");

  // SNS 등록 폼
  const [snsProvider, setSnsProvider] = useState("youtube");
  const [snsTitle, setSnsTitle] = useState("");
  const [snsUrl, setSnsUrl] = useState("");

  const loadAll = async () => {
    const [bRes, sRes, pRes] = await Promise.all([
      workspaceApi.listBulletins(),
      workspaceApi.listCmsSections(),
      workspaceApi.listSocialPosts(),
    ]);
    setBulletins(bRes.bulletins);
    setCanManage(bRes.can_manage);
    setSections(sRes.sections);
    setSocialPosts(pRes.posts);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCreateBulletin = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await workspaceApi.createBulletin({
        service_date: bDate,
        service_type: "주일예배",
        title: bTitle,
        sermon_title: bSermon,
        preacher: bPreacher,
        scripture: bScripture,
        announcements: bNews
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((title) => ({ title })),
      });
      setBTitle("");
      setBSermon("");
      setBScripture("");
      setBNews("");
      setMessage("전자주보 초안(DRAFT)이 저장되었습니다. 검토 후 '발행' 버튼을 눌러 공개하세요.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "주보 생성 실패");
    }
  };

  const handleCreateSocial = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await workspaceApi.createSocialPost({
        provider: snsProvider,
        title: snsTitle,
        external_url: snsUrl,
      });
      setSnsTitle("");
      setSnsUrl("");
      setMessage("공식 SNS 콘텐츠가 교회 홈페이지에 연결되었습니다.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "SNS 등록 실패");
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Newspaper className="w-5 h-5 text-indigo-600" />
              Church Bulletin & Home CMS
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              초안(DRAFT) 저장만으로 공개되지 않으며, 명시적 발행(PUBLISHED) 시 공개 홈페이지·전자주보·알림에 반영됩니다.
            </p>
          </div>
          <button
            onClick={onOpenPublicHome}
            className="px-4 py-2 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            공개 홈페이지 / 주보 미리보기
          </button>
        </div>

        {message && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            {message}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {error}
          </div>
        )}

        {canManage && (
          <form onSubmit={handleCreateBulletin} className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <input
              type="date"
              required
              value={bDate}
              onChange={(e) => setBDate(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              value={bTitle}
              onChange={(e) => setBTitle(e.target.value)}
              placeholder="주보 제목 * (예: 2026년 12월 셋째 주일 주보)"
              className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              value={bSermon}
              onChange={(e) => setBSermon(e.target.value)}
              placeholder="설교 제목"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              value={bPreacher}
              onChange={(e) => setBPreacher(e.target.value)}
              placeholder="설교자"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              value={bScripture}
              onChange={(e) => setBScripture(e.target.value)}
              placeholder="성경 본문"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <textarea
              rows={2}
              value={bNews}
              onChange={(e) => setBNews(e.target.value)}
              placeholder="교회 소식 (줄바꿈으로 구분, 개인정보 제외)"
              className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              주보 초안 생성
            </button>
          </form>
        )}

        <div className="pt-2">
          <h2 className="font-bold text-sm text-slate-800 mb-2">전자주보 목록 ({bulletins.length})</h2>
          <ul className="divide-y divide-slate-100">
            {bulletins.map((b) => (
              <li key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-semibold text-slate-900">
                    [{b.service_date}] {b.title}
                  </span>{" "}
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {b.status_label}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenHtmlDesigner && (
                    <button
                      onClick={() =>
                        void onOpenHtmlDesigner({
                          title: `${b.title} (HTML 전자주보)`,
                          public_html: b.public_html || `<article><h1>${b.title}</h1></article>`,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      HTML 디자인
                    </button>
                  )}
                  {canManage && b.status !== "PUBLISHED" && (
                    <button
                      onClick={async () => {
                        await workspaceApi.transitionBulletin(b.id, "PUBLISHED");
                        setMessage(`'${b.title}' 전자주보가 발행되었습니다.`);
                        await loadAll();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      발행 승인 (공개)
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* SNS 연동 관리 (YouTube / Instagram 공식 링크) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <h2 className="font-bold text-lg flex items-center gap-2">
          <Share2 className="w-5 h-5 text-indigo-600" />
          Church Social — YouTube · Instagram 공식 콘텐츠 ({socialPosts.length})
        </h2>
        {canManage && (
          <form onSubmit={handleCreateSocial} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={snsProvider}
              onChange={(e) => setSnsProvider(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="youtube">YouTube</option>
              <option value="instagram">Instagram</option>
            </select>
            <input
              required
              value={snsTitle}
              onChange={(e) => setSnsTitle(e.target.value)}
              placeholder="영상/게시물 제목 *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              type="url"
              value={snsUrl}
              onChange={(e) => setSnsUrl(e.target.value)}
              placeholder="공식 HTTPS URL *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
            >
              홈페이지 게시
            </button>
          </form>
        )}
        <div className="text-xs text-slate-500">
          현재 공개 CMS 섹션 {sections.length}개 · SNS 콘텐츠 {socialPosts.length}개가 홈페이지에 연결되어 있습니다.
        </div>
      </section>
    </div>
  );
}
