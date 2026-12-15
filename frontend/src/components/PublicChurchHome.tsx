import { useEffect, useState } from "react";
import { ConnectionError } from "./ConnectionError";
import DOMPurify from "dompurify";
import { QRCodeSVG } from "qrcode.react";
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  MapPin,
  ExternalLink,
  Instagram,
  LogIn,
  Printer,
  Share2,
  Home,
  Type,
  Youtube,
} from "lucide-react";
import { workspaceApi } from "../api/client";

function resolveInstagramEmbedPath(embedId: string, externalUrl: string): string {
  if (embedId && /^(reel|p)\/[A-Za-z0-9_-]+$/.test(embedId)) {
    return embedId;
  }
  try {
    const parsed = new URL(externalUrl);
    const parts = parsed.pathname.split("/").filter(Boolean);
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (["reel", "reels", "p"].includes(parts[i]) && /^[A-Za-z0-9_-]{5,40}$/.test(parts[i + 1])) {
        const kind = parts[i] === "p" ? "p" : "reel";
        return `${kind}/${parts[i + 1]}`;
      }
    }
  } catch {
    return "";
  }
  return "";
}

interface PublicChurchHomeProps {
  isAuthenticated: boolean;
  onEnterWorkspaceOrLogin: () => void;
}

export function PublicChurchHome({
  isAuthenticated,
  onEnterWorkspaceOrLogin,
}: PublicChurchHomeProps) {
  const [homeData, setHomeData] = useState<Awaited<ReturnType<typeof workspaceApi.publicHome>> | null>(
    null
  );
  const [archive, setArchive] = useState<
    Awaited<ReturnType<typeof workspaceApi.publicBulletinArchive>>["bulletins"]
  >([]);
  const [selectedBulletin, setSelectedBulletin] = useState<{
    title: string;
    service_date: string;
    service_type: string;
    public_html: string;
    public_path: string;
  } | null>(null);
  const [largeText, setLargeText] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState("");
  const [tab, setTab] = useState<"sns" | "bulletin" | "about" | "archive">("sns");
  const [snsFilter, setSnsFilter] = useState<"all" | "youtube" | "instagram">("all");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void Promise.all([workspaceApi.publicHome(), workspaceApi.publicBulletinArchive()])
      .then(([home, arch]) => {
        if (!active) return;
        setHomeData(home);
        setArchive(arch.bulletins);
        if (home.latest_bulletin) {
          setSelectedBulletin(home.latest_bulletin);
        }
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  const shareUrl =
    typeof window !== "undefined" && selectedBulletin
      ? `${window.location.origin}${selectedBulletin.public_path}`
      : "";

  const handleCopyShare = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedMsg("전자주보 공유 링크가 복사되었습니다.");
      setTimeout(() => setCopiedMsg(""), 3000);
    } catch {
      setCopiedMsg(shareUrl);
    }
  };

  if (failed) return <div className="min-h-screen grid place-items-center">
    <ConnectionError retry={() => { setFailed(false); setAttempt(n => n + 1); }} />
  </div>;
  if (!homeData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        교회 SNS 소식을 불러오는 중...
      </div>
    );
  }

  const worship = homeData.sections.find(section => section.section_type === "WORSHIP_TIMES");
  const latest = homeData.latest_bulletin;
  const links = [
    { key: "sns", label: "홈", icon: Home },
    { key: "about", label: "교회 안내", icon: MapPin, detail: worship?.body.split("\n")[0] || "예배 시간과 위치" },
    { key: "bulletin", label: "이번 주 주보", icon: BookOpen, detail: latest?.service_date || "전자주보 보기" },
    { key: "archive", label: "이전 주보", icon: Archive, detail: "주보 모아보기" },
  ] as const;
  function navigate(key: typeof tab) {
    if (key === "bulletin") setSelectedBulletin(latest);
    setTab(key);
    window.scrollTo(0, 0);
  }

  const feedItems = (homeData.social.latest_feed || []).filter((item) =>
    snsFilter === "all" ? true : item.provider === snsFilter
  );

  return (
    <div className="church-home min-h-screen pb-20 md:pb-0">
      <header className="sticky top-0 bg-white z-20 border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 min-h-20 flex items-center justify-between gap-3">
          <button onClick={() => navigate("sns")} aria-label={homeData.church.name + " 홈"} className="church-wordmark" />
          <nav className="hidden md:flex gap-6 lg:gap-10 mx-auto">
            {links.map(({key,label}) => <button key={key} aria-current={tab === key ? "page" : undefined}
              onClick={() => navigate(key)}>{label}</button>)}
          </nav>
          <button
            onClick={onEnterWorkspaceOrLogin}
            className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <LogIn className="w-4 h-4" />
            {isAuthenticated ? "업무 공간" : "로그인"}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {/* 첫 화면: 교회 SNS 최신 배포 기준 피드 */}
        {tab === "sns" && (
          <>
            <section className="meadow">
              <div className="meadow-art" aria-hidden="true" />
              <div className="relative">
                <p className="motto">착한 양 · 착한 목자 · 착한 공동체</p>
                <h1>하나님 나라의<br />복음 전수자로 살기</h1>
                <p>다음세대를 세우고 지역사회를 섬기는 교회</p>
                <button onClick={() => navigate("about")} className="welcome">
                  교회 소개 <ArrowUpRight size={18} />
                </button>
              </div>
            </section>
            <div className="quick-links">
              {links.map(link => link.key !== "sns" && (
                <button key={link.key} onClick={() => navigate(link.key)}>
                  <span><link.icon size={23}/></span>
                  <div className="min-w-0">
                    <strong>{link.label}</strong>
                    <p className="truncate">{link.detail}</p>
                  </div>
                  <ArrowUpRight size={18} className="ml-auto shrink-0 text-slate-500"/>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-bold">교회 소식</h2>
              <div className="flex items-center gap-2">
                {(
                  [
                    { key: "all", label: "전체" },
                    { key: "youtube", label: "YouTube" },
                    { key: "instagram", label: "Instagram" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
                    aria-pressed={snsFilter === pill.key}
                    onClick={() => setSnsFilter(pill.key)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      snsFilter === pill.key
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 통합 SNS 최신 피드 그리드 */}
            {feedItems.length === 0 ? (
              <section className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
                <p className="text-base font-semibold text-slate-800">
                  아직 등록된 교회 SNS 게시물이 없습니다.
                </p>
              </section>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                {feedItems.map((post) => {
                  const igEmbedPath =
                    post.provider === "instagram"
                      ? resolveInstagramEmbedPath(post.embed_id, post.external_url)
                      : "";
                  return (
                  <article
                    key={post.id}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between shadow-xs"
                  >
                    {post.provider === "youtube" && post.embed_id ? (
                      <iframe
                        title={post.title}
                        loading="lazy"
                        src={`https://www.youtube-nocookie.com/embed/${post.embed_id}`}
                        className="w-full aspect-video border-0 bg-slate-900"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : igEmbedPath ? (
                      <iframe
                        title={post.title}
                        loading="lazy"
                        src={`https://www.instagram.com/${igEmbedPath}/embed/`}
                        className="w-full h-[480px] border-0 bg-slate-50"
                        allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    ) : (
                      <div className="px-5 py-8 bg-gradient-to-br from-pink-50 via-white to-amber-50 flex flex-col items-center justify-center gap-2 text-center border-b border-slate-100">
                        <div className="w-11 h-11 rounded-full bg-white shadow-xs border border-pink-100 flex items-center justify-center text-pink-600">
                          {post.provider === "instagram" ? (
                            <Instagram className="w-5 h-5" />
                          ) : (
                            <Youtube className="w-5 h-5 text-rose-600" />
                          )}
                        </div>
                        <div className="text-xs font-bold text-pink-700">
                          {post.provider_label} 공식 채널
                        </div>
                        <p className="text-xs text-slate-500">
                          릴스 주소(`/reel/...`)를 등록하면 이 영역에 릴스 영상이 바로 표시됩니다.
                        </p>
                      </div>
                    )}

                    <div className="p-5 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-bold text-base text-slate-900 leading-snug">
                          {post.title}
                        </h2>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                          {igEmbedPath.startsWith("reel/") ? "Instagram 릴스" : post.provider_label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
                        <span>{new Date(post.published_at).toLocaleDateString("ko-KR")}</span>
                        <a
                          href={post.external_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-indigo-600 hover:underline font-semibold inline-flex items-center gap-1"
                        >
                          원본 보기 <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* 교회 안내 (CMS 섹션) */}
        {tab === "about" && (
          <div className="space-y-4">
            {!homeData.sections.length && <p className="py-8 text-center">아직 등록된 교회 안내가 없습니다.</p>}
            {homeData.sections.map((sec) => (
              <section
                key={sec.id}
                className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2"
              >
                <h2 className="text-lg font-bold text-slate-900">{sec.title}</h2>
                {sec.subtitle && <p className="text-xs text-indigo-600 font-medium">{sec.subtitle}</p>}
                <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">{sec.body}</p>
              </section>
            ))}
          </div>
        )}

        {/* 전자주보 뷰어 */}
        {tab === "bulletin" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 lg:p-8 space-y-6">
            {!selectedBulletin ? (
              <div className="py-12 text-center text-slate-500 text-sm">
                아직 발행된 공개 전자주보가 없습니다.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-indigo-600 font-semibold">
                      {selectedBulletin.service_date} · {selectedBulletin.service_type}
                    </div>
                    <h1 className="text-2xl font-bold text-slate-900 mt-0.5">
                      {selectedBulletin.title}
                    </h1>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setLargeText((prev) => !prev)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        largeText
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-300"
                      }`}
                    >
                      <Type className="w-3.5 h-3.5" />
                      {largeText ? "기본 글씨" : "큰 글씨 보기"}
                    </button>
                    <button
                      onClick={() => void handleCopyShare()}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      링크 공유
                    </button>
                    <button
                      onClick={() => window.print()}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      인쇄
                    </button>
                  </div>
                </div>

                {copiedMsg && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs">{copiedMsg}</div>
                )}

                <div
                  className={`prose overflow-x-auto max-w-none leading-relaxed ${largeText ? "text-xl" : "text-base"}`}
                  dangerouslySetInnerHTML={{
                    __html: DOMPurify.sanitize(selectedBulletin.public_html),
                  }}
                />

                {shareUrl && (
                  <div className="pt-6 border-t border-slate-200 flex flex-wrap items-center gap-4">
                    <div className="p-2 bg-white border border-slate-200 rounded-xl">
                      <QRCodeSVG value={shareUrl} size={96} />
                    </div>
                    <div className="text-xs text-slate-600 space-y-1">
                      <div className="font-semibold text-slate-800">모바일 전자주보 QR코드</div>
                      <div>스마트폰 카메라로 스캔하면 이 주보를 바로 열람할 수 있습니다.</div>
                      <div className="text-slate-400 break-all">{shareUrl}</div>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* 이전 주보 아카이브 */}
        {tab === "archive" && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h1 className="text-xl font-bold">전자주보 아카이브 ({archive.length})</h1>
            {archive.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">발행된 주보가 없습니다.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {archive.map((b) => (
                  <li key={b.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">{b.title}</div>
                      <div className="text-xs text-slate-500">
                        {b.service_date} · {b.sermon_title} ({b.preacher})
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedBulletin(b);
                        setTab("bulletin");
                        window.scrollTo(0, 0);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold cursor-pointer"
                    >
                      열람
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200">
        <div className="max-w-6xl mx-auto px-4 py-8 flex gap-4 items-center text-sm text-slate-600">
          <img src="/saenuree3.jpg" width="56" height="56" alt="" />
          <div>
            <strong>기독교한국침례회 {homeData.church.name}</strong>
            <address className="not-italic mt-1">대전광역시 유성구 지족로148번길 5-25 리치프라자 1층 · <a href="tel:0428260699">042-826-0699</a></address>
          </div>
        </div>
      </footer>
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-4 py-2 text-xs">
        {links.map(({key,label,icon: Icon}) => (
          <button key={key} className="grid justify-items-center gap-1" aria-current={tab === key ? "page" : undefined}
            onClick={() => navigate(key)}><Icon size={20}/>{label}</button>
        ))}
      </nav>
    </div>
  );
}
