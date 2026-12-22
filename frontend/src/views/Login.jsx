import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getSafeRedirectPath } from '../utils/loginRedirect';
import { useAuth } from '../context/AuthContext';
import { Download, LogIn } from 'lucide-react';
import { readEnvironment } from '../utils/pwaEnvironment';
import toast from 'react-hot-toast';

export const Login = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [isInstalled] = useState(() => readEnvironment().standalone);
  const { login, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogin = async (e) => {
    e.preventDefault();
    try {
      await login(username, btoa(password), rememberMe);
      toast.success('เข้าสู่ระบบสำเร็จ');
      navigate(getSafeRedirectPath(location.state?.from), { replace: true });
    } catch (error) {
      toast.error(error.message || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md glass p-8 rounded-3xl shadow-xl border border-white/40">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <LogIn size={32} />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">WorkLogs ระบบลงบันทึกงาน</h1>
          <p className="text-slate-500 mt-2">กรุณาเข้าสู่ระบบเพื่อดำเนินการต่อ</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              ชื่อผู้ใช้งาน (Username)
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none bg-white/50"
              placeholder="กรอกชื่อผู้ใช้งาน..."
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              รหัสผ่าน (Password)
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none bg-white/50"
              placeholder="••••••••"
            />
          </div>

          <div className="flex items-center">
            <label className="flex items-center text-sm text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 mr-2 cursor-pointer transition-all"
              />
              จดจำการเข้าสู่ระบบไว้ (ในคอมพิวเตอร์และมือถือ)
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex justify-center items-center py-3 px-4 rounded-xl text-white bg-blue-600 hover:bg-blue-700 bg-gradient-to-r from-blue-600 to-blue-500 focus:ring-4 focus:ring-blue-100 font-bold transition-all disabled:opacity-70"
          >
            {loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        {!isInstalled && (
          <Link to="/install" className="mt-6 flex items-center justify-center gap-2 text-sm font-medium text-blue-600 hover:text-blue-700">
            <Download size={16} /> ติดตั้งเป็นแอปบนเครื่องนี้
          </Link>
        )}
      </div>
    </div>
  );
};
