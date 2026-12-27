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
  const laravelBase = resolveLaravelApiBase();
  if (!laravelBase) {
    // Local standalone SQLite mode or fallback before Laravel backend URL is configured.
    return NextResponse.next();
  }

  // Forward /api/v1/<rest><search> directly to Laravel + MySQL API.
  const subPath = req.nextUrl.pathname.replace(/^\/api\/v1/, '');
  const targetUrl = new URL(`${laravelBase}${subPath}${req.nextUrl.search}`);
  return NextResponse.rewrite(targetUrl);
}

export const config = {
  matcher: ['/api/v1/:path*'],
};
