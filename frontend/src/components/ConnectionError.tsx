export function ConnectionError({ retry }: { retry: () => void }) {
  return (
    <section role="alert" className="mx-auto max-w-md rounded-2xl bg-white border border-slate-200 p-7 text-center shadow-sm">
      <img src="/saenuree3.jpg" width="60" height="60" alt="새누리3교회" className="mx-auto" />
      <h2 className="mt-4 text-xl font-bold">서버에서 정보를 불러오지 못했습니다</h2>
      <p className="my-3 text-sm text-slate-600">인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요.</p>
      <button className="rounded-xl bg-indigo-600 text-white px-5 py-3" onClick={retry}>다시 시도</button>
    </section>
  );
}
