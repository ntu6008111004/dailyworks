import React, { Suspense, useState } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { LayoutDashboard, CheckSquare, CalendarDays, LogOut, Menu, X, Users, UserCog, Database, ShieldCheck, NotebookTabs, ClipboardCheck, Bot, FolderOpen, Download, Bell } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBriefingNotifications } from '../hooks/useBriefingNotifications';
import { NotificationPermissionModal } from './NotificationPermissionModal';
import { InstallBanner } from './InstallBanner';
import { UpdateNotifier } from './UpdateNotifier';
import { MiniChatBot } from './MiniChatBot';
import { canAccessReportsPage } from '../utils/workReports';
import { readEnvironment } from '../utils/pwaEnvironment';
import { CATLOG_AI_ENABLED } from '../config/features';

export const Layout = () => {
  useBriefingNotifications();

  const { user, logout, getPositionName, getPositionColor } = useAuth();
  const location = useLocation();

  const navItems = [
    { name: 'หน้าภาพรวม', path: '/', icon: <LayoutDashboard size={20} /> },
    { name: 'จัดการงาน', path: '/tasks', icon: <CheckSquare size={20} /> },
    { name: 'ไทม์ไลน์งาน', path: '/timeline', icon: <CalendarDays size={20} /> }
  ];

  const perms = user?.Permissions || {};
  if (perms.canViewBriefingPage || user?.Role === 'Admin') {
    navItems.splice(2, 0, { name: 'บรีฟงาน', path: '/briefing', icon: <NotebookTabs size={20} /> });
  }

  if (user?.Role === 'Admin' || user?.Role === 'Head') {
    navItems.splice(3, 0, { name: 'ตรวจงานบรีฟ', path: '/briefing/review', icon: <ClipboardCheck size={20} /> });
  }

  if (canAccessReportsPage(user)) {
    navItems.push({ name: 'ส่งสรุปงาน', path: '/reports', icon: <FolderOpen size={20} /> });
  }

  if (CATLOG_AI_ENABLED) {
    navItems.push({ name: 'CatLog AI', path: '/chatbot', icon: <Bot size={20} /> });
  }

  if (user?.Role === 'Admin' || user?.Role === 'Head') {
    navItems.push({ name: 'บุคคลในทีม', path: '/team', icon: <Users size={20} /> });
  }

  if (user?.Role === 'Admin') {
    navItems.push({ name: 'จัดการผู้ใช้งาน', path: '/admin/users', icon: <UserCog size={20} /> });
    navItems.push({ name: 'ตำแหน่งงาน', path: '/admin/masterdata', icon: <Database size={20} /> });
    navItems.push({ name: 'สิทธิ์การใช้งาน', path: '/admin/roles', icon: <ShieldCheck size={20} /> });
  }

  const [isInstalled] = useState(() => readEnvironment().standalone);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const isChatbotPage = location.pathname === '/chatbot';

  return (
    <div className="app-shell flex bg-slate-50 overflow-hidden">
      {/* Mobile Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 md:hidden transition-opacity"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`app-sidebar fixed inset-y-0 left-0 z-50 w-64 glass flex flex-col border-r border-slate-200 transform transition-transform duration-300 md:relative md:translate-x-0 ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="px-5 py-4 border-b border-slate-200/50 flex items-center justify-between">
          <Link to="/" onClick={() => setIsMobileMenuOpen(false)} aria-label="WorkLogs ไปหน้าภาพรวม">
            <img src="/brand/logo.svg" alt="WorkLogs" className="h-11 w-auto" />
          </Link>
          <button 
            onClick={() => setIsMobileMenuOpen(false)}
            className="md:hidden p-2 text-slate-500 hover:bg-slate-100 rounded-lg"
          >
            <X size={20} />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto py-4">
          <nav className="space-y-1 px-3">
            {navItems.map((item) => (
              <Link
                key={item.name}
                to={item.path}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all font-medium ${
                  location.pathname === item.path || (item.path === '/reports' && location.pathname.startsWith('/reports/'))
                    ? 'bg-blue-50 text-blue-600 shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                {item.name}
              </Link>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200/50">
          <Link 
            to="/profile"
            onClick={() => setIsMobileMenuOpen(false)}
            className="flex items-start gap-3 px-3 py-2 mb-2 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer group"
          >
            {user?.ProfileImage ? (
              <img src={user.ProfileImage} alt={user.Name} className="w-10 h-10 rounded-full object-cover border border-slate-200 group-hover:border-blue-300 transition-colors" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-lg shrink-0 group-hover:bg-blue-200 transition-colors">
                {(user?.Name || user?.name || user?.Username || 'U').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-slate-900 leading-tight line-clamp-2 whitespace-normal break-words group-hover:text-blue-700 transition-colors">
                {user?.Name || user?.name || user?.Username || 'ผู้ใช้งาน'}
              </p>
              {(user?.Position || user?.position) && (
                  <div className={`mt-1 inline-flex px-2 py-0.5 rounded-full text-xs font-medium uppercase tracking-wider ${getPositionColor(user?.Position || user?.position)}`}>
                    {getPositionName(user?.Position || user?.position)}
                  </div>
              )}
            </div>
          </Link>
          <Link
            to="/install"
            onClick={() => setIsMobileMenuOpen(false)}
            className="flex items-center gap-3 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
          >
            {isInstalled ? <Bell size={18} /> : <Download size={18} />}
            {isInstalled ? 'ตั้งค่าการแจ้งเตือน' : 'ติดตั้งแอป / แจ้งเตือน'}
          </Link>
          <button
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-xl transition-colors"
          >
            <LogOut size={18} />
            ออกจากระบบ
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Mobile Header */}
        <header className="glass md:hidden border-b border-slate-200 flex items-center justify-between px-4 py-2.5 z-10 sticky top-0">
          <img src="/brand/logo.svg" alt="WorkLogs" className="h-9 w-auto" />
          <button 
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="เปิดเมนู"
            className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <Menu size={24} />
          </button>
        </header>

        {/* Part of the page flow, so neither bar ever covers a button. */}
        <UpdateNotifier />
        <InstallBanner />

        {/* Page Content */}
        <main className={`flex-1 min-h-0 ${isChatbotPage ? 'overflow-hidden p-0 md:p-8' : 'overflow-y-auto p-4 md:p-8'}`}>
          {/* Keep the sidebar on screen while the next page's chunk loads. */}
          <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-200 border-t-blue-600" /></div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      
      <NotificationPermissionModal />
      {CATLOG_AI_ENABLED && <MiniChatBot />}
    </div>
  );
};
