import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail('Enter a valid email address.', 400, {
      email: ['Please enter a valid email address.'],
    });
  }

  // Return a generic response so callers cannot enumerate registered emails.
  return ok(
    { requested: true },
    'If an account exists for that email address, password reset instructions have been queued.'
  );
}
