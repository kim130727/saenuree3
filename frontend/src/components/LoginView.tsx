import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, type Auth } from "firebase/auth";

function errorMessage(error: unknown, signup: boolean) {
  const code = (error as { code?: string })?.code;
  switch (code) {
    case "auth/invalid-email": return "이메일 주소를 확인해 주세요.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "더 긴 비밀번호에 영문 대소문자, 숫자와 기호를 섞어 주세요.";
    case "auth/network-request-failed": return "네트워크 연결을 확인하고 다시 시도해 주세요.";
    case "auth/too-many-requests": return "시도 횟수가 많습니다. 잠시 후 다시 시도해 주세요.";
    case "auth/operation-not-allowed":
    case "auth/invalid-api-key":
    case "auth/configuration-not-found":
      return "이메일 인증 설정을 확인할 수 없습니다. 교회 관리자에게 문의해 주세요.";
    default: return signup
      ? "가입을 완료하지 못했습니다. 이미 가입하셨다면 로그인해 주세요."
      : "로그인하지 못했습니다. 이메일과 비밀번호를 확인해 주세요.";
  }
}

interface Props {
  auth: Auth | null;
  signup: boolean;
}

const field = "w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:outline-2 focus:outline-emerald-700";

export function LoginView({ auth, signup }: Props) {
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const title = signup ? "회원가입" : "로그인";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || busy) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email")).trim();
    const password = String(fields.get("password"));
    if (signup && password !== fields.get("confirm")) {
      setError("비밀번호가 일치하지 않습니다.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (signup) await createUserWithEmailAndPassword(auth, email, password);
      else await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      setError(errorMessage(err, signup));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-view min-h-screen grid place-items-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
        <a href="#home" className="inline-flex gap-2 items-center text-sm text-slate-600">
          <ArrowLeft size={16} /> 교회 홈
        </a>
        <div className="mt-6 mb-5 flex items-center gap-3">
          <img src="/saenuree3.jpg" width="50" height="50" alt="" />
          <div><p className="text-sm text-emerald-800">새누리3교회</p>
            <h1 className="text-2xl font-bold">{title}</h1>
          </div>
        </div>
        {!auth ? <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-950">
          회원 서비스를 준비 중입니다. 지금은 로그인과 회원가입을 이용할 수 없습니다.
        </p> : <>
          <p className="text-sm text-slate-600 mb-5">
            {signup ? "가입하면 자동으로 로그인됩니다. 교회 업무 권한은 별도 승인이 필요합니다."
              : "가입한 이메일로 로그인하세요. 공용 기기에서는 이용 후 로그아웃해 주세요."}
          </p>
          <form onSubmit={submit} className="space-y-4">
            <fieldset disabled={busy} className="space-y-4">
              <label className="grid gap-1.5 text-sm font-medium">이메일
                <input className={field} type="email" name="email" required autoComplete="username"
                  autoCapitalize="none" placeholder="name@example.com" />
              </label>
              <div className="relative">
                <label className="grid gap-1.5 text-sm font-medium">비밀번호
                  <input className={field + " pr-12"} type={visible ? "text" : "password"} name="password"
                    required minLength={signup ? 6 : undefined} placeholder={signup ? "6자 이상" : "비밀번호 입력"}
                    autoComplete={signup ? "new-password" : "current-password"} />
                </label>
                <button type="button" aria-label={visible ? "비밀번호 숨기기" : "비밀번호 보기"}
                  className="absolute bottom-0 right-0 p-3.5 text-slate-500" onClick={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={20}/> : <Eye size={20}/>}
                </button>
              </div>
              {signup && <label className="grid gap-1.5 text-sm font-medium">비밀번호 확인
                <input className={field} type={visible ? "text" : "password"} name="confirm"
                  required autoComplete="new-password" placeholder="비밀번호 다시 입력" />
              </label>}
              {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
              <button type="submit" className="w-full rounded-xl bg-emerald-800 py-3 font-semibold text-white hover:bg-emerald-900 disabled:opacity-60">
                {busy ? "처리 중…" : signup ? "가입하기" : "로그인"}
              </button>
            </fieldset>
          </form>
          <div className="mt-6 flex justify-between border-t border-slate-200 pt-5 text-sm">
            <span>{signup ? "이미 가입하셨나요?" : "처음 이용하시나요?"}</span>
            <a href={signup ? "#login" : "#signup"} className="font-semibold text-emerald-800">
              {signup ? "로그인" : "회원가입"}
            </a>
          </div>
        </>}
      </div>
    </main>
  );
}
