import React, { useState, useEffect } from 'react';
import { Plus, Edit2, Trash2, UserCog, Users } from 'lucide-react';
import { apiService } from '../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { LoadingModal } from '../components/LoadingModal';
import { CustomSelect } from '../components/CustomSelect';
import { PeopleFilter } from '../components/PeopleFilter';
import { EMPTY_PEOPLE_FILTER, ROLE_LABELS, ROLE_STYLES, filterPeople } from '../utils/people';
import { compressImage } from '../utils/compressImage';

export const AdminUsers = () => {
  const { user: currentUser, updateUserState, positions, getPositionName } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaderOperation, setLoaderOperation] = useState('loading');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [filter, setFilter] = useState(EMPTY_PEOPLE_FILTER);
  const shownUsers = filterPeople(users, filter);

  const [formData, setFormData] = useState({
    Username: '',
    Password: '',
    Role: 'Staff',
    Department: '',
    Name: '',
    Position: '',
    ProfileImage: ''
  });

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    setLoaderOperation('loading');
    setLoading(true);
    try {
      // Fetch without images for the table
      const data = await apiService.getUsers({ includeImage: false });
      setUsers(data);
    } catch {
      toast.error('ไม่สามารถดึงข้อมูลผู้ใช้ได้');
    } finally {
      setLoading(false);
    }
  };

  const compressProfileImage = (file) => compressImage(file, {
    maxEdge: 300,
    targetBase64Chars: 100 * 1024,
    maxBase64Chars: 200 * 1024,
  });

  const handleOpenModal = async (user = null) => {
    if (user) {
      setEditingUser(user);
      
      // If we don't have the image (because we fetched lightweight list), 
      // we might want to fetch it now if needed, but for now we'll just populate what we have.
      // Since it's an admin edit, maybe we fetch the full list or a single user?
      // For now, let's just use what's in the list.
      
      setFormData({
        ID: user.ID,
        Username: user.Username,
        Password: '', // Don't show existing hash
        Role: user.Role,
        Department: user.Department,
        Name: user.Name,
        Position: user.Position || '',
        ProfileImage: user.ProfileImage === 'has_image' ? '' : (user.ProfileImage || '')
      });

      // If it says "has_image", we need to fetch the full user data to get the base64
      if (user.ProfileImage === 'has_image') {
        try {
          // We don't have a getUserById but we can use getUsers with ID if we modify backend,
          // or just fetch all with images for this one time. 
          // Let's just fetch all users with images and find the one.
          const allWithImages = await apiService.getUsers({ includeImage: true });
          const fullUser = allWithImages.find(u => u.ID === user.ID);
          if (fullUser) {
            setFormData(prev => ({ ...prev, ProfileImage: fullUser.ProfileImage }));
          }
        } catch (e) {
          console.error("Failed to fetch user image", e);
        }
      }
    } else {
      setEditingUser(null);
      setFormData({ Username: '', Password: '', Role: 'Staff', Department: '', Name: '', Position: '', ProfileImage: '' });
    }
    setIsModalOpen(true);
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    setLoaderOperation('saving');
    setLoading(true);
    try {
      if (editingUser) {
        const updateData = { ...formData };
        if (!updateData.Password) {
          delete updateData.Password; // Let apiService handle absence
        }
        await apiService.updateUser(updateData);
        
        // Sync current user state if they updated themselves
        if (currentUser && currentUser.ID == updateData.ID) {
          updateUserState(updateData);
        }
        
        toast.success('อัปเดตผู้ใช้เรียบร้อย');
      } else {
        const newData = { ...formData };
        await apiService.addUser(newData);
        toast.success('เพิ่มผู้ใช้ใหม่เรียบร้อย');
      }
      setIsModalOpen(false);
      fetchUsers();
    } catch (error) {
      toast.error(error.message);
      setLoading(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteConfirmId) return;
    setLoaderOperation('syncing');
    setLoading(true);
    try {
      await apiService.deleteUser(deleteConfirmId);
      toast.success('ลบผู้ใช้เรียบร้อย');
      setDeleteConfirmId(null);
      fetchUsers();
    } catch (error) {
      toast.error(error.message);
      setLoading(false);
    }
  };

  const handleImageChange = async (e) => {
    const file = e.target.files[0];
    if (file) {
      const loadingToast = toast.loading('กำลังประมวลผลรูปภาพ...');
      try {
        const compressed = await compressProfileImage(file);
        setFormData({ ...formData, ProfileImage: compressed });
      } catch (error) {
        toast.error(error.message || 'เกิดข้อผิดพลาดในการจัดการรูปภาพ');
      } finally {
        toast.dismiss(loadingToast);
        e.target.value = '';
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <UserCog size={26} className="text-blue-600" />
            จัดการผู้ใช้งาน
          </h2>
          <p className="text-slate-500">เพิ่ม แก้ไข หรือลบบัญชีพนักงาน (เฉพาะผู้ดูแลระบบ)</p>
        </div>
        <button
          onClick={() => handleOpenModal()}
          className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium transition-all shadow-sm focus:ring-4 focus:ring-blue-100"
        >
          <Plus size={20} />
          <span>เพิ่มพนักงานใหม่</span>
        </button>
      </div>

      <PeopleFilter users={users} filter={filter} onChange={setFilter} />

      <div className="table-card @container">
        <p className="border-b border-slate-200 px-4 py-2.5 text-sm text-slate-600">แสดง <b className="font-semibold text-slate-900">{shownUsers.length}</b> จาก {users.length} บัญชี</p>
        <div className="custom-scrollbar overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>พนักงาน</th>
                <th className="hidden @2xl:table-cell">ชื่อผู้ใช้</th>
                <th className="hidden @2xl:table-cell">แผนก</th>
                <th className="hidden @4xl:table-cell">ตำแหน่ง</th>
                <th>ระดับ</th>
                <th className="text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {shownUsers.length === 0 && !loading && <tr><td colSpan="6" className="py-10 text-center text-slate-500">ไม่พบผู้ใช้ตามตัวกรอง</td></tr>}
              {shownUsers.map(u => (
                <tr key={u.ID}>
                  <td>
                    <div className="flex items-center gap-3">
                      <span className="hidden h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-sm font-semibold text-blue-700 @lg:flex">
                        {u.ProfileImage && u.ProfileImage !== 'has_image' ? (
                          <img src={u.ProfileImage} alt="" className="h-full w-full object-cover" />
                        ) : (
                          (u.Name || u.Username || 'U').charAt(0).toUpperCase()
                        )}
                      </span>
                      <div>
                        <p className="font-semibold text-slate-900">{u.Name}</p>
                        <p className="text-xs text-slate-500 @2xl:hidden">{[u.Username, u.Department].filter(Boolean).join(' · ')}</p>
                      </div>
                    </div>
                  </td>
                  <td className="hidden @2xl:table-cell">{u.Username}</td>
                  <td className="hidden @2xl:table-cell">{u.Department}</td>
                  <td className="hidden @4xl:table-cell">{getPositionName(u.Position) || <span className="text-slate-400">ไม่ระบุ</span>}</td>
                  <td><span className={`inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold ${ROLE_STYLES[u.Role] || ROLE_STYLES.Staff}`}>{ROLE_LABELS[u.Role] || u.Role}</span></td>
                  <td>
                    <div className="flex justify-end gap-0.5">
                      <button type="button" onClick={() => handleOpenModal(u)} title="แก้ไข" aria-label={`แก้ไข ${u.Name}`} className="rounded-lg p-2.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-700">
                        <Edit2 size={16} />
                      </button>
                      {u.Role !== 'Admin' && (
                        <button type="button" onClick={() => setDeleteConfirmId(u.ID)} title="ลบ" aria-label={`ลบ ${u.Name}`} className="rounded-lg p-2.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Modal */}
      {isModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
          onClick={() => setIsModalOpen(false)}
        >
          <div 
            className="bg-white rounded-3xl flex max-h-[94dvh] w-full max-w-md flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-slate-900">{editingUser ? 'แก้ไขผู้ใช้' : 'เพิ่มผู้ใช้ใหม่'}</h2>
            </div>
            <form onSubmit={handleSaveUser} className="custom-scrollbar overflow-y-auto p-6 space-y-4">
              <div className="flex flex-col items-center mb-6">
                <div className="relative group cursor-pointer" onClick={() => document.getElementById('avatar-upload').click()}>
                  <div className="w-24 h-24 rounded-full border-4 border-slate-100 overflow-hidden bg-slate-50 flex items-center justify-center shadow-inner">
                    {formData.ProfileImage ? (
                      <img src={formData.ProfileImage} alt="Avatar Preview" className="w-full h-full object-cover transition-transform group-hover:scale-110" />
                    ) : (
                      <Users size={40} className="text-slate-300" />
                    )}
                  </div>
                  <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <Plus size={24} className="text-white" />
                  </div>
                  <input
                    id="avatar-upload"
                    type="file"
                    accept="image/*"
                    onChange={handleImageChange}
                    className="hidden"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-2">คลิกเพื่ออัปโหลดรูปโปรไฟล์</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">ชื่อ - นามสกุล / ชื่อเล่น <span className="text-red-500">*</span></label>
                <input required type="text" value={formData.Name} onChange={e => setFormData({...formData, Name: e.target.value})} className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 rounded-xl" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">ชื่อผู้ใช้ (Username) <span className="text-red-500">*</span></label>
                <input required type="text" value={formData.Username} onChange={e => setFormData({...formData, Username: e.target.value})} className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 rounded-xl" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">รหัสผ่าน {editingUser && '(เว้นว่างไว้ถ้าไม่ต้องการเปลี่ยน)'} {!editingUser && <span className="text-red-500">*</span>}</label>
                <input required={!editingUser} type="text" placeholder={editingUser ? "••••••••" : ""} value={formData.Password} onChange={e => setFormData({...formData, Password: e.target.value})} className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 rounded-xl" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <CustomSelect
                    label="สิทธิ์ (Role)"
                    value={formData.Role}
                    onChange={val => setFormData({...formData, Role: val})}
                    options={[
                      { label: 'พนักงาน (Staff)', value: 'Staff' },
                      { label: 'หัวหน้าแผนก (Head)', value: 'Head' },
                      { label: 'ผู้ดูแลระบบ (Admin)', value: 'Admin' }
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">แผนก <span className="text-red-500">*</span></label>
                  <input required type="text" value={formData.Department} onChange={e => setFormData({...formData, Department: e.target.value})} className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 rounded-xl" placeholder="เช่น IT, HR" />
                </div>
              </div>
              <div>
                <CustomSelect
                  label="ตำแหน่งงาน (Position)"
                  value={formData.Position || ''}
                  onChange={val => setFormData({...formData, Position: val})}
                  options={[
                    { label: '— ไม่ระบุ —', value: '' },
                    ...positions.map(p => ({ label: p.Name, value: p.ID }))
                  ]}
                />
              </div>
              <div className="pt-4 flex gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-medium transition-colors">ยกเลิก</button>
                <button type="submit" className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium transition-colors">บันทึก</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <LoadingModal isOpen={loading} operation={loaderOperation} message="ข้อมูลผู้ใช้งาน" />
      <ConfirmModal isOpen={!!deleteConfirmId} onClose={() => setDeleteConfirmId(null)} onConfirm={handleDeleteUser} title="ลบผู้ใช้งาน" message="คุณต้องการลบบัญชีผู้ใช้นี้ใช่หรือไม่?" type="danger" />
    </div>
  );
};
