import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useAuth } from "@/contexts/AuthContext";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { ArtistAnalyticsSection } from "@/components/once/ArtistAnalyticsSection";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2 } from "lucide-react";

const Analytics = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) {
      navigate("/auth");
    }
  }, [user, loading, navigate]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-black dark:text-white" />
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>ZedBute | Streaming Analytics</title>
        <meta
          name="description"
          content="View your real streaming performance across Spotify, Apple Music, YouTube Music, and other stores."
        />
      </Helmet>

      <ArtistWorkspaceLayout activeRoute="analytics-full" breadcrumb="Analytics > Full Analytics">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Streaming Analytics</h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
                Track streams, store shares, and individual track performance for your releases
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate("/dashboard")} className="gap-1.5 rounded-md">
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </Button>
          </div>

          <ArtistAnalyticsSection />
        </div>
      </ArtistWorkspaceLayout>
    </>
  );
};

export default Analytics;
