import React, { useState, useEffect } from 'react';
import axios from 'axios';
import './AccountManagement.css';

interface Account {
  id: number;
  username: string;
  phone_number: string;
  roles: string[];
  created_at: string;
  password_plain?: string;
}

const AccountManagement: React.FC = () => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    newPassword: '',
    phone_number: '',
    role: '',
  });
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPasswordChange, setConfirmPasswordChange] = useState(false);
  const [error, setError] = useState<string>('');

  const availableRoles = ['purchasing', 'sales', 'accounting', 'manager'];

  useEffect(() => {
    fetchAccounts();
  }, []);

  const fetchAccounts = async () => {
    try {
      const response = await axios.get('/api/manager/accounts');
      setAccounts(response.data.data);
    } catch (error: any) {
      console.error('Error fetching accounts:', error);
      setError(error.response?.data?.error || 'Error mengambil data akun');
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = (role: string) => {
    setFormData(prev => ({ ...prev, role }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!formData.username || !formData.phone_number || !formData.role) {
      setError('Username, Nomor Telepon, dan Role harus diisi');
      return;
    }

    // For new accounts, password is required
    if (!editingId && !formData.password) {
      setError('Password harus diisi untuk akun baru');
      return;
    }

    // For editing, if new password is provided, confirmation is required
    if (editingId && formData.newPassword) {
      if (!confirmPasswordChange) {
        setError('Anda harus menyetujui perubahan password');
        return;
      }
    }

    try {
      if (editingId) {
        // Update account
        const updateData: { username?: string; password?: string; phone_number?: string; role?: string } = {};
        // Always include username, phone_number, and role when editing
        updateData.username = formData.username;
        updateData.phone_number = formData.phone_number;
        updateData.role = formData.role;
        // Only include new password if it's provided and confirmed
        if (formData.newPassword && confirmPasswordChange) {
          updateData.password = formData.newPassword;
        }
        await axios.put(`/api/manager/accounts/${editingId}`, updateData);
      } else {
        // Create account
        await axios.post('/api/manager/accounts', {
          username: formData.username,
          password: formData.password,
          phone_number: formData.phone_number,
          role: formData.role,
        });
      }
      resetForm();
      fetchAccounts();
    } catch (error: any) {
      console.error('Error saving account:', error);
      setError(error.response?.data?.error || 'Error menyimpan akun');
    }
  };

  const handleEdit = async (account: Account) => {
    setFormData({
      username: account.username,
      password: '', // Not used for editing
      newPassword: '', // New password field
      phone_number: account.phone_number,
      role: account.roles[0] || '', // Use first role (single role now)
    });
    setEditingId(account.id);
    setShowForm(true);
    setShowNewPassword(false);
    setConfirmPasswordChange(false);
    setCurrentPassword(account.password_plain || '');
    setError('');
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus akun ini?')) {
      return;
    }

    try {
      await axios.delete(`/api/manager/accounts/${id}`);
      fetchAccounts();
    } catch (error: any) {
      console.error('Error deleting account:', error);
      alert(error.response?.data?.error || 'Error menghapus akun');
    }
  };

  const resetForm = () => {
    setFormData({
      username: '',
      password: '',
      newPassword: '',
      phone_number: '',
      role: '',
    });
    setEditingId(null);
    setShowForm(false);
    setShowNewPassword(false);
    setConfirmPasswordChange(false);
    setCurrentPassword('');
    setError('');
  };

  if (loading) {
    return <div className="loading">Memuat data...</div>;
  }

  return (
    <div className="account-management">
      <div className="section-header">
        <h2>Manajemen Akun</h2>
        <button onClick={() => setShowForm(!showForm)} className="btn-primary">
          {showForm ? 'Tutup Form' : 'Tambah Akun Baru'}
        </button>
      </div>

      {showForm && (
        <div className="form-container">
          <h3>{editingId ? 'Edit Akun' : 'Tambah Akun Baru'}</h3>
          {error && <div className="error-message">{error}</div>}
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Username *</label>
              <input
                type="text"
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                required
              />
            </div>

            {editingId ? (
              <>
                <div className="form-group">
                  <label>Password Saat Ini</label>
                  <input
                    type="text"
                    value={currentPassword || '(belum tersedia — set password baru)'}
                    disabled
                    className="current-password-display visible"
                    readOnly
                  />
                  <small className="password-note">
                    Password ditampilkan untuk manager. Masukkan password baru di bawah jika ingin mengubah.
                  </small>
                </div>
                <div className="form-group">
                  <label>Password Baru</label>
                  <div className="password-input-wrapper">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={formData.newPassword}
                      onChange={(e) => setFormData({ ...formData, newPassword: e.target.value })}
                      placeholder="Masukkan password baru (kosongkan jika tidak ingin mengubah)"
                    />
                    <button
                      type="button"
                      className="toggle-password"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      title={showNewPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      {showNewPassword ? '👁️' : '👁️‍🗨️'}
                    </button>
                  </div>
                </div>
                {formData.newPassword && (
                  <div className="form-group">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={confirmPasswordChange}
                        onChange={(e) => setConfirmPasswordChange(e.target.checked)}
                      />
                      <span>Saya setuju untuk mengubah password</span>
                    </label>
                  </div>
                )}
              </>
            ) : (
              <div className="form-group">
                <label>Password *</label>
                <input
                  type="text"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                />
              </div>
            )}

            <div className="form-group">
              <label>Nomor Telepon *</label>
              <input
                type="text"
                value={formData.phone_number}
                onChange={(e) => setFormData({ ...formData, phone_number: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Role *</label>
              <div className="role-radios">
                {availableRoles.map((role) => (
                  <label key={role} className="role-radio">
                    <input
                      type="radio"
                      name="role"
                      value={role}
                      checked={formData.role === role}
                      onChange={() => handleRoleChange(role)}
                    />
                    <span>{role.charAt(0).toUpperCase() + role.slice(1)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn-primary">
                {editingId ? 'Update' : 'Simpan'}
              </button>
              <button type="button" onClick={resetForm} className="btn-secondary">
                Batal
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Username</th>
              <th>Password</th>
              <th>Nomor Telepon</th>
              <th>Roles</th>
              <th>Tanggal Dibuat</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty-state">Tidak ada data</td>
              </tr>
            ) : (
              accounts.map((account, index) => (
                <tr key={account.id}>
                  <td>{index + 1}</td>
                  <td>{account.username}</td>
                  <td className="password-plain-cell">{account.password_plain || '—'}</td>
                  <td>{account.phone_number}</td>
                  <td>
                    <span className="role-badge">
                      {account.roles[0] ? account.roles[0].charAt(0).toUpperCase() + account.roles[0].slice(1) : '-'}
                    </span>
                  </td>
                  <td>{new Date(account.created_at).toLocaleDateString('id-ID')}</td>
                  <td>
                    <button
                      onClick={() => handleEdit(account)}
                      className="btn-edit"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleDelete(account.id)}
                      className="btn-delete"
                    >
                      Hapus
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AccountManagement;
