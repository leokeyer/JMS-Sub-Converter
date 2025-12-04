import YAML from 'yaml'

/**
 * 通用的节点描述结构，用于从 ss/ssr 链接解析出的信息
 */
export interface NodeItem {
  name: string
  type: 'ss' | 'ssr' | 'vmess'
  server: string
  port: number
  cipher?: string
  password: string
  // ssr 专用
  protocol?: string
  obfs?: string
  obfsParam?: string
  protocolParam?: string
  udp?: boolean
  // vmess 专用
  uuid?: string
  tls?: boolean
  sni?: string
  network?: 'tcp' | 'ws' | 'h2' | 'http' | 'grpc' | 'quic' | string
  wsPath?: string
  wsHost?: string
  alpn?: string[]
  // 位置标识
  country?: string
  countryCode?: string
}

/**
 * 从远端 JMS 订阅地址抓取内容，并解析为节点列表
 * 说明：JMS 的订阅通常为 Base64 编码的多行 ss/ssr 链接
 */
export async function fetchAndParseJms(jmsUrl: string): Promise<NodeItem[]> {
  const res = await fetch(jmsUrl)
  if (!res.ok) {
    console.error('拉取 JMS 订阅失败', res.status, res.statusText)
    throw new Error('拉取 JMS 订阅失败')
  }
  const text = await res.text()
  // 订阅主体常为 Base64 文本；若不是 Base64，则回退为原文
  const maybeDecoded = tryDecodeBase64UrlSafe(text.trim())
  const decoded = maybeDecoded || text.trim()
  // 拆分每一行链接
  const lines = decoded.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  console.info('订阅行数', lines.length)
  const nodes: NodeItem[] = []
  for (const line of lines) {
    console.info('处理订阅行', line)
    if (line.startsWith('ss://')) {
      const n = parseSS(line)
      if (!n) console.warn('SS 解析失败')
      if (n) nodes.push(n)
    } else if (line.startsWith('ssr://')) {
      const n = parseSSR(line)
      if (!n) console.warn('SSR 解析失败')
      if (n) nodes.push(n)
    } else if (line.startsWith('vmess://')) {
      const n = parseVMess(line)
      if (!n) console.warn('VMess 解析失败')
      if (n) nodes.push(n)
    } else {
      // 非预期行，忽略
    }
  }
  return nodes
}

/**
 * 构建 Clash Meta 可用的 YAML 文本
 * 说明：对 ss/ssr 节点均进行转换，输出 proxies、proxy-groups 与简单规则
 */
export function buildClashMetaYaml(nodes: NodeItem[], opts?: { usageLabel?: string }): string {
  const proxies = nodes.map((n) => {
    let displayName = n.name
    // 计算国家前缀（优先使用解析到的国家信息）
    let prefix = ''
    if (n.country) {
      const flag = flagForName(n.country) || ''
      prefix = `${flag ? flag + ' ' : ''}${n.country}`
    } else {
      const flag2 = flagForName(n.name)
      const cc2 = countryFromName(n.name)
      const ccName2 = countryNameFromCode(cc2)
      if (flag2 && cc2) prefix = `${flag2} ${ccName2}`
      else if (flag2) prefix = `${flag2}`
    }
    // 若名称未包含旗帜，则在前面追加国家信息
    const hasFlag = /\p{RI}/u.test(displayName) || /[\u{1F1E6}-\u{1F1FF}]/u.test(displayName)
    if (prefix && !hasFlag) {
      displayName = `${prefix} ${displayName}`
    }
    if (n.type === 'ss') {
      return {
        name: displayName,
        type: 'ss',
        server: n.server,
        port: n.port,
        cipher: n.cipher || 'aes-256-gcm',
        password: n.password,
        udp: true
      }
    }
    if (n.type === 'ssr') {
      return {
        name: displayName,
        type: 'ssr',
        server: n.server,
        port: n.port,
        cipher: n.cipher || 'aes-256-cfb',
        password: n.password,
        protocol: n.protocol || 'origin',
        obfs: n.obfs || 'plain',
        'obfs-param': n.obfsParam || '',
        'protocol-param': n.protocolParam || '',
        udp: n.udp ?? true
      }
    }
    // vmess（Clash Meta 支持）
    const base: any = {
      name: displayName,
      type: 'vmess',
      server: n.server,
      port: n.port,
      uuid: n.uuid,
      cipher: 'auto',
      alterId: 0,
      'skip-cert-verify': true
    }
    if (n.tls) base.tls = true
    if (n.sni) base.servername = n.sni
    if (n.network) base.network = n.network
    if (n.network === 'ws') {
      base['ws-opts'] = {
        path: n.wsPath || '/',
        headers: n.wsHost ? { Host: n.wsHost } : undefined
      }
    }
    if (n.alpn && n.alpn.length > 0) base.alpn = n.alpn
    return base
  })

  const allNames = proxies.map((p) => p.name)

  const usageLabel = opts?.usageLabel ? ` (${opts.usageLabel})` : ''
  const mainGroupName = `🚀 节点选择${usageLabel}`
  const autoGroupName = 'AUTO'
  const config: any = {
    port: 7890,
    'socks-port': 7891,
    'allow-lan': true,
    mode: 'Rule',
    'log-level': 'info',
    proxies,
    'proxy-groups': [
      {
        name: autoGroupName,
        type: 'url-test',
        url: 'http://www.gstatic.com/generate_204',
        interval: 300,
        tolerance: 100,
        proxies: allNames
      },
      {
        name: mainGroupName,
        type: 'select',
        proxies: [autoGroupName, 'DIRECT', ...allNames]
      }
    ],
    rules: [
      `MATCH,${mainGroupName}`
    ]
  }

  return YAML.stringify(config)
}

