/**
 * 读取前端默认后端（借鉴 sub-web 通过 .env 切换后端的做法）
 */
export const DEFAULT_BACKEND = process.env.NEXT_PUBLIC_DEFAULT_BACKEND || '/api/convert'

