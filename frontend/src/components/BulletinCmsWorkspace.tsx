import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Code2, Globe, Instagram, Newspaper, Plus, RefreshCw, Share2, Trash2, Youtube } from "lucide-react";
import { workspaceApi } from "../api/client";

function detectSocialPreview(url: string): {
  label: string;
  tone: string;
  embedUrl?: string;
  isVertical?: boolean;
} | null {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
      let ytId = "";
      if (host === "youtu.be") {
        ytId = parsed.pathname.replace(/^\/+/, "").split("/")[0] || "";
      } else if (/^\/(shorts|embed|live)\//.test(parsed.pathname)) {
        ytId = parsed.pathname.split("/").filter(Boolean)[1] || "";
      } else {
        ytId = parsed.searchParams.get("v") || "";
      }
      const validId = /^[A-Za-z0-9_-]{11}$/.test(ytId) ? ytId : "";
      const label = parsed.pathname.startsWith("/shorts/")
        ? "YouTube Shorts"
        : parsed.pathname.startsWith("/live/")
          ? "YouTube 라이브"
          : "YouTube";
      return {
        label,
        tone: "bg-rose-50 text-rose-700",
        embedUrl: validId ? `https://www.youtube-nocookie.com/embed/${validId}` : undefined,
      };
    }
    if (["instagram.com", "www.instagram.com", "m.instagram.com"].includes(host)) {
      const parts = parsed.pathname.split("/").filter(Boolean);
      for (let i = 0; i < parts.length - 1; i += 1) {
        if (["reel", "reels", "p"].includes(parts[i]) && /^[A-Za-z0-9_-]{5,40}$/.test(parts[i + 1])) {
          const kind = parts[i] === "p" ? "p" : "reel";
          return {
            label: kind === "reel" ? "Instagram 릴스" : "Instagram 게시물",
            tone: "bg-pink-50 text-pink-700",
            embedUrl: `https://www.instagram.com/${kind}/${parts[i + 1]}/embed/`,
            isVertical: true,
          };
        }
      }
      return { label: "Instagram", tone: "bg-pink-50 text-pink-700" };
    }
  } catch {
    return null;
  }
  return null;
}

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
  const [sectionsCount, setSectionsCount] = useState(0);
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
  const [syncingSocial, setSyncingSocial] = useState(false);
  const [socialManager, setSocialManager] = useState(false);
  const [socialError, setSocialError] = useState("");
  const [notice, setNotice] = useState("");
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
    setSectionsCount(sRes.sections.filter((s) => s.is_published).length);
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

  const deleteSocial = async (post: typeof socialPosts[number]) => {
    setSaving(true);
    setNotice("");
    setSocialError("");
    try {
      await workspaceApi.deleteSocialPost(post.id);
      if (editing === post.id) selectPost();
      setNotice(`'${post.title}' 콘텐츠를 삭제했습니다.`);
      await loadAll().catch(() => setSocialError("목록을 새로 불러오지 못했습니다."));
    } catch (err) {
      setSocialError(err instanceof Error ? err.message : "SNS 삭제 실패");
    } finally {
      setSaving(false);
    }
  };

  const detectedBadge = detectSocialPreview(snsUrl);

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Newspaper className="w-5 h-5 text-indigo-600" />
              Hanabok Bulletin & Home CMS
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-lg flex items-center gap-2">
              <Share2 className="w-5 h-5 text-emerald-800" />
              Hanabok Social — YouTube · Instagram 공식 콘텐츠 ({socialPosts.length})
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              현재 공개 CMS 섹션 {sectionsCount}개 · SNS 콘텐츠 {socialPosts.length}개가 홈페이지에 연결되어 있습니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {detectedBadge && (
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${detectedBadge.tone}`}>
                인식됨: {detectedBadge.label}
              </span>
            )}
            {socialManager && (
              <button
                type="button"
                disabled={syncingSocial}
                onClick={async () => {
                  setSyncingSocial(true);
                  setSocialError("");
                  setNotice("");
                  try {
                    const res = await workspaceApi.syncSocialFeeds();
                    const yt = res.result.youtube;
                    const ig = res.result.instagram;
                    const parts: string[] = [];
                    if (yt.error) parts.push(`YouTube 오류(${yt.error})`);
                    else parts.push(`YouTube 신규 ${yt.created}건·갱신 ${yt.updated}건`);
                    if (!ig.configured) parts.push("Instagram 토큰 미설정");
                    else if (ig.error) parts.push(`Instagram 오류(${ig.error})`);
                    else parts.push(`Instagram 신규 ${ig.created}건·갱신 ${ig.updated}건`);
                    setNotice(`자동 동기화 완료: ${parts.join(" / ")}`);
                    await loadAll();
                  } catch (err) {
                    setSocialError(err instanceof Error ? err.message : "자동 동기화에 실패했습니다.");
                  } finally {
                    setSyncingSocial(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 text-emerald-800 hover:bg-emerald-50 px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingSocial ? "animate-spin" : ""}`} />
                {syncingSocial ? "동기화 중..." : "최신 유튜브·인스타 지금 동기화"}
              </button>
            )}
          </div>
        </div>

        {socialManager ? (
          <form onSubmit={saveSocial} className="space-y-3 rounded-xl bg-slate-50 border border-slate-200 p-4">
            <p className="text-sm text-slate-700">
              YouTube 영상·쇼츠·라이브 주소 또는 Instagram 릴스(`/reel/...`)·게시물 주소를 붙여 넣으면 홈페이지에 바로 반영됩니다.
            </p>
            <fieldset disabled={saving} className="grid min-w-0 grid-cols-1 lg:grid-cols-[2fr_1fr_auto] gap-3 items-end">
              <label className="text-sm font-semibold min-w-0">
                YouTube / Instagram 릴스 주소
                <input
                  id="social-url"
                  type="url"
                  required
                  maxLength={500}
                  value={snsUrl}
                  onChange={(e) => setSnsUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... 또는 https://www.instagram.com/reel/..."
                  className="block mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 font-normal text-sm"
                />
              </label>
              <label className="text-sm font-semibold min-w-0">
                제목 (선택)
                <input
                  maxLength={255}
                  value={snsTitle}
                  onChange={(e) => setSnsTitle(e.target.value)}
                  placeholder="비우면 자동 생성"
                  className="block mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 font-normal text-sm"
                />
              </label>
              <div className="flex gap-2">
                {editing && (
                  <button
                    type="button"
                    onClick={() => selectPost()}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    취소
                  </button>
                )}
                <button className="flex-1 rounded-lg bg-emerald-800 hover:bg-emerald-900 px-4 py-3 text-white font-semibold text-sm cursor-pointer">
                  {saving ? "저장 중…" : editing ? "수정 저장" : "홈페이지 게시"}
                </button>
              </div>
            </fieldset>
            {detectedBadge?.embedUrl && (
              <div className="pt-2">
                <div className="text-xs font-semibold text-slate-600 mb-2">
                  홈페이지 미리보기 ({detectedBadge.label})
                </div>
                <div className={detectedBadge.isVertical ? "max-w-sm rounded-xl overflow-hidden border border-slate-200 bg-white" : "max-w-lg rounded-xl overflow-hidden border border-slate-200 bg-slate-900"}>
                  <iframe
                    title="SNS 미리보기"
                    src={detectedBadge.embedUrl}
                    className={detectedBadge.isVertical ? "w-full h-[460px] border-0" : "w-full aspect-video border-0"}
                    allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
              </div>
            )}
          </form>
        ) : (
          <p className="text-xs text-slate-500 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
            YouTube·Instagram 릴스 등록 및 수정은 관리자·목회자·사역자·위원장 권한 계정에서 사용할 수 있습니다.
          </p>
        )}

        {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
        {socialError && <p role="alert" className="text-sm text-rose-700">{socialError}</p>}

        <ul className="divide-y divide-slate-100">
          {socialPosts.map((post) => {
            const isReel = post.provider === "instagram" && post.embed_id?.startsWith("reel/");
            return (
              <li key={post.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 py-3 text-sm">
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md shrink-0 ${
                    post.provider === "youtube"
                      ? "bg-rose-50 text-rose-700"
                      : "bg-pink-50 text-pink-700"
                  }`}
                >
                  {post.provider === "youtube" ? (
                    <Youtube className="w-3.5 h-3.5" />
                  ) : (
                    <Instagram className="w-3.5 h-3.5" />
                  )}
                  {isReel ? "Instagram 릴스" : post.provider === "youtube" ? "YouTube" : "Instagram"}
                </span>
                <a
                  href={post.external_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 hover:underline"
                >
                  <strong className="block truncate">{post.title}</strong>
                  <span className="block truncate text-slate-500 text-xs">{post.external_url}</span>
                </a>
                {socialManager && ["youtube", "instagram"].includes(post.provider) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        selectPost(post);
                        document.getElementById("social-url")?.focus();
                      }}
                      className="rounded-lg border border-slate-200 hover:bg-slate-50 px-3 py-2 font-semibold text-emerald-800 text-xs cursor-pointer"
                    >
                      수정
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void deleteSocial(post)}
                      className="rounded-lg border border-rose-200 hover:bg-rose-50 px-3 py-2 font-semibold text-rose-700 text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      삭제
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
