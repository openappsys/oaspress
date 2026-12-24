/**
 * Vite HMR 客户端 API 的最小本地声明（仅 dev 存在；build 时 Vite 会把
 * `import.meta.hot` 静态替换为 undefined，相关代码整块消除，无产物副作用）。
 * 用本地声明而非 `vite/client`：示例站类型环境不依赖 Vite 包。
 */
interface ImportMetaHot {
  /** 监听 dev server 通过 `server.ws.send({ type: 'custom', event })` 推送的事件。 */
  on(event: string, listener: (data: unknown) => void): void
  off(event: string, listener: (data: unknown) => void): void
}

interface ImportMeta {
  readonly hot?: ImportMetaHot
}
