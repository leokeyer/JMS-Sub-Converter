import { NextRequest } from 'next/server'
export const runtime = 'nodejs'
import { buildClashMetaYaml, fetchAndParseJms, parseRawServiceLinks } from '../../../lib/jms'

/**
 * 构建 Subscription-Userinfo 头，供 Clash/Clash Verge 显示流量使用
 * 期望格式：upload=<bytes>; download=<bytes>; total=<bytes>; expire=<unix_ts>
 */
function buildSubscriptionUserinfoHeader(raw: string, totalOpt?: string, expireOpt?: string): string | '' {
  try {
    let usedBytes = 0
    let totalBytes = 0
    let expireUnix = 0
    const lower = raw.trim().toLowerCase()

    // 尝试 JSON
    try {
      const obj = JSON.parse(raw)
      if (obj) {
        // 通用字段
        if (obj.used) usedBytes = parseSizeToBytes(String(obj.used))
        if (obj.total) totalBytes = parseSizeToBytes(String(obj.total))
        if (obj.reset || obj.expire) expireUnix = toUnix(String(obj.reset || obj.expire))
        // JMS Bandwidth Counter 字段
        if (typeof obj.monthly_bw_limit_b === 'number') totalBytes = obj.monthly_bw_limit_b
        if (typeof obj.bw_counter_b === 'number') usedBytes = obj.bw_counter_b
        if (typeof obj.bw_reset_day_of_month === 'number' && obj.bw_reset_day_of_month > 0) {
          expireUnix = nextResetUnix(obj.bw_reset_day_of_month)
        }
      }
    } catch {
      // 解析 kv 格式：used=123GB;total=200GB;reset=2026-07-16
      const pairs = lower.replace(/\s+/g, '').split(';').map(s => s.trim()).filter(Boolean)
      for (const kv of pairs) {
        const [k, v] = kv.split('=')
        if (!k || !v) continue
        if (k === 'used' || k === 'download') usedBytes = parseSizeToBytes(v)
        if (k === 'total') totalBytes = parseSizeToBytes(v)
        if (k === 'reset' || k === 'expire') expireUnix = toUnix(v)
      }
    }

    // 覆盖可选参数
    if (totalOpt) totalBytes = parseSizeToBytes(totalOpt)
    if (expireOpt) expireUnix = toUnix(expireOpt)

    // 兜底：若无 total 则直接不返回头，避免误导
    if (!totalBytes) return ''
    const up = 0
    const dl = usedBytes
    return `upload=${up}; download=${dl}; total=${totalBytes}; expire=${expireUnix}`
  } catch {
    return ''
  }
}

function parseSizeToBytes(v: string): number {
  const m = v.match(/([0-9.]+)\s*(kb|mb|gb|tb|b)?/i)
  if (!m) return 0
  const num = parseFloat(m[1])
  const unit = (m[2] || 'b').toLowerCase()
  const map: Record<string, number> = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 }
  return Math.round(num * (map[unit] || 1))
}

function toUnix(v: string): number {
  // 若是数字直接返回；否则按日期解析
  if (/^\d+$/.test(v)) return parseInt(v, 10)
  const d = new Date(v)
  if (!isNaN(d.getTime())) return Math.floor(d.getTime() / 1000)
  return 0
}

/**
 * 计算下一个重置日的 unix 秒（本地时区）
 */
function nextResetUnix(dayOfMonth: number): number {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth()
  const targetThisMonth = new Date(year, month, dayOfMonth, 0, 0, 0)
  const target = targetThisMonth.getTime() > now.getTime()
    ? targetThisMonth
    : new Date(year, month + 1, dayOfMonth, 0, 0, 0)
  return Math.floor(target.getTime() / 1000)
}

/**
 * 构建供 YAML 内展示的用量标签，如："124.79 G | 200.00 G"
 */
function buildUsageLabel(raw: string): string {
  try {
    const obj = JSON.parse(raw)
    if (typeof obj.monthly_bw_limit_b === 'number' && typeof obj.bw_counter_b === 'number') {
      const used = obj.bw_counter_b
      const total = obj.monthly_bw_limit_b
      return `${formatToG(used)} | ${formatToG(total)}`
    }
  } catch {}
  // 兼容 kv 文本（used/total）
  const lower = raw.trim().toLowerCase()
  const pairs = lower.replace(/\s+/g, '').split(';').map(s => s.trim()).filter(Boolean)
  let usedBytes = 0
  let totalBytes = 0
  for (const kv of pairs) {
    const [k, v] = kv.split('=')
    if (k === 'used' || k === 'download') usedBytes = parseSizeToBytes(v)
    if (k === 'total') totalBytes = parseSizeToBytes(v)
  }
  if (totalBytes) return `${formatToG(usedBytes)} | ${formatToG(totalBytes)}`
  return ''
}

