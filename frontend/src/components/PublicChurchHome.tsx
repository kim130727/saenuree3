import { useEffect, useState } from "react";
import { hosted } from "../eapproval/api";
import DOMPurify from "dompurify";
import { QRCodeSVG } from "qrcode.react";
import {
  Building2,
  Clock,
  ExternalLink,
  FileText,
  Instagram,
  LogIn,
  Printer,
  Share2,
  Sparkles,
  Type,
  Youtube,
} from "lucide-react";
import { workspaceApi } from "../api/client";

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
  const [apiNotice, setApiNotice] = useState("");

  useEffect(() => {
    void Promise.all([workspaceApi.publicHome(), workspaceApi.publicBulletinArchive()])
      .then(([home, arch]) => {
        setHomeData(home);
        setArchive(arch.bulletins);
        if (home.latest_bulletin) {
          setSelectedBulletin(home.latest_bulletin);
        }
      })
      .catch(() => {
        setApiNotice(
          "백엔드 API 서버에 아직 연결되지 않아 기본 안내 화면으로 표시 중입니다. (Cloudflare 환경변수 VITE_API_BASE_URL 설정 필요)"
        );
        setHomeData({
          church: { id: 0, name: "새누리3교회", slug: "saenuree3" },
          sections: [
            {
              id: 1,
              section_type: "HERO",
              title: "새누리3교회에 오신 것을 환영합니다",
              subtitle: "말씀과 기도로 세상을 섬기는 건강한 공동체",
              body: "매주 주일예배 전자주보, 설교 영상, 사역 소식을 웹과 모바일에서 편리하게 확인하세요.",
              display_order: 1,
            },
            {
              id: 2,
              section_type: "WORSHIP_TIMES",
              title: "예배 시간 안내",
              subtitle: "함께 모여 하나님을 예배합니다",
              body: "주일예배: 주일 오전 11:00\n수요예배: 수요일 오후 7:30\n금요기도회: 금요일 오후 8:30",
              display_order: 2,
            },
          ],
          latest_bulletin: null,
          social: {
            accounts: [],
            latest_feed: [],
            youtube: [],
            instagram: [],
          },
        });
      });
  }, []);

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

  if (!homeData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        교회 SNS 소식을 불러오는 중...
      </div>
    );
  }

  const feedItems = (homeData.social.latest_feed || []).filter((item) =>
    snsFilter === "all" ? true : item.provider === snsFilter
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20">
      {/* 상단 공개 헤더 */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button
            onClick={() => setTab("sns")}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-slate-900 leading-tight">{homeData.church.name}</div>
              <div className="text-[11px] text-slate-500">교회 SNS · 전자주보</div>
            </div>
          </button>

          <nav className="hidden sm:flex items-center gap-1.5 text-sm">
            <button
              onClick={() => setTab("sns")}
              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                tab === "sns" ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              교회 SNS
            </button>
            <button
              onClick={() => setTab("bulletin")}
              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                tab === "bulletin"
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              이번 주 주보
            </button>
            <button
              onClick={() => setTab("about")}
              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                tab === "about" ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              교회 안내
            </button>
            <button
              onClick={() => setTab("archive")}
              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                tab === "archive"
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              이전 주보
            </button>
          </nav>

          {hosted && <a className="text-sm font-bold text-indigo-700 whitespace-nowrap" href="/approvals/docs/">전자결재</a>}
          <button
            onClick={onEnterWorkspaceOrLogin}
            className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <LogIn className="w-4 h-4" />
            {isAuthenticated ? "업무 공간" : "로그인"}
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {apiNotice && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs leading-relaxed">
            {apiNotice}
          </div>
        )}
        {/* 첫 화면: 교회 SNS 최신 배포 기준 피드 */}
        {tab === "sns" && (
          <>
            <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-indigo-800 text-white p-6 lg:p-8 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
                  <Sparkles className="w-3.5 h-3.5" />
                  최신 배포순 교회 SNS 피드
                </div>
                <h1 className="text-2xl lg:text-3xl font-bold">{homeData.church.name} 소식</h1>
                <p className="text-sm text-slate-300">
                  YouTube 설교 영상, Instagram 사역 소식, 이번 주 전자주보를 최신순으로 확인하세요.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {homeData.latest_bulletin && (
                  <button
                    onClick={() => setTab("bulletin")}
                    className="px-4 py-2.5 rounded-xl bg-white text-indigo-700 font-bold text-sm hover:bg-indigo-50 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <FileText className="w-4 h-4" />
                    이번 주 전자주보
                  </button>
                )}
                <button
                  onClick={() => setTab("about")}
                  className="px-4 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white font-semibold text-sm hover:bg-white/20 cursor-pointer"
                >
                  예배 시간 · 안내
                </button>
              </div>
            </section>

            {/* SNS 채널 필터 바 */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {(
                  [
                    { key: "all", label: "전체 최신" },
                    { key: "youtube", label: "YouTube" },
                    { key: "instagram", label: "Instagram" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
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
              <div className="text-xs text-slate-500 inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                최신 배포순 정렬 ({feedItems.length}건)
              </div>
            </div>

            {/* 통합 SNS 최신 피드 그리드 */}
            {feedItems.length === 0 ? (
              <section className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
                <p className="text-base font-semibold text-slate-800">
                  아직 등록된 교회 SNS 게시물이 없습니다.
                </p>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  관리자 또는 사역자로 로그인한 뒤 <strong>전자주보 / 홈페이지 → Church Social</strong>에서
                  공식 YouTube 설교 영상이나 Instagram 게시물 URL을 등록하면 이 첫 화면에 최신순으로 자동 게시됩니다.
                </p>
                <button
                  onClick={onEnterWorkspaceOrLogin}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {isAuthenticated ? "SNS 게시물 등록하러 가기" : "사역자 로그인"}
                </button>
              </section>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {feedItems.map((post) => (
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
                    ) : (
                      <div className="px-5 pt-5 pb-2 flex items-center gap-2 text-pink-600 text-xs font-bold">
                        {post.provider === "instagram" ? (
                          <Instagram className="w-4 h-4" />
                        ) : (
                          <Youtube className="w-4 h-4 text-rose-600" />
                        )}
                        {post.provider_label} 공식 게시물
                      </div>
                    )}

                    <div className="p-5 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-bold text-base text-slate-900 leading-snug">
                          {post.title}
                        </h2>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                          {post.provider_label}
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
                ))}
              </div>
            )}
          </>
        )}

        {/* 교회 안내 (CMS 섹션) */}
        {tab === "about" && (
          <div className="space-y-4">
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
                  className={`prose max-w-none leading-relaxed ${largeText ? "text-xl" : "text-base"}`}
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

      {/* 모바일 하단 공개 메뉴 */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-4 py-2 text-xs font-medium">
        <button
          onClick={() => setTab("sns")}
          className={tab === "sns" ? "text-indigo-600 font-bold" : "text-slate-500"}
        >
          교회 SNS
        </button>
        <button
          onClick={() => setTab("bulletin")}
          className={tab === "bulletin" ? "text-indigo-600 font-bold" : "text-slate-500"}
        >
          주보
        </button>
        <button
          onClick={() => setTab("about")}
          className={tab === "about" ? "text-indigo-600 font-bold" : "text-slate-500"}
        >
          안내
        </button>
        <button
          onClick={onEnterWorkspaceOrLogin}
          className="text-indigo-600 font-semibold"
        >
          {isAuthenticated ? "업무공간" : "로그인"}
        </button>
      </nav>
    </div>
  );
}
