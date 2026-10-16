import type { NextRequest } from "next/server"

// Forwards /api/* to the Python backend. Read at request time, so the same image
// works with any BACKEND_URL (docker-compose sets http://backend:8000).
const BACKEND_URL = () => process.env.BACKEND_URL ?? "http://localhost:8000"

// Hop-by-hop headers, plus `expect` (curl sends "100-continue" for large uploads; fetch rejects it).
const HOP_BY_HOP = ["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "expect"]

async function proxy(req: NextRequest, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params
  const target = `${BACKEND_URL()}/api/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`

  const headers = new Headers(req.headers)
  HOP_BY_HOP.forEach((h) => headers.delete(h))

  const init: RequestInit & { duplex?: "half" } = { method: req.method, headers, redirect: "manual" }
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = req.body // streamed, so large video uploads aren't buffered in memory
    init.duplex = "half"
  }

  let res: Response
  try {
    res = await fetch(target, init)
  } catch (err) {
    console.error(`[api proxy] ${req.method} ${target} failed:`, err)
    return Response.json({ detail: "The processing server is not reachable." }, { status: 502 })
  }

  const out = new Headers(res.headers)
  // fetch() already decoded the body
  ;["content-encoding", "content-length", "transfer-encoding", "connection"].forEach((h) => out.delete(h))
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out })
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as DELETE }
