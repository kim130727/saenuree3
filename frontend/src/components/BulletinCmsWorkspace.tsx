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
  const [editing, setEditing] = useState<number>();
  const [saving, setSaving] = useState(false);
  const [socialManager, setSocialManager] = useState(false);
  const [socialError, setSocialError] = useState("");
  const [notice, setNotice] = useState("");
  const [snsTitle, setSnsTitle] = useState("");
  const [snsUrl, setSnsUrl] = useState("");

  const loadAll = async () => {
    const [bRes, pRes] = await Promise.all([
      workspaceApi.listBulletins(),
      workspaceApi.listSocialPosts(),
    ]);
    setBulletins(bRes.bulletins);
    setCanManage(bRes.can_manage);
    setSocialManager(pRes.can_manage);
    setSocialPosts(pRes.posts);
  };

  useEffect(() => {
    void loadAll().catch(() => setError("주보와 SNS 목록을 불러오지 못했습니다."));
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

  function selectPost(post?: typeof socialPosts[number]) {
    setEditing(post?.id);
    setSnsUrl(post?.external_url ?? "");
    setSnsTitle(post?.title ?? "");
    setNotice("");
    setSocialError("");
  }

  const saveSocial = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice("");
    setSocialError("");
    try {
      await workspaceApi.saveSocialPost({ id: editing, title: snsTitle.trim(), external_url: snsUrl.trim() });
      selectPost();
      setNotice(editing ? "수정 사항을 저장했습니다." : "홈페이지 교회 소식에 게시했습니다.");
      await loadAll().catch(() => setSocialError("목록을 새로 불러오지 못했습니다."));
    } catch (err) {
      setSocialError(err instanceof Error ? err.message : "SNS 등록 실패");
    } finally {
      setSaving(false);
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

      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4">
        <h2 className="font-bold text-lg flex items-center gap-2">
          <Share2 className="w-5 h-5 text-emerald-800" /> Church Social
        </h2>
        {socialManager && (
          <form onSubmit={saveSocial} className="space-y-3">
            <p className="text-sm text-slate-600">유튜브 영상이나 인스타그램 프로필·게시물 주소를 붙여 넣으세요. 플랫폼은 자동으로 인식합니다.</p>
            <fieldset disabled={saving} className="grid min-w-0 grid-cols-1 lg:grid-cols-[2fr_1fr_auto] gap-3 items-end">
              <label className="text-sm font-semibold min-w-0">SNS 주소
                <input id="social-url" type="url" required maxLength={500} value={snsUrl} onChange={e => setSnsUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=…"
                  className="block mt-1 w-full rounded-lg border border-slate-300 p-3 font-normal" />
              </label>
              <label className="text-sm font-semibold min-w-0">제목 (선택)
                <input maxLength={255} value={snsTitle} onChange={e => setSnsTitle(e.target.value)}
                  placeholder="비우면 자동 생성" className="block mt-1 w-full rounded-lg border border-slate-300 p-3 font-normal" />
              </label>
              <div className="flex gap-2">
                {editing && <button type="button" onClick={() => selectPost()} className="p-2 text-sm">취소</button>}
                <button className="flex-1 rounded-lg bg-emerald-800 hover:bg-emerald-900 px-4 py-3 text-white font-semibold text-sm">
                  {saving ? "저장 중…" : editing ? "수정 저장" : "홈페이지 게시"}
                </button>
              </div>
            </fieldset>
          </form>
        )}
        {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
        {socialError && <p role="alert" className="text-sm text-rose-700">{socialError}</p>}
        <ul className="divide-y divide-slate-100">
          {socialPosts.map(post => (
            <li key={post.id} className="flex items-center gap-3 py-3 text-sm">
              <a href={post.external_url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 hover:underline">
                <strong className="block truncate">{post.title}</strong>
                <span className="block truncate text-slate-500">{post.external_url}</span>
              </a>
              {socialManager && ["youtube", "instagram"].includes(post.provider) &&
                <button disabled={saving} onClick={() => { selectPost(post); document.getElementById("social-url")?.focus(); }}
                  className="rounded-lg border border-slate-200 px-4 py-3 font-semibold text-emerald-800">수정</button>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
