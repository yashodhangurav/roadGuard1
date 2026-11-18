import React from 'react';
import { useAuth } from '../context/AuthContext';
import { PublicLandingView } from '../components/home/PublicLandingView';
import { CitizenHomeView } from '../components/home/CitizenHomeView';
import { AdminHomeView } from '../components/home/AdminHomeView';

interface HomeProps {
  onOpenDemo?: () => void;
}

export const Home: React.FC<HomeProps> = ({ onOpenDemo }) => {
  const { isAuthenticated, role, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#07080b]">
        <div className="w-8 h-8 border-2 border-amber/30 border-t-amber rounded-full animate-spin" />
      </div>
    );
  }

  // Role-Based Single Homepage Switcher
  if (isAuthenticated) {
    if (role === 'admin') {
      return <AdminHomeView />;
    }
    // Default authenticated role is citizen
    return <CitizenHomeView />;
  }

  // Unauthenticated Visitors
  return <PublicLandingView onOpenDemo={onOpenDemo} />;
};

export default Home;
