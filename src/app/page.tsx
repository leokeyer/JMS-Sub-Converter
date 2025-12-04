"use client"
import React, { useMemo, useState } from 'react'
import { DEFAULT_BACKEND } from '../lib/config'

/**
 * 首页：提供 JMS 订阅链接输入与客户端选择，并生成可一键导入的订阅 URL
 */
export default function HomePage() {
  // 用户输入的 JMS 订阅链接
  const [jmsUrl, setJmsUrl] = useState('')
  // 手动输入的服务链接（多行，支持 ss/ssr/vmess）
  const [manualLinks, setManualLinks] = useState('')
  // 来源类型：订阅 URL 或 手动链接
  const [sourceType, setSourceType] = useState<'url' | 'links'>('url')
  // 选择的客户端类型，目前支持 Clash Meta
  const [client, setClient] = useState<'clash' | 'v2ray'>('clash')
  // 生成的订阅导入链接
  const [resultUrl, setResultUrl] = useState<string>('')
  // 错误消息显示
  const [errorMsg, setErrorMsg] = useState<string>('')
  // 带宽计数器链接（与订阅一起用于生成动态用量）
  const [bwUrl, setBwUrl] = useState('')
  // 后端固定为本项目 API
  const [backend] = useState<string>(DEFAULT_BACKEND)
  // 已移除总量/到期输入，统一从计数器接口动态获取
  // 订阅预览内容
  const [preview, setPreview] = useState('')
  const [copied, setCopied] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isPreviewing, setIsPreviewing] = useState(false)

  /**
   * 计算当前站点的基础地址，用于拼接 API 订阅链接
   */
  const baseOrigin = useMemo(() => {
    if (typeof window !== 'undefined') {
      return window.location.origin
    }
    return ''
  }, [])

  /**
   * 点击生成按钮时，拼接后端 API 的订阅链接
   */
  const handleGenerate = async () => {
    if (isGenerating) return
    try {
      setIsGenerating(true)
      setErrorMsg('')
      let url = ''
      if (sourceType === 'url') {
        if (!jmsUrl) {
          setErrorMsg('请输入有效的 JMS 订阅链接')
          return
        }
        const encoded = encodeURIComponent(jmsUrl)
        const base = backend.startsWith('http') ? backend : `${baseOrigin}${backend}`
        url = `${base}?client=${client}&url=${encoded}`
      } else {
        if (!manualLinks.trim()) {
          setErrorMsg('请输入至少一行 ss/ssr/vmess 服务链接')
          return
        }
        const encoded = encodeURIComponent(manualLinks)
        const base2 = backend.startsWith('http') ? backend : `${baseOrigin}${backend}`
        url = `${base2}?client=${client}&links=${encoded}`
      }
      if (bwUrl.trim()) {
        url += `&bw=${encodeURIComponent(bwUrl.trim())}`
      }
      setResultUrl(url)
    } catch (err) {
      console.error('生成订阅链接失败', err)
      setErrorMsg('生成订阅链接失败，请检查输入')
    } finally {
      setIsGenerating(false)
    }
  }

  // 已移除单独获取带宽按钮

  return (
    <div style={{ maxWidth: 880, margin: '40px auto', padding: '0 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>JMS 订阅转换器</h1>
        <span style={{ padding: '6px 10px', borderRadius: 12, background: '#111', color: '#fff', fontSize: 12 }}>Beta</span>
      </div>
      <p style={{ color: '#555' }}>
        将 JustMySocks 提供的订阅或服务链接，转换为客户端可直接导入的订阅链接。目前支持：Clash Meta。默认后端可在下方修改（借鉴 sub-web 的 .env 切换后端方式）。
      </p>

      {/* 后端地址输入已移除，统一使用内置 API */}

      <div style={{ marginTop: 24, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
        <div style={{ marginBottom: 16 }}>
          <label htmlFor="bw-url">带宽计数器链接（可选）</label>
          <input
            id="bw-url"
            type="text"
            placeholder="https://justmysocksX.net/members/getbwcounter.php?service=...&id=..."
            value={bwUrl}
            onChange={(e) => setBwUrl(e.target.value)}
            style={{ width: '100%', padding: 12, marginTop: 8, borderRadius: 8, border: '1px solid #ccc' }}
          />
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <label>
            <input type="radio" checked={sourceType === 'url'} onChange={() => setSourceType('url')} />
            <span style={{ marginLeft: 6 }}>订阅 URL</span>
          </label>
          <label>
            <input type="radio" checked={sourceType === 'links'} onChange={() => setSourceType('links')} />
            <span style={{ marginLeft: 6 }}>手动服务链接</span>
          </label>
        </div>

        {sourceType === 'url' ? (
          <div style={{ marginTop: 12 }}>
            <label htmlFor="jms-url">JMS 订阅链接</label>
            <input
              id="jms-url"
              type="text"
              placeholder="粘贴 JMS 订阅链接，例如：https://justmysocksXXXX/subscr"
              value={jmsUrl}
              onChange={(e) => setJmsUrl(e.target.value)}
              style={{ width: '100%', padding: 12, marginTop: 8, borderRadius: 8, border: '1px solid #ccc' }}
            />
          </div>
        ) : (
          <div style={{ marginTop: 12 }}>
            <label htmlFor="manual-links">服务链接（多行，支持 ss/ssr/vmess）</label>
            <textarea
              id="manual-links"
              rows={6}
              placeholder={`每行一个链接，例如：\nss://...\nvmess://...`}
              value={manualLinks}
              onChange={(e) => setManualLinks(e.target.value)}
              style={{ width: '100%', padding: 12, marginTop: 8, borderRadius: 8, border: '1px solid #ccc', fontFamily: 'monospace' }}
            />
          </div>
        )}
      </div>

      <div style={{ marginTop: 16 }}>
        <label htmlFor="client">客户端</label>
        <select
          id="client"
          value={client}
          onChange={(e) => setClient(e.target.value as any)}
          style={{ width: '100%', padding: 12, marginTop: 8, borderRadius: 8, border: '1px solid #999', background: '#f9fafb' }}
        >
          <option value="clash">Clash</option>
          <option value="v2ray">V2Ray</option>
        </select>
      </div>

      <div style={{ marginTop: 24, display: 'flex', gap: 12 }}>
        <button
          onClick={handleGenerate}
          disabled={isGenerating}
          style={{ padding: '10px 16px', borderRadius: 8, border: '1px solid #333', background: isGenerating ? '#e5e7eb' : '#fff', color: isGenerating ? '#9ca3af' : '#111', cursor: isGenerating ? 'not-allowed' : 'pointer' }}
        >
          {isGenerating ? '生成中…' : '生成订阅链接'}
        </button>
        {resultUrl && (
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(resultUrl)
                setCopied(true)
                setTimeout(() => setCopied(false), 1800)
              } catch (e) {
                console.error('复制失败', e)
              }
            }}
            style={{ padding: '10px 16px', borderRadius: 8, border: '1px solid #333', background: '#111', color: '#fff' }}
          >
            复制订阅链接
          </button>
        )}
        {resultUrl && (
          <button
            onClick={async () => {
              if (isPreviewing) return
              try {
                setIsPreviewing(true)
                const resp = await fetch(resultUrl)
                const text = await resp.text()
                setPreview(text)
              } catch (e) {
                console.error('预览失败', e)
              } finally {
                setIsPreviewing(false)
              }
            }}
            disabled={isPreviewing}
            style={{ padding: '10px 16px', borderRadius: 8, border: '1px solid #333', background: isPreviewing ? '#e5e7eb' : '#fff', color: isPreviewing ? '#9ca3af' : '#111', cursor: isPreviewing ? 'not-allowed' : 'pointer' }}
          >
            {isPreviewing ? '预览中…' : '预览 YAML'}
          </button>
        )}
      </div>

      {errorMsg && (
        <div style={{ marginTop: 12, color: '#c00' }}>{errorMsg}</div>
      )}

      {resultUrl && (
        <div style={{ marginTop: 16, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <div style={{ fontWeight: 600 }}>订阅导入 URL</div>
          <pre
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(resultUrl)
                setCopied(true)
                setTimeout(() => setCopied(false), 1800)
              } catch (e) {
                console.error('复制失败', e)
              }
            }}
            title="点击复制"
            style={{ cursor: 'pointer', whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#f6f6f6', padding: 12, borderRadius: 8 }}
          >
            {resultUrl}
          </pre>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(resultUrl)
                setCopied(true)
                setTimeout(() => setCopied(false), 1800)
              } catch (e) {
                console.error('复制失败', e)
              }
            }}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#f9fafb' }}
          >
            复制 URL
          </button>
          {copied && (
            <div style={{ marginTop: 8, padding: '8px 10px', background: '#ecfeff', color: '#0369a1', border: '1px solid #a5f3fc', borderRadius: 8 }}>
              已复制到剪贴板
            </div>
          )}
          {preview && (
            <div style={{ marginTop: 12 }}>
              <div>订阅预览：</div>
              <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#f6f6f6', padding: 12, borderRadius: 8 }}>
                {preview}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* 带宽计数器区域已上移并简化，不再显示独立按钮与结果 */}
    </div>
  )
}
