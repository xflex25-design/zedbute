import { ReactNode, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  Bell,
  ClipboardList,
  Crown,
  Disc,
  Home,
  ListMusic,
  LogOut,
  Megaphone,
  Menu,
  Radio,
  Settings,
  ShieldAlert,
  ShieldCheck,
  User,
  Wallet,
  X,
  Loader2,
} from "lucide-react";

export type AdminWorkspaceRoute =
  | "submissions"
  | "distribution-engine"
  | "playlists"
  | "playlist-submissions"
  | "spotify-claims"
  | "payouts"
  | "premium"
  | "promotions";

interface AdminWorkspaceLayoutProps {
  activeRoute: AdminWorkspaceRoute;
  breadcrumb: string;
  children?: ReactNode;
  maxWidthClass?: string;
  pendingCount?: number;
  isLoading?: boolean;
  isDenied?: boolean;
  deniedMessage?: string;
}

interface NavItem {
  id: AdminWorkspaceRoute;
  label: string;
  path: string;
  icon: typeof Disc;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    heading: "Catalog",
    items: [
      { id: "submissions", label: "Submissions", path: "/admin", icon: Disc },
      {
        id: "distribution-engine",
        label: "Distribution Engine",
        path: "/admin/distribution-engine",
        icon: Radio,
      },
      { id: "playlists", label: "Playlists", path: "/admin/playlists", icon: ListMusic },
    ],
  },
  {
    heading: "Requests",
    items: [
      {
        id: "playlist-submissions",
        label: "Playlist Submissions",
        path: "/admin/playlist-submissions",
        icon: ClipboardList,
      },
      {
        id: "spotify-claims",
        label: "Platform Claims",
        path: "/admin/spotify-claims",
        icon: ShieldCheck,
      },
    ],
  },
  {
    heading: "Finance & Plans",
    items: [
      { id: "payouts", label: "Payouts & Accounting", path: "/admin/payouts", icon: Wallet },
      { id: "premium", label: "Premium Subs", path: "/admin/premium", icon: Crown },
      { id: "promotions", label: "Promotions", path: "/admin/promotions", icon: Megaphone },
    ],
  },
];

function computeInitials(name?: string | null, email?: string | null): string {
  const source = (name || "").trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
  const emailName = (email || "").split("@")[0]?.trim();
  if (emailName) {
    return emailName.slice(0, 2).toUpperCase();
  }
  return "AD";
}

