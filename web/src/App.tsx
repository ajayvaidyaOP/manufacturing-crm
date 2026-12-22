import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { useAuth, useSession } from './lib/auth';
import { Layout } from './components/Layout';
import { Button, Card, Loading } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Enquiry } from './pages/Enquiry';
import { Leads } from './pages/Leads';
import { Pipeline } from './pages/Pipeline';
import { Tenders } from './pages/Tenders';
import { Accounts, AccountDetail, Contacts } from './pages/Accounts';
import { Quotations, QuotationDetail, QuotationEditor } from './pages/Quotations';
import { Orders, OrderDetail } from './pages/Orders';
import { Products } from './pages/Products';
import { Production } from './pages/Production';
import { Welds } from './pages/Welds';
import { Service } from './pages/Service';
import { Amc } from './pages/Amc';
import { Activities } from './pages/Activities';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { Team } from './pages/hr/Team';
import { EmployeeDetail } from './pages/hr/EmployeeDetail';
import { Attendance } from './pages/hr/Attendance';
import { Leave } from './pages/hr/Leave';
import { Expenses } from './pages/hr/Expenses';
import { Incentives } from './pages/hr/Incentives';
import { Certifications } from './pages/hr/Certifications';

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading label="Signing you in…" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

function LoginRoute() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading label="Signing you in…" />;
  if (session) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== '/login' ? from : '/'} replace />;
  }
  return <Login />;
}

function Guard({ module, children }: { module: string; children: ReactNode }) {
  const { can } = useSession();
  if (!can(module)) {
    return (
      <Card className="mx-auto max-w-lg p-8 text-center">
        <ShieldAlert className="mx-auto size-10 text-amber-500" />
        <h2 className="mt-3 text-lg font-semibold text-brand-950">No access to this section</h2>
        <p className="mt-1 text-sm text-slate-500">Your role does not include this module. If you need it for your work, ask an administrator.</p>
        <a href="/"><Button className="mt-4" variant="primary">Go to dashboard</Button></a>
      </Card>
    );
  }
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/enquiry" element={<Enquiry />} />
      <Route path="/public/enquiry" element={<Enquiry />} />
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="activities" element={<Guard module="activities"><Activities /></Guard>} />
        <Route path="leads" element={<Guard module="leads"><Leads /></Guard>} />
        <Route path="pipeline" element={<Guard module="opportunities"><Pipeline /></Guard>} />
        <Route path="tenders" element={<Guard module="tenders"><Tenders /></Guard>} />
        <Route path="accounts" element={<Guard module="accounts"><Accounts /></Guard>} />
        <Route path="accounts/:id" element={<Guard module="accounts"><AccountDetail /></Guard>} />
        <Route path="contacts" element={<Guard module="contacts"><Contacts /></Guard>} />
        <Route path="quotations" element={<Guard module="quotations"><Quotations /></Guard>} />
        <Route path="quotations/new" element={<Guard module="quotations"><QuotationEditor /></Guard>} />
        <Route path="quotations/:id" element={<Guard module="quotations"><QuotationDetail /></Guard>} />
        <Route path="orders" element={<Guard module="orders"><Orders /></Guard>} />
        <Route path="orders/:id" element={<Guard module="orders"><OrderDetail /></Guard>} />
        <Route path="products" element={<Guard module="products"><Products /></Guard>} />
        <Route path="production" element={<Guard module="batches"><Production /></Guard>} />
        <Route path="welds" element={<Guard module="welds"><Welds /></Guard>} />
        <Route path="service" element={<Guard module="tickets"><Service /></Guard>} />
        <Route path="amc" element={<Guard module="amc"><Amc /></Guard>} />
        <Route path="hr/team" element={<Guard module="employees"><Team /></Guard>} />
        <Route path="hr/employees/:id" element={<EmployeeDetail />} />
        <Route path="hr/attendance" element={<Attendance />} />
        <Route path="hr/leave" element={<Leave />} />
        <Route path="hr/expenses" element={<Expenses />} />
        <Route path="hr/incentives" element={<Incentives />} />
        <Route path="hr/certifications" element={<Guard module="certifications"><Certifications /></Guard>} />
        <Route path="reports" element={<Guard module="reports"><Reports /></Guard>} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
