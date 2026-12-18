import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useEffect } from "react";
import { useLocation, Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { neon } from "@/integrations/neon/client";
import { ThemeToggle } from "@/components/ThemeToggle";
import { cn } from "@/lib/utils";

const linkClass = (isActive: boolean) =>
  cn(
    "text-sm px-3 py-2 rounded-md transition-colors whitespace-nowrap",
    isActive
      ? "bg-white text-black font-medium"
      : "text-neutral-300 hover:bg-white/10 hover:text-white"
  );

const mobileLinkClass = (isActive: boolean) =>
  cn(
    "flex items-center text-sm rounded-md transition-colors py-3 px-4 min-h-[44px]",
    isActive
      ? "bg-white text-black font-medium"
      : "text-neutral-300 hover:bg-white/10 hover:text-white"
  );

export const Navbar = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const location = useLocation();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let ignore = false;
    if (!user) {
      setIsAdmin(false);
      return;
    }
    (async () => {
      try {
        const { data } = await neon
          .from("user_roles")
          .select("role")
          .eq("user_id", user.id);
        let admin = !!data?.some((r: { role: string }) => r.role === "admin");
        if (!admin) {
          const { data: { session } } = await neon.auth.getSession();
          if (session?.access_token) {
            const res = await fetch("/api/auth/admin-status", {
              headers: { Authorization: `Bearer ${session.access_token}` },
            });
            if (res.ok) {
              const payload = (await res.json()) as { isAdmin?: boolean };
              admin = Boolean(payload?.isAdmin);
            }
          }
        }
        if (!ignore) setIsAdmin(admin);
      } catch {
        if (!ignore) setIsAdmin(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [user]);

  const isAdminRoute = location.pathname.startsWith("/admin");
  const adminOnlyHeader = isAdminRoute || isAdmin;

  const handleSignOut = async () => {
    await signOut();
    toast({ title: "Signed out successfully" });
    navigate("/auth", { replace: true });
  };

  const closeMobile = () => setMobileMenuOpen(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  if (adminOnlyHeader) {
    return (
      <nav className="fixed top-0 left-0 right-0 z-50 bg-black text-white border-b border-neutral-800 h-16">
        <div className="container mx-auto px-4 sm:px-8 h-full">
          <div className="flex items-center justify-between h-full">
            <Link to="/admin" className="text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              ZedBute
            </Link>

            <div className="flex items-center gap-2">
              {location.pathname !== "/admin" && (
                <Link to="/admin" className={linkClass(location.pathname === "/admin")}>
                  Admin Dashboard
                </Link>
              )}
              <ThemeToggle onBlackSurface />
              {user ? (
                <Button
                  onClick={handleSignOut}
                  variant="outline"
                  size="sm"
                  className="h-9 border-white/25 bg-black text-white hover:bg-white/10 hover:text-white"
                >
                  Sign Out
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="h-9 bg-white text-black hover:bg-neutral-200 font-medium rounded-md"
                  onClick={() => navigate("/auth")}
                >
                  Login
                </Button>
              )}
            </div>
          </div>
        </div>
      </nav>
    );
  }

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-black text-white border-b border-neutral-800">
      <div className="container mx-auto px-4 sm:px-8">
        <div className="flex items-center justify-between h-16">
          <Link
            to={user ? "/dashboard" : "/"}
            className="text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            onClick={closeMobile}
          >
            ZedBute
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center gap-1">
            {!user && <Link to="/" className={linkClass(location.pathname === "/")}>Home</Link>}
            <Link to="/upload-release" className={linkClass(location.pathname === "/upload-release")}>Upload Release</Link>
            {user && (
              <>
                <Link to="/dashboard" className={linkClass(location.pathname === "/dashboard")}>Dashboard</Link>
                <Link to="/dashboard/analytics" className={linkClass(location.pathname === "/dashboard/analytics")}>Analytics</Link>
                <Link to="/dashboard/royalties" className={linkClass(location.pathname === "/dashboard/royalties")}>Royalties</Link>
                <Link to="/verify" className={linkClass(location.pathname === "/verify")}>Get Verified</Link>
                <Link to="/spotify-claim" className={linkClass(location.pathname === "/spotify-claim")}>Claim Spotify</Link>
                <Link to="/boomplay-claim" className={linkClass(location.pathname === "/boomplay-claim")}>Claim Boomplay</Link>
                <Link to="/playlists" className={linkClass(location.pathname === "/playlists")}>My Playlists</Link>
                <Link to="/settings" className={linkClass(location.pathname === "/settings")}>Settings</Link>
              </>
            )}
            <Link to="/pricing" className={linkClass(location.pathname === "/pricing")}>Pricing</Link>
            <Link to="/premium" className={linkClass(location.pathname === "/premium")}>Premium</Link>
            <Link to="/blog" className={linkClass(location.pathname === "/blog")}>Blog</Link>
            <ThemeToggle onBlackSurface />
            {user ? (
              <Button
                onClick={handleSignOut}
                variant="outline"
                size="sm"
                className="ml-1 border-white/25 bg-black text-white hover:bg-white/10 hover:text-white"
              >
                Sign Out
              </Button>
            ) : (
              <div className="flex items-center gap-2 ml-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-neutral-200 hover:bg-white/10 hover:text-white"
                  onClick={() => navigate('/auth')}
                >
                  Login
                </Button>
                <Button
                  size="sm"
                  className="rounded-md bg-white text-black hover:bg-neutral-200 font-medium px-4"
                  onClick={() => navigate('/upload-release')}
                >
                  Start Release
                </Button>
              </div>
            )}
          </div>

          {/* Mobile Auth Button + Hamburger Toggle */}
          <div className="md:hidden flex items-center gap-2">
            {user ? (
              <Button
                onClick={handleSignOut}
                variant="outline"
                size="sm"
                className="h-9 border-white/25 bg-black text-white hover:bg-white/10 hover:text-white"
              >
                Sign Out
              </Button>
            ) : (
              <Button
                size="sm"
                className="h-9 rounded-md bg-white text-black hover:bg-neutral-200 font-medium"
                onClick={() => navigate("/auth")}
              >
                Login
              </Button>
            )}
            <button
              className="flex items-center justify-center h-11 w-11 rounded-md text-white hover:bg-white/10 transition-colors"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Slide-down Panel */}
      <div
        className={cn(
          "md:hidden overflow-hidden transition-all duration-300 ease-out bg-black text-white",
          mobileMenuOpen ? "max-h-[540px] opacity-100" : "max-h-0 opacity-0"
        )}
      >
        <div className="container mx-auto px-4 pb-4 space-y-1 border-t border-white/15 pt-2">
          {!user && <Link to="/" className={mobileLinkClass(location.pathname === "/")} onClick={closeMobile}>Home</Link>}
          <Link to="/upload-release" className={mobileLinkClass(location.pathname === "/upload-release")} onClick={closeMobile}>Upload Release</Link>
          {user && (
            <>
              <Link to="/dashboard" className={mobileLinkClass(location.pathname === "/dashboard")} onClick={closeMobile}>Dashboard</Link>
              <Link to="/dashboard/analytics" className={mobileLinkClass(location.pathname === "/dashboard/analytics")} onClick={closeMobile}>Analytics</Link>
              <Link to="/dashboard/royalties" className={mobileLinkClass(location.pathname === "/dashboard/royalties")} onClick={closeMobile}>Royalties</Link>
              <Link to="/verify" className={mobileLinkClass(location.pathname === "/verify")} onClick={closeMobile}>Get Verified</Link>
              <Link to="/spotify-claim" className={mobileLinkClass(location.pathname === "/spotify-claim")} onClick={closeMobile}>Claim Spotify</Link>
              <Link to="/boomplay-claim" className={mobileLinkClass(location.pathname === "/boomplay-claim")} onClick={closeMobile}>Claim Boomplay</Link>
              <Link to="/playlists" className={mobileLinkClass(location.pathname === "/playlists")} onClick={closeMobile}>My Playlists</Link>
              <Link to="/settings" className={mobileLinkClass(location.pathname === "/settings")} onClick={closeMobile}>Settings</Link>
            </>
          )}
          <Link to="/pricing" className={mobileLinkClass(location.pathname === "/pricing")} onClick={closeMobile}>Pricing</Link>
          <Link to="/premium" className={mobileLinkClass(location.pathname === "/premium")} onClick={closeMobile}>Premium</Link>
          <Link to="/blog" className={mobileLinkClass(location.pathname === "/blog")} onClick={closeMobile}>Blog</Link>
          <div className="pt-2 space-y-2 border-t border-white/15">
            <div className="pt-1">
              <ThemeToggle onBlackSurface className="w-full justify-start" />
            </div>
            {user ? (
              <Button
                onClick={handleSignOut}
                variant="outline"
                size="sm"
                className="w-full h-11 border-white/25 bg-black text-white hover:bg-white/10 hover:text-white"
              >
                Sign Out
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => { navigate("/auth"); closeMobile(); }}
                  className="w-full h-11 text-white hover:bg-white/10 hover:text-white"
                >
                  Login
                </Button>
                <Button
                  size="sm"
                  onClick={() => { navigate("/upload-release"); closeMobile(); }}
                  className="w-full h-11 rounded-md bg-white text-black hover:bg-neutral-200 font-medium"
                >
                  Start Release
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
};
