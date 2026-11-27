/**
 * 根组件 — 路由配置
 *
 * 定义应用的所有页面路由：
 * - "/" — 池子列表页，浏览所有质押池
 * - "/pool/:poolPubkey" — 池子详情页，执行质押/赎回/领取等操作
 * - "/admin" — 管理员面板，修改费率/暂停/转移管理员等
 *
 * 所有页面都包裹在 Layout 组件中，提供统一的导航栏和页脚。
 *
 * 路由参数说明：
 * - poolPubkey 是池子的链上地址（Base58 编码），通过 URL 传递
 * - PoolDetail 组件内部会将字符串解析为 PublicKey
 */
import { Routes, Route } from "react-router-dom";
import Layout from "./components/Layout";
import PoolList from "./components/PoolList";
import PoolDetail from "./components/PoolDetail";
import AdminPanel from "./components/AdminPanel";
import { useOnChainNotifications } from "./hooks/useOnChainNotifications";

export default function App() {
  useOnChainNotifications();

  return (
    <Layout>
      <Routes>
        {/* 首页：池子列表 + 创建池子入口 */}
        <Route path="/" element={<PoolList />} />
        {/* 池子详情：URL 中的 poolPubkey 会被 useParams 解析 */}
        <Route path="/pool/:poolPubkey" element={<PoolDetail />} />
        {/* 管理员面板：需要钱包是池子 admin 才能操作 */}
        <Route path="/admin" element={<AdminPanel />} />
      </Routes>
    </Layout>
  );
}
