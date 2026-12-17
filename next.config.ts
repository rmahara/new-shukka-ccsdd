import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // ネイティブモジュールはバンドルせず、実行時に node_modules から読み込む
  serverExternalPackages: ['better-sqlite3', 'pdfkit'],
};

export default nextConfig;