/**
 * 解析 ss:// 链接，支持 Base64 与明文两种格式
 * 参考：部分提供商的 ss 链接可能以 Base64 封装整体或仅凭证段
 */
export function parseSS(link: string): NodeItem | null {
  try {
    // 去掉前缀
    const raw = link.slice('ss://'.length)
    // 先拆分 name 与参数段
    const [beforeHash, namePart] = splitOnce(raw, ['#'])
    const [baseAndHost] = splitOnce(beforeHash, ['?'])

    // 如果包含 '@'，说明是明文格式 method:password@host:port
    if (baseAndHost.includes('@')) {
      const m = baseAndHost.match(/^(?<method>[^:]+):(?<password>[^@]+)@(?<host>[^:]+):(?<port>\d+)$/)
      if (!m || !m.groups) throw new Error('SS 明文解析失败')
      const { method, password, host, port } = m.groups as any
      return {
        name: namePart || 'SS 节点',
        type: 'ss',
        server: host,
        port: Number(port),
        cipher: method,
        password
      }
    }

    // 否则尝试将 baseAndHost 作为 Base64 解析出 method:password@host:port
    const decoded = tryDecodeBase64UrlSafe(baseAndHost)
    if (!decoded) throw new Error('SS Base64 解析失败')
    const m2 = decoded.match(/^(?<method>[^:]+):(?<password>[^@]+)@(?<host>[^:]+):(?<port>\d+)$/)
    if (!m2 || !m2.groups) throw new Error('SS Base64 格式不匹配')
    const { method, password, host, port } = m2.groups as any
    return {
      name: namePart || 'SS 节点',
      type: 'ss',
      server: host,
      port: Number(port),
      cipher: method,
      password
    }
  } catch (e) {
    console.warn('解析 SS 链接失败', e)
    return null
  }
}

/**
 * 解析 ssr:// 链接
 * 说明：ssr:// 后整体为 Base64，解码后为 host:port:protocol:method:obfs:base64pass/?params
 */
export function parseSSR(link: string): NodeItem | null {
  try {
    const raw = link.slice('ssr://'.length)
    const decoded = decodeBase64Safe(raw)
    // 解码后通常形如：host:port:protocol:method:obfs:base64pass/?params
    const [beforeParams, paramsStr] = splitOnce(decoded, ['/?', '?'])
    const [host, portStr, protocol, method, obfs, base64Pass] = beforeParams.split(':')
    const port = Number(portStr)
    const password = decodeBase64Safe(base64Pass)

    let name = 'SSR 节点'
    let obfsParam = ''
    let protocolParam = ''

    if (paramsStr) {
      const paramPairs = paramsStr.replace(/^\?/, '').split('&')
      for (const kv of paramPairs) {
        const [k, v] = kv.split('=')
        if (k === 'remarks' && v) name = decodeBase64Safe(v)
        if (k === 'group' && v) {
          // 可忽略 group
        }
        if (k === 'obfsparam' && v) obfsParam = decodeBase64Safe(v)
        if (k === 'protoparam' && v) protocolParam = decodeBase64Safe(v)
        if (k === 'udp' && v) {
          // 兼容标记
        }
      }
    }

    return {
      name,
      type: 'ssr',
      server: host,
      port,
      cipher: method,
      password,
      protocol,
      obfs,
      obfsParam,
      protocolParam,
      udp: true
    }
  } catch (e) {
    console.warn('解析 SSR 链接失败', e)
    return null
  }
}

/**
 * 解析 vmess:// 链接
 * 说明：vmess:// 后通常为 Base64(JSON)。JSON 常见字段：
 * { v, ps, add, port, id, aid, net, type, host, path, tls, sni, alpn }
 */
