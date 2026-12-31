import { NextRequest, NextResponse } from 'next/server';

function resolveLaravelApiBase(): string | null {
  const raw = process.env.LARAVEL_API_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith('/api/v1')) {
    const laravelBase = resolveLaravelApiBase();
    if (!laravelBase) {
      return NextResponse.next();
    }
    const subPath = pathname.replace(/^\/api\/v1/, '');
    const targetUrl = new URL(`${laravelBase}${subPath}${req.nextUrl.search}`);
    return NextResponse.rewrite(targetUrl);
  }

  // Forward current pathname to server layouts so RBAC redirects happen server-side before rendering.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-dtl-pathname', pathname);
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|brand/|icons/|manifest.json|sw.js).*)',
  ],
};
