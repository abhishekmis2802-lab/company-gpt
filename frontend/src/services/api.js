import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL || '/api';
let accessToken = null;
let onAuthLost = () => {};

export const setAccessToken = (t) => { accessToken = t; };
export const setAuthLostHandler = (fn) => { onAuthLost = fn; };

export const http = axios.create({ baseURL, withCredentials: true, timeout: 60000 });
const XHR = { 'X-Requested-With': 'XMLHttpRequest' };

http.interceptors.request.use((cfg) => {
  if (accessToken) cfg.headers.Authorization = `Bearer ${accessToken}`;
  return cfg;
});

let refreshing = null;
export function refreshSession() {
  // single-flight so parallel 401s share one refresh (refresh tokens rotate)
  refreshing ??= axios
    .post(`${baseURL}/auth/refresh`, null, { withCredentials: true, headers: XHR })
    .then((r) => { accessToken = r.data.data.accessToken; return r.data.data; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

http.interceptors.response.use(
  (r) => r,
  async (err) => {
    const cfg = err.config;
    const isAuthCall = cfg?.url?.startsWith('/auth/');
    if (err.response?.status === 401 && !cfg._retried && !isAuthCall) {
      cfg._retried = true;
      try {
        await refreshSession();
        cfg.headers.Authorization = `Bearer ${accessToken}`;
        return http(cfg);
      } catch {
        onAuthLost();
      }
    }
    return Promise.reject(err);
  },
);

export const errorMessage = (e) => e?.response?.data?.error?.message || e?.message || 'Something went wrong';

export const authApi = {
  login: (email, password) => http.post('/auth/login', { email, password }).then((r) => r.data.data),
  logout: () => http.post('/auth/logout', null, { headers: XHR }),
  config: () => http.get('/auth/config').then((r) => r.data.data),
  register: (b) => http.post('/auth/register', b),
  changePassword: (currentPassword, newPassword) =>
    http.post('/auth/change-password', { currentPassword, newPassword }, { headers: XHR }).then((r) => r.data.data),
};
export const chatApi = {
  send: (message, conversationId) => http.post('/chat/message', { message, conversationId }).then((r) => r.data.data),
  history: (page = 1) => http.get('/chat/history', { params: { page } }).then((r) => r.data.data),
  get: (id) => http.get(`/chat/${id}`).then((r) => r.data.data),
  remove: (id) => http.delete(`/chat/${id}`),
  feedback: (messageId, rating) => http.post('/feedback', { messageId, rating }),
};
export const docsApi = {
  list: (params) => http.get('/documents', { params }).then((r) => r.data.data),
  upload: (file, title) => {
    const f = new FormData();
    f.append('file', file);
    if (title) f.append('title', title);
    return http.post('/documents/upload', f).then((r) => r.data.data);
  },
  approve: (id, visibility, departmentId) => http.post(`/documents/${id}/approve`, { visibility, departmentId: departmentId || null }),
  update: (id, body) => http.patch(`/documents/${id}`, body),
  reindex: (id) => http.post(`/documents/${id}/reindex`),
  archive: (id) => http.post(`/documents/${id}/archive`),
  remove: (id) => http.delete(`/documents/${id}`),
};
export const adminApi = {
  users: (page = 1) => http.get('/admin/users', { params: { page } }).then((r) => r.data.data),
  createUser: (b) => http.post('/admin/users', b),
  updateUser: (id, b) => http.patch(`/admin/users/${id}`, b),
  departments: () => http.get('/admin/departments').then((r) => r.data.data),
  analytics: (days) => http.get('/admin/analytics', { params: { days } }).then((r) => r.data.data),
  jobs: () => http.get('/admin/ingestion-jobs').then((r) => r.data.data),
  audit: (page = 1) => http.get('/admin/audit-logs', { params: { page } }).then((r) => r.data.data),
  settings: () => http.get('/admin/settings').then((r) => r.data.data),
  saveSettings: (b) => http.put('/admin/settings', b),
};
