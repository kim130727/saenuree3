import { useState, type FormEvent } from "react";
import { ArrowLeft, Lock, Mail, User } from "lucide-react";

interface LoginViewProps {
  churchName: string;
  initialMode?: "login" | "signup";
  onLogin: (username: string, password: string) => Promise<void>;
  onSignup: (payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
    passwordConfirm: string;
  }) => Promise<void>;
  onBackToHome: () => void;
}

export function LoginView({ initialMode = "login", churchName, onLogin, onSignup, onBackToHome }: LoginViewProps) {
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);


  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (mode === "login") {
        await onLogin(username, password);
      } else {
        if (password !== passwordConfirm) {
          setError("비밀번호와 비밀번호 확인이 일치하지 않습니다.");
          return;
        }
        await onSignup({ username, fullName, email, password, passwordConfirm });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "요청 처리에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-view min-h-screen flex items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <button
          onClick={onBackToHome}
          className="mb-4 text-xs text-slate-500 hover:text-indigo-600 inline-flex items-center gap-1 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          홈페이지로 돌아가기
        </button>

        <div className="flex items-center gap-3 mb-5">
          <img src="/saenuree3.jpg" width="52" height="52" alt="" />
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {mode === "login" ? "로그인" : "회원가입"}
            </h1>
            <p className="text-sm text-slate-500">{churchName} 업무 공간</p>
          </div>
        </div>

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
                autoComplete={mode === "login" ? "current-password" : "new-password"}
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
                  autoComplete="new-password"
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
              <span>처음 이용하시나요?</span>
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