export function parseVMess(link: string): NodeItem | null {
  try {
    const raw = link.slice('vmess://'.length)
    const decoded = decodeBase64Safe(raw)
    const obj = JSON.parse(decoded)
    const name = obj.ps || 'VMess 节点'
    const server = obj.add || obj.host || ''
    const port = Number(obj.port || 443)
    const uuid = obj.id
    const network = obj.net || 'tcp'
    const tls = (obj.tls || '').toLowerCase() === 'tls'
    const sni = obj.sni || obj.host || ''
    const wsPath = obj.path || '/'
    const wsHost = obj.host || ''
    const alpn = Array.isArray(obj.alpn) ? obj.alpn : (obj.alpn ? String(obj.alpn).split(',').map((s: string) => s.trim()).filter(Boolean) : undefined)

    if (!server || !uuid || !port) throw new Error('VMess 关键字段缺失')

    const country = countryFromName(name)
    return {
      name,
      type: 'vmess',
      server,
      port,
      password: '',
      uuid,
      network,
      tls,
      sni,
      wsPath: network === 'ws' ? wsPath : undefined,
      wsHost: network === 'ws' ? wsHost : undefined,
      alpn,
      country
    }
  } catch (e) {
    console.warn('解析 VMess 链接失败', e)
    return null
  }
}

/**
 * 解析原始多行服务链接文本（手动输入），支持 ss/ssr/vmess
 */
export function parseRawServiceLinks(rawText: string): NodeItem[] {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  console.info('手动服务链接行数', lines.length)
  const nodes: NodeItem[] = []
  for (const line of lines) {
    if (line.startsWith('ss://')) {
      const n = parseSS(line)
      if (n) nodes.push(n)
    } else if (line.startsWith('ssr://')) {
      const n = parseSSR(line)
      if (n) nodes.push(n)
    } else if (line.startsWith('vmess://')) {
      const n = parseVMess(line)
      if (n) nodes.push(n)
    } else {
      console.warn('未知服务链接前缀', line)
    }
  }
  return nodes
}

/**
 * 基于名称推测国家并返回旗帜 emoji
 */
function flagForName(name: string): string {
  const n = name.toLowerCase()
  const map: Record<string, string> = {
    'hong kong': '🇭🇰',
    'hk': '🇭🇰',
    'japan': '🇯🇵',
    'jp': '🇯🇵',
    'united states': '🇺🇸',
    'usa': '🇺🇸',
    'us': '🇺🇸',
    'singapore': '🇸🇬',
    'sg': '🇸🇬',
    'taiwan': '🇹🇼',
    'tw': '🇹🇼',
    'germany': '🇩🇪',
    'de': '🇩🇪',
    'united kingdom': '🇬🇧',
    'uk': '🇬🇧'
  }
  for (const k of Object.keys(map)) {
    if (n.includes(k)) return map[k]
  }
  return ''
}

function countryFromName(name: string): string | undefined {
  const n = name.toLowerCase()
  if (n.includes('hong kong') || n.includes('hk')) return 'HK'
  if (n.includes('japan') || n.includes('jp')) return 'JP'
  if (n.includes('singapore') || n.includes('sg')) return 'SG'
  if (n.includes('united states') || n.includes('usa') || n.includes('us')) return 'US'
  if (n.includes('taiwan') || n.includes('tw')) return 'TW'
  if (n.includes('germany') || n.includes('de')) return 'DE'
  if (n.includes('united kingdom') || n.includes('uk')) return 'UK'
  return undefined
}

function countryNameFromCode(code?: string): string | '' {
  const map: Record<string, string> = {
    HK: 'Hong Kong',
    JP: 'Japan',
    SG: 'Singapore',
    US: 'United States',
    TW: 'Taiwan',
    DE: 'Germany',
    UK: 'United Kingdom'
  }
  return code ? (map[code] || '') : ''
}

/**
 * 安全解码 Base64（兼容 URL-safe 变体），失败则抛错
 */
function decodeBase64Safe(str: string): string {
  const norm = normalizeBase64(str)
  const buf = Buffer.from(norm, 'base64')
  return buf.toString('utf-8')
}

/**
 * 尝试解码 Base64，失败则返回空字符串（用于探测是否是 Base64）
 */
export function tryDecodeBase64UrlSafe(str: string): string {
  try {
    // 基本校验：仅包含 Base64 字符且长度非 1 mod 4
    const basicOk = /^[A-Za-z0-9+/_-]+={0,2}$/.test(str) && str.length % 4 !== 1
    if (!basicOk) return ''
    const decoded = decodeBase64Safe(str)
    // 反向编码校验，避免误判明文为 Base64
    const norm = normalizeBase64(str)
    const reencoded = Buffer.from(decoded, 'utf-8').toString('base64')
    if (reencoded === norm || reencoded === norm.replace(/=+$/, '')) {
      return decoded
    }
    return ''
  } catch {
    return ''
  }
}

/**
 * 规范化 Base64 字符串：填充 = 并替换 URL-safe 字符
 */
function normalizeBase64(str: string): string {
  let s = str.replace(/-/g, '+').replace(/_/g, '/')
  const pad = s.length % 4
  if (pad) s += '='.repeat(4 - pad)
  return s
}

/**
 * 将字符串按第一个出现的分隔符拆分为两部分
 */
function splitOnce(input: string, seps: [string] | string[]): [string, string] {
  for (const sep of seps) {
    const idx = input.indexOf(sep)
    if (idx >= 0) {
      return [input.slice(0, idx), input.slice(idx + sep.length)]
    }
  }
  return [input, '']
}
