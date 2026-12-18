import { ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Navbar } from "@/components/Navbar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Bell, ChevronDown, ChevronUp, LogOut, Menu, X } from "lucide-react";

export type ArtistWorkspaceRoute =
  | "releases"
  | "new-release"
  | "submissions"
  | "playlists"
  | "analytics-overview"
  | "analytics-full"
  | "wallet"
  | "payouts"
  | "settings"
  | "verification"
  | "spotify-claim"
  | "boomplay-claim"
  | "payment"
  | "success";

interface ArtistWorkspaceLayoutProps {
  activeRoute: ArtistWorkspaceRoute;
  breadcrumb: string;
  children: ReactNode;
  maxWidthClass?: string;
  forceShell?: boolean;
}

export function ArtistWorkspaceLayout({
  activeRoute,
  breadcrumb,
  children,
  maxWidthClass = "max-w-5xl",
  forceShell = false,
}: ArtistWorkspaceLayoutProps) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const initialMusicOpen = ["releases", "new-release", "submissions", "playlists", "payment", "success"].includes(activeRoute);
  const initialAnalyticsOpen = ["analytics-overview", "analytics-full"].includes(activeRoute);
  const initialRoyaltiesOpen = ["wallet", "payouts"].includes(activeRoute);
  const initialProfileOpen = ["settings", "verification", "spotify-claim", "boomplay-claim"].includes(activeRoute);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    music: initialMusicOpen || (!initialAnalyticsOpen && !initialRoyaltiesOpen && !initialProfileOpen),
    analytics: initialAnalyticsOpen,
    royalties: initialRoyaltiesOpen,
    profile: initialProfileOpen,
  });

  const toggleMenuGroup = (group: string) => {
    setExpandedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  const handleSignOut = async () => {
    await signOut();
    toast({ title: "Signed out successfully" });
    navigate("/auth", { replace: true });
  };

  // For guest users (e.g., drafting on upload-release or viewing playlists before sign in),
  // render the monochrome top Navbar + matching light/dark workspace canvas.
  if (!user && !forceShell) {
    return (
      <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex flex-col">
        <Navbar />
        <main className={`flex-1 w-full ${maxWidthClass} mx-auto px-4 sm:px-8 pt-24 pb-12 flex flex-col`}>
          <div className="flex-1">
            {breadcrumb && (
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-3">
                {breadcrumb}
              </p>
            )}
            {children}
          </div>
          <footer className="mt-16 pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4 text-sm text-neutral-700 dark:text-neutral-300">
            <Link to="/privacy" className="hover:text-black dark:hover:text-white hover:underline">
              Privacy Policy
            </Link>
            <Link to="/refund-policy" className="hover:text-black dark:hover:text-white hover:underline">
              Anti-Fraud Policy
            </Link>
            <Link to="/terms" className="hover:text-black dark:hover:text-white hover:underline">
              Terms of Use
            </Link>
          </footer>
        </main>
      </div>
    );
  }

  const navBtnClass = (isActive: boolean) =>
    `w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
      isActive
        ? "bg-white text-black font-medium"
        : "text-neutral-300 hover:bg-white/10 hover:text-white"
    }`;

  const renderMenuItems = (isMobileOverlay: boolean) => {
    const go = (path: string) => {
      if (isMobileOverlay) setMobileMenuOpen(false);
      navigate(path);
    };

    return (
      <div className="flex flex-col h-full text-white">
        <div className="flex-1 px-5 py-6 space-y-2 overflow-y-auto">
          {/* Music */}
          <div>
            <button
              type="button"
              onClick={() => toggleMenuGroup("music")}
              className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
            >
              <span className={initialMusicOpen ? "text-white font-semibold" : "text-neutral-200"}>
                Music
              </span>
              {expandedGroups.music ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {expandedGroups.music && (
              <div className="pl-3 pb-2 space-y-1">
                <button
                  type="button"
                  onClick={() => go("/dashboard")}
                  className={navBtnClass(activeRoute === "releases")}
                >
                  Releases
                </button>
                <button
                  type="button"
                  onClick={() => go("/upload-release")}
                  className={navBtnClass(activeRoute === "new-release")}
                >
                  New release
                </button>
                <button
                  type="button"
                  onClick={() => go("/dashboard")}
                  className={navBtnClass(activeRoute === "submissions")}
                >
                  Submissions tracker
                </button>
                <button
                  type="button"
                  onClick={() => go("/playlists")}
                  className={navBtnClass(activeRoute === "playlists")}
                >
                  My playlists
                </button>
              </div>
            )}
          </div>

          {/* Analytics */}
          <div>
            <button
              type="button"
              onClick={() => toggleMenuGroup("analytics")}
              className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
            >
              <span className={initialAnalyticsOpen ? "text-white font-semibold" : "text-neutral-200"}>
                Analytics
              </span>
              {expandedGroups.analytics ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {expandedGroups.analytics && (
              <div className="pl-3 pb-2 space-y-1">
                <button
                  type="button"
                  onClick={() => go("/dashboard")}
                  className={navBtnClass(activeRoute === "analytics-overview")}
                >
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => go("/dashboard/analytics")}
                  className={navBtnClass(activeRoute === "analytics-full")}
                >
                  Full analytics
                </button>
              </div>
            )}
          </div>

          {/* Royalties */}
          <div>
            <button
              type="button"
              onClick={() => toggleMenuGroup("royalties")}
              className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
            >
              <span className={initialRoyaltiesOpen ? "text-white font-semibold" : "text-neutral-200"}>
                Royalties
              </span>
              {expandedGroups.royalties ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {expandedGroups.royalties && (
              <div className="pl-3 pb-2 space-y-1">
                <button
                  type="button"
                  onClick={() => go("/dashboard")}
                  className={navBtnClass(activeRoute === "wallet")}
                >
                  Royalty wallet
                </button>
                <button
                  type="button"
                  onClick={() => go("/dashboard/royalties")}
                  className={navBtnClass(activeRoute === "payouts")}
                >
                  Payout requests
                </button>
              </div>
            )}
          </div>

          {/* Settings section */}
          <div className="pt-6 pb-1">
            <p className="text-xs font-medium text-neutral-400">Settings</p>
          </div>

          {/* Profile */}
          <div>
            <button
              type="button"
              onClick={() => toggleMenuGroup("profile")}
              className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
            >
              <span className={initialProfileOpen ? "text-white font-semibold" : "text-neutral-200"}>
                Profile
              </span>
              {expandedGroups.profile ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {expandedGroups.profile && (
              <div className="pl-3 pb-2 space-y-1">
                <button
                  type="button"
                  onClick={() => go("/settings")}
                  className={navBtnClass(activeRoute === "settings")}
                >
                  Account settings
                </button>
                <button
                  type="button"
                  onClick={() => go("/verify")}
                  className={navBtnClass(activeRoute === "verification")}
                >
                  Artist verification
                </button>
                <button
                  type="button"
                  onClick={() => go("/spotify-claim")}
                  className={navBtnClass(activeRoute === "spotify-claim")}
                >
                  Claim Spotify
                </button>
                <button
                  type="button"
                  onClick={() => go("/boomplay-claim")}
                  className={navBtnClass(activeRoute === "boomplay-claim")}
                >
                  Claim Boomplay
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Bottom utilities */}
        <div className="p-5 border-t border-white/15 space-y-2">
          <div className="pb-1">
            <ThemeToggle onBlackSurface className="w-full justify-start" />
          </div>
          <button
            type="button"
            onClick={() => go("/dashboard")}
            className="w-full flex items-center justify-between py-2.5 px-3 rounded-md text-sm text-neutral-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Bell className="h-4 w-4" />
              Notifications
            </span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2.5 py-2.5 px-3 rounded-md text-sm text-neutral-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 bg-black text-white flex-col shrink-0 border-r border-neutral-800 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center border-b border-white/15">
          <Link to="/dashboard" className="text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            ZedBute
          </Link>
        </div>
        {renderMenuItems(false)}
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 bg-black text-white px-4 sm:px-8 flex items-center justify-between sticky top-0 z-40 border-b border-neutral-800">
          <Link
            to="/dashboard"
            className="md:hidden text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            ZedBute
          </Link>
          <span className="hidden md:inline text-sm text-neutral-300 truncate">
            {user?.user_metadata?.full_name || user?.email || "Artist Workspace"}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                navigate("/dashboard");
              }}
              className="relative p-2 rounded-md border bg-black text-white border-white/25 hover:border-white transition-colors flex items-center justify-center"
              aria-label="Open notifications on dashboard"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden p-2 text-white hover:bg-white/10 rounded-md transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </header>

        {/* Mobile Fullscreen Navigation Overlay */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 top-16 z-30 bg-black text-white md:hidden flex flex-col overflow-y-auto">
            {renderMenuItems(true)}
          </div>
        )}

        {/* Main Workspace Content */}
        <main className={`flex-1 w-full ${maxWidthClass} mx-auto px-4 sm:px-8 py-6 sm:py-10 flex flex-col`}>
          <div className="flex-1">
            {breadcrumb && (
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-3">
                {breadcrumb}
              </p>
            )}
            {children}
          </div>

          <footer className="mt-16 pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4 text-sm text-neutral-700 dark:text-neutral-300">
            <Link to="/privacy" className="hover:text-black dark:hover:text-white hover:underline">
              Privacy Policy
            </Link>
            <Link to="/refund-policy" className="hover:text-black dark:hover:text-white hover:underline">
              Anti-Fraud Policy
            </Link>
            <Link to="/terms" className="hover:text-black dark:hover:text-white hover:underline">
              Terms of Use
            </Link>
          </footer>
        </main>
      </div>
    </div>
  );
}
