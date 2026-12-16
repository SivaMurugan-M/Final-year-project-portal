import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import StudentPortal from './pages/StudentPortal';
import AdminEntry from './pages/AdminEntry';
import AdminLogin from './pages/AdminLogin';
import AdminLayout from './admin/AdminLayout';
import AdminDashboard from './admin/AdminDashboard';
import ManageDomains from './admin/ManageDomains';
import ManageProjects from './admin/ManageProjects';
import StudentSelections from './admin/StudentSelections';
import ExportReports from './admin/ExportReports';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<StudentPortal />} />
        <Route path="/admin" element={<AdminEntry />} />
        <Route path="/admin/login" element={<AdminLogin />} />

        <Route element={<AdminLayout />}>
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/admin/domains" element={<ManageDomains />} />
          <Route path="/admin/projects" element={<ManageProjects />} />
          <Route path="/admin/selections" element={<StudentSelections />} />
          <Route path="/admin/export" element={<ExportReports />} />
          <Route path="/admin/*" element={<Navigate to="/admin/dashboard" replace />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
