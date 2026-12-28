import { Navigate, Route, Routes } from 'react-router-dom';
import { isStaff, useAuth } from './context/AuthContext.jsx';
import Layout, { ProtectedRoute } from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Chat from './pages/Chat.jsx';
import Dashboard from './pages/Dashboard.jsx';
import History from './pages/History.jsx';
import Profile from './pages/Profile.jsx';
import AdminOverview from './pages/admin/AdminOverview.jsx';
import Documents from './pages/admin/Documents.jsx';
import Users from './pages/admin/Users.jsx';
import Analytics from './pages/admin/Analytics.jsx';
import Settings from './pages/admin/Settings.jsx';

function Home() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={!user ? '/login' : isStaff(user) ? '/dashboard' : '/chat'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/chat/:id" element={<Chat />} />
        <Route path="/history" element={<History />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/admin" element={<ProtectedRoute admin><AdminOverview /></ProtectedRoute>} />
        <Route path="/admin/documents" element={<ProtectedRoute admin><Documents /></ProtectedRoute>} />
        <Route path="/admin/users" element={<ProtectedRoute admin><Users /></ProtectedRoute>} />
        <Route path="/admin/analytics" element={<ProtectedRoute admin><Analytics /></ProtectedRoute>} />
        <Route path="/admin/settings" element={<ProtectedRoute admin><Settings /></ProtectedRoute>} />
      </Route>
      <Route path="*" element={<Home />} />
    </Routes>
  );
}
