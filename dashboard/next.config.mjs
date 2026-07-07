import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';

// The whole repo shares the root .env (git-ignored from the first commit).
loadDotenv({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@trench/shared'],
  serverExternalPackages: ['@prisma/client', 'pino', 'pino-pretty'],
};

export default nextConfig;
