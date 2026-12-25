import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { AppSDK } from '../../shared/contracts.ts'

type Props = { self: AppSDK['self'] }

// 标准 BrowserRouter。没有 window 参数、basename、MemoryRouter 或 Freelog 路由适配器。
export function PluginPages(props: Props) {
  return <BrowserRouter><Pages {...props} /></BrowserRouter>
}

function Pages({ self }: Props) {
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const index = window.history.state?.idx ?? 0
  return <section className="plugin-pages" aria-label={self.articleName + '的路由'}>
    <div className="line">
      <span>React Router <code data-local-path={pathname}>{pathname}{search}{hash}</code></span>
      <div>
        <button aria-label="插件后退" disabled={index <= 0} onClick={() => navigate(-1)}>←</button>
        <button aria-label="插件前进" disabled={index + 1 >= window.history.length} onClick={() => navigate(1)}>→</button>
      </div>
    </div>
    <div className="plugin-links">
      <button aria-current={pathname === '/' ? 'page' : undefined} onClick={() => navigate('/')}>概览</button>
      <button aria-current={pathname === '/version' ? 'page' : undefined} onClick={() => navigate('/version')}>版本信息</button>
      <button aria-current={pathname === '/parent' ? 'page' : undefined} onClick={() => navigate('/parent')}>父级依赖</button>
    </div>
    <div className="version">
      <Routes>
        <Route path="/" element={<>NID {self.nid} · v{self.version}</>} />
        <Route path="/version" element={<>版本 ID　{self.versionId}　<Link replace to="?tab=build#id">构建</Link></>} />
        <Route path="/parent" element={<>父 NID　{self.parentNid} → {self.nid}</>} />
        <Route path="*" element={<>未知页面 <Link to="/">返回</Link></>} />
      </Routes>
    </div>
  </section>
}
