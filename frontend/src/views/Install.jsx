import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Copy, Download, EllipsisVertical, ExternalLink, MonitorDown, Share, SquarePlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { PushSettings } from '../components/PushSettings';
import { useAuth } from '../context/AuthContext';
import { promptInstall, useInstallState } from '../services/pwaInstall';
import { getExternalBrowserUrl, getInstallLink, readEnvironment } from '../utils/pwaEnvironment';

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('คัดลอกลิงก์แล้ว');
  } catch {
    toast.error(`คัดลอกไม่ได้ กรุณาพิมพ์ลิงก์นี้เอง: ${text}`, { duration: 10000 });
  }
};

const Steps = ({ items }) => (
  <ol className="space-y-3">
    {items.map((item, index) => (
      <li key={index} className="flex items-start gap-3 text-slate-700">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">{index + 1}</span>
        <span className="min-w-0 pt-0.5">{item}</span>
      </li>
    ))}
  </ol>
);

// An icon inside a sentence, drawn like the button the reader has to look for.
const Key = ({ icon, children }) => {
  const Icon = icon;
  return (
    <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 align-middle font-bold text-slate-900">
      {Icon && <Icon size={15} aria-hidden="true" />}{children}
    </span>
  );
};

const PRIMARY_BUTTON = 'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 font-bold text-white transition-colors hover:bg-blue-700';
const SECONDARY_BUTTON = 'inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 font-bold text-slate-700 transition-colors hover:bg-slate-50';

// LINE, Facebook and similar apps open links in a window of their own that can
// neither install an app nor receive notifications.
const LeaveInAppBrowser = ({ environment }) => {
  const target = environment.platform === 'ios' ? 'Safari' : 'Chrome';
  const link = window.location.origin + window.location.pathname;
  const externalUrl = getExternalBrowserUrl(link, environment);
  const fromMenu = [
    <>แตะ <Key>⋯</Key> หรือ <Key icon={EllipsisVertical} /> ที่มุมจอ</>,
    <>เลือก “เปิดในเบราว์เซอร์ภายนอก” หรือ “เปิดใน {target}”</>,
    <>ทำตามขั้นตอนในหน้าที่เปิดขึ้นมา</>,
  ];
  return (
    <>
      <p className="text-slate-600">ตอนนี้เปิดอยู่ใน {environment.inApp.name} ซึ่งติดตั้งแอปและรับแจ้งเตือนไม่ได้ เปิดหน้านี้ใน {target} ก่อน</p>
      {externalUrl && <a href={externalUrl} className={PRIMARY_BUTTON}><ExternalLink size={18} />เปิดใน {target}</a>}
      <div className="space-y-3">
        {externalUrl && <p className="text-sm font-medium text-slate-500">ถ้ากดแล้วไม่เปิด</p>}
        <Steps items={fromMenu} />
      </div>
      <button type="button" onClick={() => copyText(link)} className={SECONDARY_BUTTON}><Copy size={18} />คัดลอกลิงก์ไปวางใน {target}</button>
    </>
  );
};

const IosSteps = ({ environment }) => {
  if (!environment.iosPushReady) {
    return (
      <>
        <p className="text-slate-600">iPhone เครื่องนี้ใช้ iOS รุ่นเก่ากว่า 16.4 ซึ่งรับแจ้งเตือนจากเว็บแอปไม่ได้</p>
        <Steps items={[
          <>เปิดแอป “การตั้งค่า” → “ทั่วไป” → “รายการอัปเดตซอฟต์แวร์”</>,
          <>อัปเดตเป็น iOS 16.4 ขึ้นไป</>,
          <>เปิดหน้านี้อีกครั้งเพื่อติดตั้ง</>,
        ]} />
      </>
    );
  }
  return (
    <>
      <Steps items={[
        <>แตะปุ่มแชร์ <Key icon={Share} /> {environment.browser === 'Safari' ? 'ที่แถบของ Safari (iOS รุ่นใหม่อยู่ในปุ่ม ⋯)' : `ข้างที่อยู่เว็บของ ${environment.browser}`}</>,
        <>เลื่อนลง แล้วแตะ <Key icon={SquarePlus}>เพิ่มไปยังหน้าจอโฮม</Key></>,
        <>ถ้ามีสวิตช์ “เปิดเป็นเว็บแอป” ให้เปิดไว้ แล้วแตะ <Key>เพิ่ม</Key></>,
        <>เปิด WorkLogs จากไอคอนที่หน้าจอโฮม เข้าสู่ระบบอีกครั้ง แล้วกด “เปิดแจ้งเตือน”</>,
      ]} />
      <p className="text-sm text-slate-500">แจ้งเตือนบน iPhone ทำงานเมื่อเปิดจากไอคอนที่หน้าจอโฮมเท่านั้น เปิดใน {environment.browser} จะไม่มีปุ่มเปิดแจ้งเตือน</p>
    </>
  );
};

