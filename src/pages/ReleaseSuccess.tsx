import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const ReleaseSuccess = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isFreeUpload = searchParams.get("free") === "1";

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <Card className="w-full max-w-sm sm:max-w-md text-center animate-fade-in">
        <CardContent className="pt-12 pb-10 space-y-4">
          <CheckCircle2 className="mx-auto h-16 w-16 text-foreground" />
          <h1 className="text-2xl font-bold">
            {isFreeUpload ? "Release Submitted!" : "Payment Successful!"}
          </h1>
          <p className="text-base text-muted-foreground">
            Your music release is now <strong>in review</strong> and will be
            distributed within <strong>2 weeks</strong>.
          </p>
          <p className="text-sm text-muted-foreground">
            You'll receive a notification once your music is live on all platforms within 2 weeks.
          </p>
          <Button className="w-full mt-4" onClick={() => navigate("/dashboard")}>
            Go to Dashboard
          </Button>
        </CardContent>
      </Card>
    </div>
  );
};

export default ReleaseSuccess;