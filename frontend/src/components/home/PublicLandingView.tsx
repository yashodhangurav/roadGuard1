import React from 'react';
import { useNavigate } from 'react-router-dom';
import { UserCheck, ShieldAlert } from 'lucide-react';
import { HomeHero } from './HomeHero';
import { ProductIntro } from './ProductIntro';
import { FeatureOverview } from './FeatureOverview';
import { HomeCTA } from './HomeCTA';
import { useAuth } from '../../context/AuthContext';

interface PublicLandingViewProps {
  onOpenDemo?: () => void;
}

export const PublicLandingView: React.FC<PublicLandingViewProps> = ({ onOpenDemo }) => {
  const { loginAsDemoCitizen, loginAsDemoAdmin } = useAuth();
  const navigate = useNavigate();

  const handleDemoCitizen = () => {
    loginAsDemoCitizen();
    navigate('/');
  };

  const handleDemoAdmin = () => {
    loginAsDemoAdmin();
    navigate('/');
  };

  return (
    <div className="space-y-0">
      {/* Quick Role-Based Instant Access Ribbon */}
      <div className="bg-[#12131a] border-b border-white/10 py-3 px-4 text-xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-neutral-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-mono text-[11px] text-neutral-400 uppercase tracking-wide">
              Single Homepage Architecture:
            </span>
            <span className="text-white font-medium">Log in to enter Citizen or Admin workspace</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDemoCitizen}
              className="px-3 py-1.5 rounded-lg border border-amber/40 bg-amber/10 hover:bg-amber/20 text-amber font-mono text-[11px] flex items-center gap-1.5 transition cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Demo Citizen</span>
            </button>

            <button
              type="button"
              onClick={handleDemoAdmin}
              className="px-3 py-1.5 rounded-lg border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 font-mono text-[11px] flex items-center gap-1.5 transition cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Demo Admin</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Landing Sections */}
      <HomeHero onOpenDemo={onOpenDemo} />
      <ProductIntro />
      <FeatureOverview />
      <HomeCTA />
    </div>
  );
};

export default PublicLandingView;
