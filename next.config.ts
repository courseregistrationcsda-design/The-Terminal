import type { NextConfig } from 'next';
import { execSync } from 'node:child_process';
let commitCount = '1';
try {
  commitCount = execSync('git rev-list --count HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || '1';
} catch { commitCount = '1'; }
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: `version 2.3.1.${commitCount}` },
  serverExternalPackages: ['imapflow'],
};
export default nextConfig;
