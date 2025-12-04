import { NextRequest } from 'next/server'
export const runtime = 'nodejs'

/**
 * API 路由：带宽计数器代理与解析
 * 说明：接受 JMS 提供的 Bandwidth Counter 链接，代理获取并尽量解析为 JSON
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const url = searchParams.get('url')
    if (!url) {
      return new Response('缺少参数：url', { status: 400 })
    }
    const res = await fetch(url, { cache: 'no-store' })
    const text = await res.text()
    // 尝试解析 JSON；若失败则原样返回文本
    try {
      const data = JSON.parse(text)
      return new Response(JSON.stringify(data, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      })
    } catch {
      return new Response(text, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      })
    }
  } catch (err: any) {
    console.error('带宽计数器获取失败', err)
    return new Response('带宽计数器获取失败', { status: 500 })
  }
}

