export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const headers = { "Cache-Control": "no-store" };
    if (/^\/(api|accounts|approvals|admin|static|media)(\/|$)/i.test(pathname)) {
      if (request.method === "GET" && request.headers.get("Accept")?.includes("text/html") &&
          /^\/(accounts|approvals)(\/|$)/.test(pathname)) {
        const page = pathname.match(/^\/accounts\/(login|signup)\/?$/)?.[1];
        return new Response(null, { status: 303, headers: { ...headers, Location: page ? "/#" + page : "/" } });
      }
      return Response.json({ detail: "업무 서비스가 중단되었습니다." }, { status: 410, headers });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
    }
    const asset = await env.ASSETS.fetch(request);
    if (pathname.startsWith("/assets/") &&
        (asset.status === 404 || asset.headers.get("content-type")?.startsWith("text/html"))) {
      return new Response(null, { status: 404, headers });
    }
    return asset;
  },
};
