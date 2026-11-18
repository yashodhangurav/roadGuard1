import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ReportsProvider } from './context/ReportsContext';
import { PageLayout } from './components/layout/PageLayout';
import { Home } from './pages/Home';
import { About } from './pages/About';
import { CitizenLogin } from './pages/CitizenLogin';
import { CitizenSignup } from './pages/CitizenSignup';
import { MaintainerLogin } from './pages/maintainer/MaintainerLogin';
import { MaintainerPortal } from './pages/maintainer/MaintainerPortal';
import { getStoredMaintainer, Maintainer } from './services/maintainerService';

const MaintainerRouteWrapper: React.FC = () => {
  const [maintainerUser, setMaintainerUser] = useState<Maintainer | null>(() => getStoredMaintainer());
  const navigate = useNavigate();

  if (!maintainerUser) {
    return <Navigate to="/maintainer/login" replace />;
  }

  return (
    <MaintainerPortal
      maintainerUser={maintainerUser}
      onLogout={() => {
        setMaintainerUser(null);
        navigate('/maintainer/login');
      }}
      onBackToHome={() => {
        navigate('/');
      }}
    />
  );
};

const MaintainerLoginWrapper: React.FC = () => {
  const [maintainerUser, setMaintainerUser] = useState<Maintainer | null>(() => getStoredMaintainer());
  const navigate = useNavigate();

  if (maintainerUser) {
    return <Navigate to="/maintainer/portal" replace />;
  }

  return (
    <MaintainerLogin
      onLoginSuccess={(user) => {
        setMaintainerUser(user);
        navigate('/maintainer/portal');
      }}
      onBackToHome={() => navigate('/')}
    />
  );
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ReportsProvider>
          <Routes>
            {/* Unified Single Role-Based Homepage */}
            <Route
              path="/"
              element={
                <PageLayout>
                  <Home />
                </PageLayout>
              }
            />

            {/* Authentication Routes */}
            <Route
              path="/login"
              element={
                <PageLayout>
                  <CitizenLogin />
                </PageLayout>
              }
            />
            <Route
              path="/signup"
              element={
                <PageLayout>
                  <CitizenSignup />
                </PageLayout>
              }
            />
            <Route
              path="/register"
              element={
                <PageLayout>
                  <CitizenSignup />
                </PageLayout>
              }
            />

            {/* Informational About Route */}
            <Route
              path="/about"
              element={
                <PageLayout>
                  <About />
                </PageLayout>
              }
            />

            {/* Deprecated Separate Dashboard Architecture — Redirects to Unified Homepage */}
            <Route path="/dashboard" element={<Navigate to="/" replace />} />
            <Route path="/admin" element={<Navigate to="/" replace />} />
            <Route path="/admin/login" element={<Navigate to="/login" replace />} />
            <Route path="/admin/*" element={<Navigate to="/" replace />} />

            {/* Deprecated Standalone Feature Routes — Redirects to Unified Homepage */}
            <Route path="/detection" element={<Navigate to="/" replace />} />
            <Route path="/video-detection" element={<Navigate to="/" replace />} />
            <Route path="/mapping" element={<Navigate to="/" replace />} />
            <Route path="/analysis" element={<Navigate to="/" replace />} />
            <Route path="/reports" element={<Navigate to="/" replace />} />
            <Route path="/analytics" element={<Navigate to="/" replace />} />
            <Route path="/ai-assistant" element={<Navigate to="/" replace />} />

            {/* Maintainer Field Operations Routes */}
            <Route path="/maintainer/login" element={<MaintainerLoginWrapper />} />
            <Route path="/maintainer" element={<Navigate to="/maintainer/portal" replace />} />
            <Route path="/maintainer/*" element={<MaintainerRouteWrapper />} />

            {/* Catch-all redirect to Unified Homepage */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ReportsProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;