const ManualSteps = ({ environment }) => {
  if (environment.platform === 'android') {
    return <Steps items={[
      <>แตะเมนู <Key icon={EllipsisVertical} /> ของ {environment.browser}</>,
      <>แตะ “ติดตั้งแอป” หรือ “เพิ่มลงในหน้าจอหลัก”</>,
      <>เปิด WorkLogs จากไอคอนที่หน้าจอหลัก</>,
    ]} />;
  }
  if (environment.browser === 'Safari') {
    return <Steps items={[
      <>ที่แถบเมนูด้านบน คลิก “ไฟล์”</>,
      <>คลิก “เพิ่มไปยัง Dock”</>,
      <>เปิด WorkLogs จาก Dock</>,
    ]} />;
  }
  if (environment.browser === 'Firefox') {
    return <p className="text-slate-600">Firefox บนคอมยังติดตั้งเว็บเป็นแอปไม่ได้ทุกเครื่อง เปิดหน้านี้ใน Chrome หรือ Edge แล้วกดติดตั้ง (ใน Firefox ยังเปิดแจ้งเตือนได้ตามปกติ)</p>;
  }
  return <Steps items={[
    <>คลิกไอคอนติดตั้ง <Key icon={MonitorDown} /> ท้ายช่องที่อยู่เว็บ</>,
    <>ถ้าไม่เห็นไอคอน เปิดเมนู <Key icon={EllipsisVertical} /> แล้วหา “ติดตั้ง WorkLogs”</>,
    <>ถ้าเคยติดตั้งแล้ว เปิด WorkLogs จากรายการแอปของเครื่องได้เลย</>,
  ]} />;
};

const InstallSteps = ({ environment }) => {
  const { canPrompt, justInstalled } = useInstallState();
  if (environment.inApp) return <LeaveInAppBrowser environment={environment} />;
  if (environment.standalone || justInstalled) {
    return (
      <p className="flex items-start gap-2 font-medium text-emerald-700">
        <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
        {environment.standalone ? 'ติดตั้งแล้ว คุณกำลังใช้งานจากแอป' : 'ติดตั้งแล้ว เปิดจากไอคอน WorkLogs บนเครื่องได้เลย'}
      </p>
    );
  }
  if (environment.platform === 'ios') return <IosSteps environment={environment} />;
  if (canPrompt) {
    return (
      <>
        <button type="button" onClick={promptInstall} className={PRIMARY_BUTTON}><Download size={18} />ติดตั้งแอป</button>
        <p className="text-sm text-slate-500">เบราว์เซอร์จะถามยืนยันอีกครั้ง กด “ติดตั้ง” แล้วไอคอน WorkLogs จะอยู่บนเครื่อง</p>
      </>
    );
  }
  return <ManualSteps environment={environment} />;
};

export const Install = () => {
  const { user } = useAuth();
  const [environment] = useState(readEnvironment);
  const shareLink = getInstallLink(window.location.origin);
  // On an iPhone only the installed app can receive notifications, so signing in
  // here in the browser would lead nowhere.
  const canNotifyHere = !environment.inApp && (environment.platform !== 'ios' || environment.standalone);

  return (
    <div className="min-h-dvh bg-slate-50 px-4 py-6 sm:py-10">
      <main className="mx-auto max-w-lg space-y-5 lg:max-w-4xl">
        <Link to="/" className="inline-flex items-center gap-1.5 rounded-lg py-1 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft size={17} />{user ? 'กลับเข้า WorkLogs' : 'ไปหน้าเข้าสู่ระบบ'}
        </Link>

        <header className="flex items-center gap-4">
          <img src="/icons/icon-192.png" alt="" width="72" height="72" className="h-16 w-16 sm:h-[72px] sm:w-[72px]" />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{environment.standalone ? 'แอป WorkLogs' : 'ติดตั้งแอป WorkLogs'}</h1>
            <p className="text-slate-600">ใช้จากหน้าจอเครื่องได้เลย ไม่ต้องโหลดจาก Play Store หรือ App Store</p>
          </div>
        </header>

        <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0">
          <section aria-labelledby="install-title" className="glass space-y-4 rounded-2xl border border-slate-200/60 p-5 shadow-sm sm:p-6">
            <h2 id="install-title" className="text-lg font-bold text-slate-900">
              {environment.inApp ? 'เปิดในเบราว์เซอร์ก่อน' : 'ติดตั้งบนเครื่องนี้'}
            </h2>
            <InstallSteps environment={environment} />
          </section>

          <div className="space-y-5">
            {canNotifyHere && (user ? <PushSettings /> : (
              <section className="glass space-y-4 rounded-2xl border border-slate-200/60 p-5 shadow-sm sm:p-6">
                <h2 className="text-lg font-bold text-slate-900">การแจ้งเตือน</h2>
                <p className="text-slate-600">เข้าสู่ระบบก่อน แล้วกด “เปิดแจ้งเตือน” เพื่อรับงานของคุณบนเครื่องนี้</p>
                <Link to="/login" state={{ from: '/install' }} className={SECONDARY_BUTTON}>เข้าสู่ระบบ</Link>
              </section>
            ))}
            {environment.platform === 'desktop' && !environment.inApp && (
              <section className="space-y-3 rounded-2xl border border-slate-200/60 bg-white p-5 sm:p-6">
                <h2 className="text-lg font-bold text-slate-900">ใช้บนมือถือด้วย</h2>
                <div className="flex items-center gap-4">
                  <img src="/install-qr.png" alt="QR สำหรับเปิดหน้าติดตั้ง WorkLogs บนมือถือ" width="128" height="128" className="h-32 w-32 shrink-0" />
                  <p className="text-slate-600">เปิดกล้องมือถือสแกน QR นี้ แล้วทำตามขั้นตอนที่ขึ้นบนเครื่องนั้น</p>
                </div>
                <button type="button" onClick={() => copyText(shareLink)} className={SECONDARY_BUTTON}><Copy size={18} />คัดลอกลิงก์ติดตั้ง</button>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
