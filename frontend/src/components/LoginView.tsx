import { useState, type FormEvent } from "react";
import { ArrowLeft, Building2, Lock, Mail, User, UserPlus } from "lucide-react";
import { isStandaloneMode } from "../api/client";
import { api, hosted } from "../eapproval/api";

interface LoginViewProps {
  churchName: string;
  member?: boolean;
  onLogin?: (username: string, password: string) => Promise<void>;
  onSignup?: (payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onBackToHome: () => void;
}

export function LoginView({ churchName, onLogin, onSignup, onBackToHome, member = false }: LoginViewProps) {
  const [mode, setMode] = useState<"login" | "signup">(member && location.pathname.includes("signup") ? "signup" : "login");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const standalone = isStandaloneMode();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (hosted && (member || mode === "signup" || username.trim() !== "admin")) {
        if (mode === "signup" && password !== passwordConfirm) throw Error("비밀번호 확인이 일치하지 않습니다.");
        const payload = { username: username.trim(), password, full_name: fullName.trim(), email: email.trim() };
        await api(mode, payload);
        const next = location.hash === "#approvals-new" ? "/approvals/new/" : "/approvals/docs/";
        location.replace(member && !/^\/accounts\/(login|signup|logout)/.test(location.pathname) ? location.pathname : next);
      } else if (mode === "login" && onLogin) {
        await onLogin(username, password);
      } else if (onSignup) {
        if (password !== passwordConfirm) {
          setError("비밀번호와 비밀번호 확인이 일치하지 않습니다.");
          return;
        }
        await onSignup({ username, fullName, email, password });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "요청 처리에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <button
          onClick={onBackToHome}
          className="mb-4 text-xs text-slate-500 hover:text-indigo-600 inline-flex items-center gap-1 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          교회 SNS 첫 화면으로 돌아가기
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
            {mode === "login" ? <Building2 className="w-6 h-6" /> : <UserPlus className="w-6 h-6" />}
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {mode === "login" ? member ? "회원 전자결재" : "Church Workspace" : "회원가입"}
            </h1>
            <p className="text-sm text-slate-500">{churchName} 통합 사역 플랫폼</p>
          </div>
        </div>

        {hosted && (member || mode === "signup") && <p className="text-sm mb-4 text-indigo-700">
          {mode === "signup" ? "전자결재 회원가입 · 문자 포함 10자 이상의 비밀번호를 사용하세요. 시험용 정보만 입력하세요." : "전자결재 회원 아이디로 로그인하세요. 공개 체험 계정과 구분됩니다."}
        </p>}
        {standalone && !member && mode === "login" && (
          <div className="mb-4 p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-800 space-y-1">
            <div className="font-semibold">{hosted ? "전자결재 회원은 가입한 아이디로 로그인하세요." : "프론트엔드 단독 체험 모드 실행 중"}</div>
            <div>
              공개 체험 계정: <strong>admin</strong> / 비밀번호: <strong>1234</strong>
              {hosted && <a className="block underline font-bold mt-1" href="/approvals/new/">회원 전자결재 · 첨부파일과 재상신 사용</a>}
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">아이디</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="아이디 입력"
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-base"
              />
            </div>
          </div>

          {mode === "signup" && (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">이름</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="실명 입력"
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-base"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  이메일 <span className="text-xs text-slate-400">(선택)</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="이메일 (선택)"
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-base"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">비밀번호</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호 입력"
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-base"
              />
            </div>
          </div>

          {mode === "signup" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">비밀번호 확인</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="password"
                  required
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  placeholder="비밀번호 다시 입력"
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-base"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-base transition-colors cursor-pointer"
          >
            {loading
              ? mode === "login"
                ? "로그인 중..."
                : "가입 처리 중..."
              : mode === "login"
              ? "로그인"
              : "가입하기"}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-between text-sm text-slate-500">
          {mode === "login" ? (
            <>
              {hosted ? (
                <a href={member ? "/#approvals-new" : "/approvals/docs/"} className="hover:text-indigo-600 underline">
                  {member ? "공개 체험 화면" : "회원 전자결재"}
                </a>
              ) : !standalone ? (
                <a href="/accounts/login/" className="hover:text-indigo-600 underline">
                  기존 전자결재 로그인
                </a>
              ) : (
                <span className="text-xs text-slate-400">추후 백엔드 연동 예정</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError("");
                }}
                className="text-indigo-600 font-semibold hover:underline cursor-pointer"
              >
                회원가입
              </button>
            </>
          ) : (
            <>
              <span className="text-xs text-slate-400">이미 계정이 있으신가요?</span>
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
                className="text-indigo-600 font-semibold hover:underline cursor-pointer"
              >
                로그인으로 돌아가기
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
