import React from 'react'

/**
 * 应用的根布局组件
 * 说明：此组件用于包裹所有页面，设置基础的 HTML 结构
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <title>JMS 订阅转换器 | JustMySocks 订阅转 Clash/V2Ray</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content="将 JustMySocks 的订阅或服务链接一键转换为 Clash/V2Ray 可导入的订阅地址，支持节点国家自动标注与带宽用量动态显示。" />
        <meta name="keywords" content="JustMySocks,JMS,订阅,Clash,Clash Verge,V2Ray,v2rayN,vmess,ss,ssr,转换,订阅链接" />
        <meta name="robots" content="index,follow" />
        <meta property="og:title" content="JMS 订阅转换器" />
        <meta property="og:description" content="将 JMS 订阅转换为 Clash/V2Ray 导入链接，节点自动国家标注，带宽用量动态显示。" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="JMS 订阅转换器" />
        <link rel="canonical" href="/" />
      </head>
      <body style={{ fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial', margin: 0, background: '#f5f7fb' }}>
        {children}
      </body>
    </html>
  )
}