export function AdminWorkspaceLayout({
  activeRoute,
  breadcrumb,
  children,
  maxWidthClass = "max-w-6xl",
  pendingCount,
  isLoading = false,
  isDenied = false,
  deniedMessage = "You don't have access to this page.",
}: AdminWorkspaceLayoutProps) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const displayName = useMemo(() => {
    const metaName =
      typeof user?.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name.trim()
        : "";
    return metaName || "ZedBute Admin";
  }, [user]);

  const email = user?.email || "";
  const initials = useMemo(
    () => computeInitials(displayName, email),
    [displayName, email]
  );

  const handleSignOut = async () => {
    await signOut();
    toast({ title: "Signed out successfully" });
    navigate("/auth", { replace: true });
  };

  const renderSidebarBody = (isMobileDrawer: boolean) => {
    const go = (path: string) => {
      if (isMobileDrawer) setDrawerOpen(false);
      navigate(path);
    };

    return (
      <div className="flex flex-col h-full text-white">
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/15 shrink-0">
          <Link
            to="/admin"
            onClick={() => isMobileDrawer && setDrawerOpen(false)}
            className="flex items-center gap-3 min-w-0"
          >
            <div className="w-9 h-9 rounded-md bg-white text-black flex items-center justify-center font-bold text-xs tracking-tight shrink-0">
              ZB
            </div>
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight text-white leading-none truncate">
                ZedBute
              </p>
              <p className="text-[11px] text-neutral-400 mt-1 leading-none">
                Admin console
              </p>
            </div>
          </Link>

          {isMobileDrawer && (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="w-9 h-9 rounded-full border border-white/20 text-neutral-300 hover:text-white hover:border-white flex items-center justify-center transition-colors"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 px-4 py-5 space-y-6 overflow-y-auto" aria-label="Admin console navigation">
          <div>
            <button
              type="button"
              onClick={() => go("/dashboard")}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              <Home className="h-4 w-4 shrink-0" />
              <span className="truncate">Home</span>
            </button>
          </div>

          {ADMIN_NAV_GROUPS.map((group) => (
            <div key={group.heading} className="space-y-1.5">
              <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                {group.heading}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => go(item.path)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors ${
                        isActive
                          ? "bg-white text-black font-semibold"
                          : "text-neutral-300 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-white/15 space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={() => go("/settings")}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span className="truncate">Account settings</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="truncate">Sign out</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex flex-col md:flex-row">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden md:flex w-64 bg-black text-white flex-col shrink-0 border-r border-neutral-800 sticky top-0 h-screen">
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Slide-Over Drawer with Dimmed Backdrop */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[84vw] bg-black text-white h-full border-r border-neutral-800 z-10 flex flex-col">
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 bg-black text-white px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-40 border-b border-neutral-800">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="md:hidden p-2 text-white hover:bg-white/10 rounded-md transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
              aria-label="Open admin menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <Link
              to="/admin"
              className="md:hidden flex items-center gap-2.5 shrink-0"
            >
              <div className="w-8 h-8 rounded-md bg-white text-black flex items-center justify-center font-bold text-[11px] tracking-tight">
                ZB
              </div>
              <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
                ZedBute
              </span>
            </Link>

            <p className="hidden md:block text-sm text-neutral-300 truncate">
              {breadcrumb}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle onBlackSurface />

            <button
              type="button"
              onClick={() => navigate("/admin")}
              className="relative p-2 rounded-md border bg-black text-white border-white/25 hover:border-white transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Submission queue"
              title="Submission queue"
            >
              <Bell className="h-4 w-4" />
              {typeof pendingCount === "number" && pendingCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-black text-[10px] font-bold flex items-center justify-center tabular-nums border border-black">
                  {pendingCount > 99 ? "99+" : pendingCount}
                </span>
              )}
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="h-9 w-9 rounded-full bg-white text-black font-bold text-xs flex items-center justify-center hover:bg-neutral-200 transition-colors shrink-0 border border-white/30"
                  aria-label="Open admin account menu"
                >
                  {initials}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-60 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-black dark:text-white p-1.5"
              >
                <DropdownMenuLabel className="px-2.5 py-2 font-normal">
                  <p className="text-sm font-semibold truncate text-black dark:text-white">
                    {displayName}
                  </p>
                  {email && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      {email}
                    </p>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-neutral-200 dark:bg-neutral-800" />
                <DropdownMenuItem
                  onClick={() => navigate("/dashboard")}
                  className="cursor-pointer rounded-md px-2.5 py-2 text-sm flex items-center gap-2.5"
                >
                  <Home className="h-4 w-4 text-neutral-500" />
                  Artist Home
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => navigate("/settings")}
                  className="cursor-pointer rounded-md px-2.5 py-2 text-sm flex items-center gap-2.5"
                >
                  <User className="h-4 w-4 text-neutral-500" />
                  Account
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-neutral-200 dark:bg-neutral-800" />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="cursor-pointer rounded-md px-2.5 py-2 text-sm flex items-center gap-2.5 text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className={`flex-1 w-full ${maxWidthClass} mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col`}>
          <div className="flex-1">
            {isLoading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3">
                <Loader2 className="h-6 w-6 animate-spin text-black dark:text-white" />
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Loading admin console...
                </p>
              </div>
            ) : isDenied ? (
              <div className="max-w-md mx-auto py-12">
                <div className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-6 text-center space-y-3">
                  <ShieldAlert className="h-10 w-10 mx-auto text-destructive" />
                  <h2 className="text-xl font-bold">Admins only</h2>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    {deniedMessage}
                  </p>
                  <Button className="rounded-md" onClick={() => navigate("/dashboard")}>
                    Back to Dashboard
                  </Button>
                </div>
              </div>
            ) : (
              children
            )}
          </div>

          <footer className="mt-16 pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-500 dark:text-neutral-400">
            <span>2026 © ZedBute Admin Console</span>
            <div className="flex items-center gap-4">
              <Link to="/privacy" className="hover:text-black dark:hover:text-white hover:underline">
                Privacy Policy
              </Link>
              <Link to="/terms" className="hover:text-black dark:hover:text-white hover:underline">
                Terms of Use
              </Link>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