function formatToG(bytes: number): string {
  const g = bytes / 1_000_000_000
  return `${g.toFixed(2)} G`
}

/**
 * API 路由：将 JMS 订阅链接内容转换为指定客户端的订阅输出
 * 目前支持：client=clash-meta（输出 YAML）
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const client = (searchParams.get('client') || 'clash-meta').toLowerCase()
    const url = searchParams.get('url')
    const links = searchParams.get('links')
    const bw = searchParams.get('bw')
    const bwTotal = searchParams.get('total')
    const bwExpire = searchParams.get('expire')
    const debug = searchParams.get('debug')

    if (!url && !links) {
      return new Response('缺少参数：url 或 links', { status: 400 })
    }

    // 拉取并解析 JMS 的订阅内容或手动服务链接
    const nodes = links
      ? parseRawServiceLinks(links)
      : await fetchAndParseJms(url as string)

    // 基于 server 的 IP 获取国家，并将节点名统一渲染为：国旗 + 国家名
    const enriched = await enrichNodesWithGeo(nodes)

    if (debug === 'raw') {
      // 调试输出：仅返回解析到的节点 JSON
      return new Response(JSON.stringify(nodes, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      })
    }

    if (debug === 'body' && url) {
      const fetched = await (await fetch(url)).text()
      return new Response(fetched, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      })
    }

    if (debug === 'ss-test') {
      if (!url) {
        return new Response('ss-test 需要提供 url 参数', { status: 400 })
      }
      const fetched = await (await fetch(url)).text()
      const firstLine = fetched.trim().split(/\r?\n/)[0]
      const raw = firstLine.startsWith('ss://') ? firstLine : `ss://${firstLine}`
      const { parseSS, tryDecodeBase64UrlSafe } = await import('../../../lib/jms')
      const work = raw.slice('ss://'.length)
      const decoded = tryDecodeBase64UrlSafe(work)
      const examine = decoded || work
      const node = parseSS(raw)
      const detail = {
        raw,
        examine,
        node
      }
      return new Response(JSON.stringify(detail, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      })
    }

    const buildRawListText = (list: typeof enriched) => list.map((n) => {
        if (n.type === 'ss') {
          const cred = Buffer.from(`${n.cipher}:${n.password}@${n.server}:${n.port}`).toString('base64')
          return `ss://${cred}#${encodeURIComponent(n.name)}`
        }
        if (n.type === 'ssr') {
          // 简化 ssr 输出
          const base = `${n.server}:${n.port}:${n.protocol || 'origin'}:${n.cipher || 'aes-256-cfb'}:${n.obfs || 'plain'}:${Buffer.from(n.password).toString('base64')}`
          const params: string[] = []
          if (n.obfsParam) params.push(`obfsparam=${Buffer.from(n.obfsParam).toString('base64')}`)
          if (n.protocolParam) params.push(`protoparam=${Buffer.from(n.protocolParam).toString('base64')}`)
          params.push(`remarks=${Buffer.from(n.name).toString('base64')}`)
          return `ssr://${Buffer.from(base).toString('base64')}/?${params.join('&')}`
        }
        if (n.type === 'vmess') {
          const obj: any = {
            v: '2', ps: n.name, add: n.server, port: String(n.port), id: n.uuid,
            net: n.network || 'tcp', type: 'none', host: n.wsHost || '', path: n.wsPath || '/', tls: n.tls ? 'tls' : 'none', sni: n.sni || ''
          }
          return `vmess://${Buffer.from(JSON.stringify(obj)).toString('base64')}`
        }
        return ''
      }).filter(Boolean).join('\n')

    if (client === 'v2ray') {
      // v2rayN 订阅：整体 Base64 编码的多行链接列表
      const text = buildRawListText(enriched)
      const b64 = Buffer.from(text, 'utf-8').toString('base64')
      return new Response(b64, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
    }

    if (client === 'clash' || client === 'clash-meta') {
      let usageLabel = ''
      if (bw) {
        try {
          const resp = await fetch(bw)
          const text = await resp.text()
          usageLabel = buildUsageLabel(text)
        } catch (e) {
          console.warn('带宽计数器用量标签生成失败', e)
        }
      }

      const filtered = client === 'clash' ? enriched.filter((n) => n.type !== 'ssr') : enriched
      const yamlText = buildClashMetaYaml(filtered, { usageLabel })
      const headers: Record<string, string> = {
        'Content-Type': 'text/yaml; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Nodes': String(nodes.length)
      }
      if (bw) {
        try {
          const resp = await fetch(bw)
          const text = await resp.text()
          const infoHeader = buildSubscriptionUserinfoHeader(text, bwTotal || undefined, bwExpire || undefined)
          if (infoHeader) headers['Subscription-Userinfo'] = infoHeader
        } catch (e) {
          console.warn('带宽计数器解析失败', e)
        }
      }
      return new Response(yamlText, { status: 200, headers })
    }

    return new Response('不支持的客户端类型', { status: 400 })
  } catch (err: any) {
    console.error('转换订阅失败', err)
    return new Response('转换订阅失败', { status: 500 })
  }
}
/**
 * 为节点填充地理信息并重写名称：国旗 + 国家名
 */
