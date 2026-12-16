import { NextResponse } from 'next/server';
import { APP_RELEASE } from '@/lib/releaseNotes';

export const dynamic = 'force-dynamic';

export async function GET() {
  const buildId = process.env.VERCEL_GIT_COMMIT_SHA
    || process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA
    || APP_RELEASE.version;
  const deployedAt = process.env.VERCEL_DEPLOYMENT_CREATED_AT || process.env.NEXT_PUBLIC_BUILD_TIME || null;
  return NextResponse.json(
    { version: APP_RELEASE.version, buildId, summary: APP_RELEASE.summary, deployedAt },
    { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0, proxy-revalidate' } },
  );
}
