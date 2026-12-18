import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { useNavigate } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { useToast } from "@/hooks/use-toast";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Wallet,
  ArrowUpRight,
  Download,
  Smartphone,
  CreditCard,
  X,
} from "lucide-react";

const PAYMENT_METHODS = [
  { value: "MTN_MOMO", label: "MTN Mobile Money", icon: Smartphone, color: "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white" },
  { value: "AIRTEL_MONEY", label: "Airtel Money", icon: Smartphone, color: "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white" },
];

const DashboardRoyalties = () => {
  const [user, setUser] = useState<any>(null);
  const [wallet, setWallet] = useState<any>(null);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<string>("MTN_MOMO");
  const { toast } = useToast();
  const navigate = useNavigate();

  const [amount, setAmount] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [accountName, setAccountName] = useState("");

  const fetchData = async (userId: string) => {
    const [{ data: walletData }, { data: payoutsData }] = await Promise.all([
      neon.from("artist_royalties").select("*").eq("user_id", userId).maybeSingle(),
      neon.from("payout_requests").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    ]);
    setWallet(walletData);
    setPayouts(payoutsData ?? []);
  };

  useEffect(() => {
    let ignore = false;
    neon.auth.getSession().then(({ data: { session } }) => {
      if (ignore) return;
      if (!session) {
        navigate("/auth");
        return;
      }
      setUser(session.user);
      neon
        .from("profiles")
        .select("full_name")
        .eq("id", session.user.id)
        .maybeSingle()
        .then(({ data: profile }) => {
          if (profile?.full_name) setAccountName(profile.full_name);
        });
      fetchData(session.user.id).finally(() => {
        if (!ignore) setLoading(false);
      });
    });
    const { data: { subscription } } = neon.auth.onAuthStateChange((_event, session) => {
      if (ignore) return;
      if (session) {
        setUser(session.user);
        fetchData(session.user.id);
      }
    });
    return () => {
      ignore = true;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validatePhone = (phone: string) => {
    const zambiaPhoneRegex = /^(?:\+260|0)?(95|96|97|76|77)\d{7}$/;
    return zambiaPhoneRegex.test(phone);
  };

  const handlePayout = async () => {
    if (!user) return;
    const parsedAmount = parseFloat(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      toast({ title: "Invalid amount", description: "Please enter an amount greater than 0.", variant: "destructive" });
      return;
    }
    if (wallet && parsedAmount > wallet.current_balance) {
      toast({ title: "Insufficient balance", description: "Amount exceeds your available balance.", variant: "destructive" });
      return;
    }
    if (!validatePhone(phoneNumber)) {
      toast({ title: "Invalid phone number", description: "Please enter a valid Zambian mobile money number.", variant: "destructive" });
      return;
    }
    if (!accountName.trim()) {
      toast({ title: "Account name required", description: "Please enter the name registered on your Mobile Money SIM.", variant: "destructive" });
      return;
    }

    setSubmitting(true);
    const { error } = await neon.from("payout_requests").insert({
      user_id: user.id,
      amount: parsedAmount,
      payment_method: selectedMethod,
      phone_number: phoneNumber.trim(),
      account_name: accountName.trim(),
      status: "pending",
    });

    if (error) {
      toast({ title: "Request failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Payout requested", description: "Your withdrawal request has been submitted for review." });
      setShowPayoutForm(false);
      setAmount("");
      setPhoneNumber("");
      setAccountName("");
      setSelectedMethod("MTN_MOMO");
      if (user) fetchData(user.id);
    }
    setSubmitting(false);
  };

  const currentBalance = wallet?.current_balance ?? 0;
  const totalEarned = wallet?.total_earned ?? 0;
  const totalWithdrawn = wallet?.total_withdrawn ?? 0;

  const payoutStatusBadge = (status: string) => {
    switch (status) {
      case "completed":
        return <Badge className="bg-foreground text-background border-foreground">Completed</Badge>;
      case "pending":
        return <Badge variant="secondary" className="border border-border">Pending</Badge>;
      case "rejected":
        return <Badge variant="destructive">Rejected</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-neutral-950 text-black dark:text-white">
        <div className="text-center space-y-3">
          <Wallet className="h-10 w-10 animate-pulse text-black dark:text-white mx-auto" />
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Loading your wallet...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>ZedBute | Royalties & Payouts</title>
        <meta name="description" content="Manage your royalty earnings and request mobile money payouts." />
        <link rel="canonical" href="https://www.zedbute.com/dashboard/royalties" />
      </Helmet>

      <ArtistWorkspaceLayout activeRoute="payouts" breadcrumb="Royalties > Payout Requests">
        <div>
          <div className="mb-8">
            <h1 className="text-3xl font-bold tracking-tight mb-2">Royalties & Payouts</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Track your earnings and request withdrawals to MTN MoMo or Airtel Money.</p>
          </div>

          {/* Balance Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            <Card className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 rounded-md">
              <CardContent className="p-5">
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">Total Earned</p>
                <p className="text-2xl font-bold">K{totalEarned.toFixed(2)}</p>
              </CardContent>
            </Card>
            <Card className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 rounded-md">
              <CardContent className="p-5">
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">Total Withdrawn</p>
                <p className="text-2xl font-bold">K{totalWithdrawn.toFixed(2)}</p>
              </CardContent>
            </Card>
            <Card className="bg-white dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 rounded-md relative overflow-hidden">
              <CardContent className="p-5 relative">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">Available Balance</p>
                  <Wallet className="h-4 w-4 text-black dark:text-white" />
                </div>
                <p className="text-3xl font-bold">K{currentBalance.toFixed(2)}</p>
                {currentBalance > 0 && (
                  <Button
                    onClick={() => setShowPayoutForm(true)}
                    className="mt-3 w-full h-10 rounded-md font-semibold text-sm"
                  >
                    <ArrowUpRight className="h-4 w-4 mr-2" />
                    Request Payout
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Payout Form Modal */}
          {showPayoutForm && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/75" onClick={() => setShowPayoutForm(false)} />
              <div className="relative w-full max-w-lg bg-white dark:bg-neutral-950 text-black dark:text-white border border-neutral-200 dark:border-neutral-800 rounded-md p-6 sm:p-8 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-bold">Request Payout</h2>
                  <button onClick={() => setShowPayoutForm(false)} className="text-neutral-500 hover:text-black dark:hover:text-white transition-colors">
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium">Amount (K)</Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      min="0"
                      step="0.01"
                      max={currentBalance}
                      className="h-11"
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">Available: K{currentBalance.toFixed(2)}</p>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-sm font-medium">Payment Method</Label>
                    <div className="grid grid-cols-2 gap-3">
                      {PAYMENT_METHODS.map((method) => (
                        <button
                          key={method.value}
                          type="button"
                          onClick={() => setSelectedMethod(method.value)}
                          className={`flex flex-col items-center gap-2 p-4 rounded-md border transition-colors ${
                            selectedMethod === method.value
                              ? `${method.color}`
                              : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white"
                          }`}
                        >
                          <method.icon className="h-6 w-6" />
                          <span className="text-sm font-semibold">{method.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-sm font-medium">Mobile Money Phone Number</Label>
                    <Input
                      type="tel"
                      placeholder="097 123 4567"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="h-11"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-sm font-medium">Registered Account Name</Label>
                    <Input
                      type="text"
                      placeholder="Name on Mobile Money SIM"
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      className="h-11"
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">Must match the name registered on your {selectedMethod === "MTN_MOMO" ? "MTN" : "Airtel"} account.</p>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <Button
                      onClick={handlePayout}
                      disabled={submitting}
                      className="flex-1 h-11 rounded-md font-semibold disabled:opacity-70"
                    >
                      {submitting ? (
                        <>
                          <Wallet className="h-4 w-4 mr-2 animate-pulse" />
                          Submitting...
                        </>
                      ) : (
                        <>
                          <ArrowUpRight className="h-4 w-4 mr-2" />
                          Submit Request
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setShowPayoutForm(false)}
                      className="flex-1 h-11 rounded-md"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Payout History */}
          <Card className="bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 rounded-md">
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Download className="h-5 w-5" />
                Payout History
              </CardTitle>
            </CardHeader>
            <CardContent>
              {payouts.length === 0 ? (
                <div className="text-center py-10">
                  <Wallet className="mx-auto h-10 w-10 text-neutral-400 mb-2" />
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">No payouts yet</p>
                  {currentBalance > 0 && (
                    <Button
                      onClick={() => setShowPayoutForm(true)}
                      className="mt-4 font-semibold rounded-md"
                    >
                      Request Your First Payout
                    </Button>
                  )}
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payouts.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-sm">{new Date(p.created_at).toLocaleDateString()}</TableCell>
                        <TableCell className="text-sm">
                          {p.payment_method === "MTN_MOMO" ? "MTN MoMo" : "Airtel Money"}
                        </TableCell>
                        <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">{p.phone_number}</TableCell>
                        <TableCell className="text-right font-medium">K{parseFloat(p.amount).toFixed(2)}</TableCell>
                        <TableCell className="text-right">{payoutStatusBadge(p.status)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      </ArtistWorkspaceLayout>
    </>
  );
};

export default DashboardRoyalties;
