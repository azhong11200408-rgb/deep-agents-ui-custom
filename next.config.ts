import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 把 LangGraph API 请求代理到本地 LangGraph dev server，
  // 这样浏览器只访问前端同源地址，避免跨域和端口暴露问题。
  async rewrites() {
    const target = process.env.LANGGRAPH_PROXY_TARGET ?? "http://127.0.0.1:2024";
    return [
      {
        source: "/langgraph/:path*",
        destination: `${target}/:path*`,
      },
    ];
  },
};

export default nextConfig;