// The browser uses one origin for Django sessions, CSRF, and the React application.
const django = "https://saenuree3.onrender.com";
const serverPath = /^\/(api|accounts|approvals|admin|static|media)(\/|$)/;
const auth = /^\/(api\/v1\/auth|accounts)\/(login|signup)\/?$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // A missing Vite chunk must never become an immutable copy of index.html.
    if (url.pathname.startsWith("/assets/")) {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status === 404 || asset.headers.get("content-type")?.startsWith("text/html")) {
        return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
      }
      return asset;
    }
    // Django still handles POSTs and enforces permissions on every protected page.
    if (request.method === "GET" && /^\/accounts\/(login|signup)\/?$/.test(url.pathname)) {
      return env.ASSETS.fetch(new Request(new URL("/", url), request));
    }
    if (!serverPath.test(url.pathname)) return env.ASSETS.fetch(request);
    if (request.method === "POST" && auth.test(url.pathname)) {
      const { success } = await env.EA_AUTH.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
      if (!success) return Response.json({ detail: "잠시 후 다시 시도해 주세요." }, { status: 429 });
    }

    const upstream = new URL(django);
    upstream.pathname = url.pathname;
    upstream.search = url.search;
    const forwarded = new Request(upstream, request);
    forwarded.headers.delete("host");
    try {
      const response = await fetch(forwarded, { redirect: "manual", cache: "no-store" });
      const result = new Response(response.body, response);
      result.headers.set("Cache-Control", "private, no-store");
      const location = result.headers.get("location");
      if (location) {
        const next = new URL(location, upstream);
        if (next.origin === django) {
          result.headers.set("location", url.origin + next.pathname + next.search + next.hash);
        }
      }
      return result;
    } catch {
      return Response.json({ detail: "교회 서버에 연결할 수 없습니다. 다시 시도해 주세요." }, { status: 502 });
    }
  },
};
