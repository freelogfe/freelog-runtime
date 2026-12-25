declare global {
  interface Window {
    __POWERED_BY_QIANKUN__?: boolean
  }
}

export interface CatalogNode {
  nid: string
  parentNid: string
  articleId: string
  articleName: string
  versionId: string
  version: string
  type: string
}

export interface GrantDecision {
  allowed: boolean
  code: number
}

export interface Catalog {
  nodeId: number
  exhibitId: string
  code: number
  nodes: CatalogNode[]
  comparison?: { exhibitId: string; partial: GrantDecision; full: GrantDecision }
}

export interface RunCatalog extends Catalog {
  id: string
  account: string
  mode: 'fixture' | 'live'
}

export interface Asset {
  name: string
  bytes: number
}

export interface PackageReport {
  assets: Asset[]
  cached: boolean
  nid: string
  versionId: string
}

export interface AppSDK {
  self: Readonly<CatalogNode & { instance: string; exhibitId: string }>
  // 展品页展示嵌套层级。插件无需接收专用路由对象。
  depth?: number
  plugins: readonly Readonly<{ nid: string; title: string }>[]
  mountPlugin(nid: string, slot: HTMLElement): Promise<() => Promise<void>>
  watchMedia(): AbortSignal
  readPackage(): Promise<PackageReport>
  readStylesheet(): Promise<ArrayBuffer>
}

export interface AppProps {
  container: HTMLElement
  sdk: AppSDK
  message?: string
}

// update 收到调用方显式传入的新属性。qiankun 只给 mount / unmount 注入容器。
export type UpdateProps = Pick<AppProps, 'sdk' | 'message'>