async function enrichNodesWithGeo(nodes: ReturnType<typeof parseRawServiceLinks> | Awaited<ReturnType<typeof fetchAndParseJms>>): Promise<typeof nodes> {
  const results = await Promise.all(nodes.map(async (n) => {
    try {
      const { country, countryCode } = await resolveServerCountry(n.server)
      if (country && countryCode) {
        console.info('节点地理信息', n.server, countryCode, country)
        return { ...n, country, countryCode }
      }
    } catch (e) {
      // 忽略地理解析失败
    }
    return n
  }))
  return results
}

/**
 * 解析 server 的国家：域名先 DNS 解析到 IP，再用 ip-api 获取国家信息
 */
async function resolveServerCountry(server: string): Promise<{ country?: string, countryCode?: string }> {
  const ip = await resolveToIp(server)
  if (!ip) return {}
  if (geoCache.has(ip)) return geoCache.get(ip) || {}
  // 优先 ipapi.co（https），失败再尝试 ip-api（http）
  try {
    const res1 = await fetch(`https://ipapi.co/${ip}/json/`, { cache: 'no-store' })
    const j1 = await res1.json()
    if (j1 && j1.country_name && j1.country_code) {
      const val = { country: j1.country_name as string, countryCode: j1.country_code as string }
      geoCache.set(ip, val)
      console.info('IP 地理解析成功(ipapi)', ip, val)
      return val
    }
  } catch (e) {
    console.warn('ipapi 解析失败', e)
  }
  try {
    const res2 = await fetch(`http://ip-api.com/json/${ip}?fields=status,country,countryCode`, { cache: 'no-store' })
    const j2 = await res2.json()
    if (j2 && j2.status === 'success') {
      const val = { country: j2.country as string, countryCode: j2.countryCode as string }
      geoCache.set(ip, val)
      console.info('IP 地理解析成功(ip-api)', ip, val)
      return val
    }
  } catch (e) {
    console.warn('ip-api 解析失败', e)
  }
  return {}
}

/**
 * 解析域名到 IPv4/IPv6
 */
async function resolveToIp(server: string): Promise<string | ''> {
  // 若已经是 IP
  if (/^\d+\.\d+\.\d+\.\d+$/.test(server)) return server
  if (/^[0-9a-f:]+$/i.test(server)) return server
  try {
    const dnsRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(server)}&type=A`, { cache: 'no-store' })
    const json = await dnsRes.json()
    if (json && Array.isArray(json.Answer) && json.Answer.length) {
      const a = json.Answer.find((x: any) => x.data)
      if (a && a.data) return a.data
    }
  } catch {}
  try {
    const dnsRes6 = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(server)}&type=AAAA`, { cache: 'no-store' })
    const json6 = await dnsRes6.json()
    if (json6 && Array.isArray(json6.Answer) && json6.Answer.length) {
      const a6 = json6.Answer.find((x: any) => x.data)
      if (a6 && a6.data) return a6.data
    }
  } catch {}
  console.warn('DNS 解析失败，使用原始 server', server)
  return ''
}

/** 将国家码转为国旗 emoji */
function flagEmoji(cc: string): string {
  if (!cc || cc.length !== 2) return ''
  const A = 0x1F1E6
  const code = cc.toUpperCase()
  const first = A + (code.charCodeAt(0) - 65)
  const second = A + (code.charCodeAt(1) - 65)
  return String.fromCodePoint(first) + String.fromCodePoint(second)
}
const geoCache = new Map<string, { country?: string; countryCode?: string }>()
