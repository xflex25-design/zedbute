import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const ReleaseSuccess = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isFreeUpload = searchParams.get("free") === "1";

  return (
    <ArtistWorkspaceLayout activeRoute="success" breadcrumb="Music > Release Submitted" maxWidthClass="max-w-md">
      <Card className="w-full rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-center animate-fade-in">
        <CardContent className="pt-12 pb-10 space-y-4">
          <CheckCircle2 className="mx-auto h-14 w-14 text-black dark:text-white" />
          <h1 className="text-2xl font-bold tracking-tight">
            {isFreeUpload ? "Release Submitted!" : "Payment Successful!"}
          </h1>
          <p className="text-base text-neutral-500 dark:text-neutral-400">
            Your music release is now <strong className="text-black dark:text-white">in review</strong> and will be
            distributed within <strong className="text-black dark:text-white">2 weeks</strong>.
          </p>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            You'll receive a notification once your music is live on all platforms within 2 weeks.
          </p>
          <Button className="w-full mt-4 rounded-md" onClick={() => navigate("/dashboard")}>
            Go to Dashboard
          </Button>
        </CardContent>
      </Card>
    </ArtistWorkspaceLayout>
  );
};

export default ReleaseSuccess;