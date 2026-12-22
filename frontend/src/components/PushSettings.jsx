import React, { useState } from 'react';
import { Bell, BellOff, BellRing, Loader2, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { pushService, usePushStatus } from '../services/pushService';
import { readEnvironment } from '../utils/pwaEnvironment';

const UNBLOCK_STEPS = {
  ios: ['เปิดแอป “การตั้งค่า” ของ iPhone', 'แตะ “การแจ้งเตือน” แล้วเลือก WorkLogs', 'เปิด “อนุญาตการแจ้งเตือน” แล้วกลับมาที่แอปนี้'],
  android: ['กดไอคอน WorkLogs ค้างไว้ แล้วแตะ “ข้อมูลแอป” (ถ้าเปิดในเบราว์เซอร์ ให้แตะไอคอนหน้าที่อยู่เว็บ แล้วแตะ “สิทธิ์”)', 'แตะ “การแจ้งเตือน” แล้วเลือกอนุญาต', 'กลับมาที่หน้านี้'],
  desktop: ['คลิกไอคอนหน้าที่อยู่เว็บ', 'เปลี่ยน “การแจ้งเตือน” เป็น “อนุญาต”', 'กลับมาที่หน้านี้ (ถ้ายังไม่เปลี่ยน ให้โหลดหน้าใหม่)'],
};

// The one place to turn this device's notifications on, off and to test them.
// Shown on /install and on the profile page.
export const PushSettings = () => {
  const { user } = useAuth();
  const status = usePushStatus();
  const [environment] = useState(readEnvironment);
  const [busy, setBusy] = useState('');

  const run = async (name, action, successMessage) => {
    setBusy(name);
    try {
      await action();
      toast.success(successMessage);
    } catch (error) {
      toast.error(error.message, { duration: 6000 });
    } finally {
      setBusy('');
    }
  };

  const needsInstallFirst = environment.platform === 'ios' && !environment.standalone;
  const isOn = status === 'on';
  const Icon = isOn ? BellRing : ['off', 'checking'].includes(status) ? Bell : BellOff;

  const description = {
    checking: 'กำลังตรวจสอบเครื่องนี้…',
    on: 'เปิดอยู่บนเครื่องนี้ มีบรีฟใหม่หรือสถานะเปลี่ยน จะแจ้งเตือนแม้ปิดแอปอยู่',
    off: 'ปิดอยู่บนเครื่องนี้ เปิดเพื่อรับบรีฟใหม่และงานรอตรวจแม้ปิดแอปอยู่',
    denied: 'เครื่องนี้บล็อกการแจ้งเตือนของ WorkLogs ไว้ เปิดคืนได้ตามขั้นตอนนี้',
    unavailable: 'เชื่อมต่อระบบแจ้งเตือนไม่ได้ในตอนนี้ ลองเปิดหน้านี้ใหม่ภายหลัง',
    unsupported: needsInstallFirst
      ? 'บน iPhone ต้องติดตั้งแอปก่อน แล้วเปิดจากไอคอน WorkLogs ที่หน้าจอโฮม'
      : 'เบราว์เซอร์นี้รับแจ้งเตือนแบบปิดแอปไม่ได้ ลองใช้ Chrome หรือ Edge',
  }[status];

  return (
    <section aria-labelledby="push-settings-title" className="glass rounded-2xl border border-slate-200/60 p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-4">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${isOn ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
          <Icon size={22} />
        </div>
        <div className="min-w-0">
          <h2 id="push-settings-title" className="text-lg font-bold text-slate-900">การแจ้งเตือน</h2>
          <p role="status" className="text-sm text-slate-600">{description}</p>
        </div>
      </div>

      {status === 'denied' && (
        <ol className="mt-4 list-decimal space-y-1 pl-9 text-sm text-slate-700">
          {UNBLOCK_STEPS[environment.platform].map((step) => <li key={step}>{step}</li>)}
        </ol>
      )}

      {status === 'unsupported' && needsInstallFirst && (
        <Link to="/install" className="mt-4 inline-flex rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700">ดูวิธีติดตั้ง</Link>
      )}

      {status === 'off' && (
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => run('enable', () => pushService.enable(user), 'เปิดแจ้งเตือนบนเครื่องนี้แล้ว')}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Bell size={18} />}
          {busy ? 'กำลังเปิด… ครั้งแรกอาจนาน 1 นาที' : 'เปิดแจ้งเตือน'}
        </button>
      )}

      {isOn && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run('test', () => pushService.sendTest(user), 'ส่งแล้ว รอแจ้งเตือนสักครู่')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {busy === 'test' ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}ส่งทดสอบ
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run('disable', () => pushService.disable(), 'ปิดแจ้งเตือนบนเครื่องนี้แล้ว')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            {busy === 'disable' ? <Loader2 size={17} className="animate-spin" /> : <BellOff size={17} />}ปิดแจ้งเตือน
          </button>
        </div>
      )}
    </section>
  );
};
