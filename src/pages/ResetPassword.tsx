import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Music2, Loader2, CheckCircle2, AlertCircle } from "lucide-react";

const ResetPassword = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "done" | "error">("loading");
  const navigate = useNavigate();
  const { toast } = useToast();
  const { updatePassword } = useAuth();

  useEffect(() => {
    let cancelled = false;
    let formReady = false;

    const setup = async () => {
      const urlToken = new URLSearchParams(window.location.search).get("token");
      if (urlToken) {
        if (cancelled) return;
        formReady = true;
        setResetToken(urlToken);
        setShowForm(true);
        setStatus("ready");
        return;
      }

      const { data: { session } } = await neon.auth.getSession();

      if (cancelled) return;

      if (session) {
        formReady = true;
        setShowForm(true);
        setStatus("ready");
        return;
      }

      const { data: { subscription } } = neon.auth.onAuthStateChange(
        (event, session) => {
          if (cancelled) return;
          if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session) {
            formReady = true;
            setShowForm(true);
            setStatus("ready");
          }
        }
      );

      setTimeout(() => {
        if (cancelled) return;
        if (!session && !formReady) {
          setStatus("error");
        }
      }, 5000);

      return () => {
        subscription.unsubscribe();
      };
    };

    setup();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    if (password !== confirmPassword) {
      toast({ title: "Error", description: "Passwords do not match.", variant: "destructive" });
      setLoading(false);
      return;
    }
    if (password.length < 6) {
      toast({ title: "Error", description: "Password must be at least 6 characters.", variant: "destructive" });
      setLoading(false);
      return;
    }

    try {
      const errorMsg = await updatePassword(
        password,
        resetToken ? { token: resetToken } : undefined
      );
      if (errorMsg) {
        toast({ title: "Error", description: errorMsg, variant: "destructive" });
      } else {
        setStatus("done");
        toast({ title: "Password updated!", description: "You can now login with your new password." });
        await neon.auth.signOut().catch(() => {});
        setTimeout(() => navigate("/auth"), 2000);
      }
    } catch {
      toast({ title: "Error", description: "Something went wrong.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-neutral-950 text-black dark:text-white">
      <header className="h-16 bg-black text-white border-b border-neutral-800 px-4 sm:px-6 flex items-center justify-between">
        <Link to="/" className="text-2xl font-bold tracking-tight text-white">
          ZedBute
        </Link>
        <ThemeToggle onBlackSurface />
      </header>
      <div className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-md rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 animate-fade-in">
          <CardHeader className="text-center">
            <div className="flex justify-center mb-4">
              <div className="h-12 w-12 rounded-md bg-black dark:bg-white flex items-center justify-center">
                <Music2 className="h-6 w-6 text-white dark:text-black" />
              </div>
            </div>
            {status === "loading" && (
              <>
                <CardTitle className="text-2xl font-bold tracking-tight">Checking Session</CardTitle>
                <CardDescription>Verifying your reset link...</CardDescription>
              </>
            )}
            {status === "ready" && (
              <>
                <CardTitle className="text-2xl font-bold tracking-tight">Set New Password</CardTitle>
                <CardDescription>Enter your new password below</CardDescription>
              </>
            )}
            {status === "done" && (
              <>
                <CardTitle className="text-2xl font-bold tracking-tight flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-6 w-6 text-black dark:text-white" />
                  Password Updated
                </CardTitle>
                <CardDescription>Redirecting you to login...</CardDescription>
              </>
            )}
            {status === "error" && (
              <>
                <CardTitle className="text-2xl font-bold tracking-tight flex items-center justify-center gap-2">
                  <AlertCircle className="h-6 w-6 text-destructive" />
                  Invalid Link
                </CardTitle>
                <CardDescription>
                  This password reset link is invalid or has expired.
                </CardDescription>
              </>
            )}
          </CardHeader>
          <CardContent>
            {status === "loading" && (
              <div className="flex justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-black dark:text-white" />
              </div>
            )}

            {status === "ready" && showForm && (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="new-password">New Password</Label>
                  <Input
                    id="new-password"
                    type="password"
                    placeholder="Enter new password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    maxLength={100}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm Password</Label>
                  <Input
                    id="confirm-password"
                    type="password"
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    minLength={6}
                    maxLength={100}
                  />
                </div>
                <Button type="submit" className="w-full" variant="default" disabled={loading}>
                  {loading ? "Updating..." : "Update Password"}
                </Button>
              </form>
            )}

            {status === "error" && (
              <Button variant="outline" className="w-full" onClick={() => navigate("/auth")}>
                Return to Login
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default ResetPassword;
