import { Navbar } from "@/components/Navbar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, Music, Disc3, Disc, Crown, Clock, ShieldCheck, ExternalLink, Globe, Headphones } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { neon } from "@/integrations/neon/client";

const ZMW_PER_USD = 25;
const usd = (zmw: number) => `≈ $${(zmw / ZMW_PER_USD).toFixed(2)} USD`;

const plans = [
  {
    icon: Music,
    name: "Single",
    price: 24,
    tagline: "One track",
    path: "/upload-release",
    features: [
      "1 track per release",
      "150+ platforms (Spotify, Apple, Boomplay, Audiomack, TikTok)",
      "Keep 100% of royalties",
      "Pay with Mobile Money or Card",
      "Live within ~2 weeks",
    ],
    footerNote: "No yearly fee. Never taken down.",
    highlight: false,
    testid: "pricing-single-card",
  },
  {
    icon: Disc3,
    name: "EP",
    price: 200,
    tagline: "Up to 7 tracks",
    path: "/upload-ep",
    features: [
      "Up to 7 tracks per release",
      "150+ platforms (Spotify, Apple, Boomplay, Audiomack, TikTok)",
      "Keep 100% of royalties",
      "Pay with Mobile Money or Card",
      "Live within ~2 weeks",
    ],
    footerNote: "No yearly fee. Never taken down.",
    highlight: true,
    testid: "pricing-ep-card",
  },
  {
    icon: Disc,
    name: "Album",
    price: 500,
    tagline: "8+ tracks",
    path: "/upload-album",
    features: [
      "Up to 15+ tracks per release",
      "150+ platforms (Spotify, Apple, Boomplay, Audiomack, TikTok)",
      "Keep 100% of royalties",
      "Pay with Mobile Money or Card",
      "Live within ~2 weeks",
    ],
    footerNote: "No yearly fee. Never taken down.",
    highlight: false,
    testid: "pricing-album-card",
  },
];

const premiumPlans = [
  {
    id: "monthly",
    name: "Monthly",
    price: 170,
    period: "per month",
    tagline: "Flexible, cancel anytime",
    highlight: false,
  },
  {
    id: "yearly",
    name: "Yearly",
    price: 500,
    period: "per year",
    tagline: "Save K1,540 vs paying monthly",
    highlight: true,
  },
];

const premiumFeatures = [
  "Full access to music.zedbute.com",
  "Unlimited uploads for your whole subscription period",
  "See your analytics — streams, listeners and performance",
  "Choose which platforms you distribute to",
];

type Subscription = {
  id: string;
  plan: string;
  status: string;
  payment_status: string;
  expires_at: string | null;
  created_at: string;
};

const Pricing = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);

  useEffect(() => {
    neon.auth.getSession().then(({ data: { session } }) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) {
        neon
          .from("premium_subscriptions")
          .select("id, plan, status, payment_status, expires_at, created_at")
          .eq("user_id", currentUser.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
          .then(({ data }) => setSubscription((data as Subscription | null) ?? null));
      }
    });
  }, []);

  const subscribe = (plan: (typeof premiumPlans)[number]) => {
    if (!user) {
      navigate("/auth");
      return;
    }
    navigate(`/payment?type=premium&plan=${plan.id}&amount=${plan.price}`);
  };

  return (
    <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white">
      <Navbar />
      <div className="container mx-auto px-4 pt-24 pb-16">
        {/* Top Header */}
        <div className="text-center mb-10 sm:mb-14 max-w-2xl mx-auto">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight mb-3 text-balance">
            Simple, Zambian Pricing. In Kwacha.
          </h1>
          <p className="text-base sm:text-xl text-neutral-500 dark:text-neutral-400 px-2">
            No dollars. No yearly renewals unless you want them. Keep 100% royalties, always.
          </p>
        </div>

        {/* Section Title above one-time cards */}
        <div className="text-center mb-8 max-w-2xl mx-auto">
          <h2 className="text-xl sm:text-3xl font-bold tracking-tight mb-2 text-balance">
            Pay Once. Your Music Stays Forever.
          </h2>
          <p className="text-sm sm:text-base text-neutral-500 dark:text-neutral-400">
            Best for singles, EPs, albums. Live on Spotify, Boomplay, TikTok & 150+ stores.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
          {plans.map((plan) => (
            <Card
              key={plan.name}
              data-testid={plan.testid}
              className={`relative rounded-md transition-colors ${
                plan.highlight
                  ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
                  : "bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800"
              }`}
            >
              {plan.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-neutral-900 text-white border border-neutral-700 dark:bg-neutral-100 dark:text-black dark:border-neutral-300 px-3 py-1 rounded-md text-xs font-semibold tracking-wide">
                  Most Popular
                </div>
              )}
              <CardHeader className="text-center pt-6 sm:pt-8">
                <div
                  className={`mx-auto mb-3 h-11 w-11 rounded-md flex items-center justify-center ${
                    plan.highlight
                      ? "bg-white text-black dark:bg-black dark:text-white"
                      : "bg-black text-white dark:bg-white dark:text-black"
                  }`}
                >
                  <plan.icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-xl sm:text-2xl">{plan.name}</CardTitle>
                <CardDescription className={plan.highlight ? "text-neutral-300 dark:text-neutral-600" : ""}>
                  {plan.tagline}
                </CardDescription>
                <div className="mt-3 space-y-1">
                  <div className="text-4xl font-bold tracking-tight" data-testid={`${plan.testid}-price-zmw`}>K{plan.price}</div>
                  <div className={`text-sm ${plan.highlight ? "text-neutral-300 dark:text-neutral-600" : "text-neutral-500 dark:text-neutral-400"}`} data-testid={`${plan.testid}-price-usd`}>{usd(plan.price)}</div>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 mb-4">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check className={`h-4 w-4 shrink-0 mt-0.5 ${plan.highlight ? "text-white dark:text-black" : "text-black dark:text-white"}`} />
                      <span className="text-sm">{feature}</span>
                    </li>
                  ))}
                </ul>
                <p className={`text-xs text-center mb-5 italic ${plan.highlight ? "text-neutral-300 dark:text-neutral-600" : "text-neutral-500 dark:text-neutral-400"}`}>
                  {plan.footerNote}
                </p>
                <Button
                  className={`w-full h-10 rounded-md font-semibold ${
                    plan.highlight
                      ? "bg-white text-black hover:bg-neutral-200 dark:bg-black dark:text-white dark:hover:bg-neutral-800"
                      : "bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                  }`}
                  data-testid={`${plan.testid}-cta`}
                  onClick={() => navigate(plan.path)}
                >
                  {user ? "Upload a Release" : `Start ${plan.name}`}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Comparison line below 3 cards */}
        <div className="mt-8 text-center">
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
            DistroKid charges $22.99/year EVERY year. ZedBute: K24 once. Forever.
          </p>
        </div>

        {/* Trust-building badges / icons */}
        <div className="mt-6 max-w-3xl mx-auto grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
          <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-black dark:text-white shrink-0" />
            <span className="text-sm font-medium">100% Secure</span>
          </div>
          <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-2.5">
            <Globe className="h-5 w-5 text-black dark:text-white shrink-0" />
            <span className="text-sm font-medium">Zambian Owned</span>
          </div>
          <div className="p-3.5 rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-2.5">
            <Headphones className="h-5 w-5 text-black dark:text-white shrink-0" />
            <span className="text-sm font-medium">Support 24/7</span>
          </div>
        </div>

        <div className="mt-6 max-w-2xl mx-auto text-center space-y-2">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Artist verification (Spotify / YouTube) carries a one-time processing fee of <strong className="text-black dark:text-white">K260</strong> ({usd(260)}).
          </p>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Pay in Kwacha via Mobile Money (Airtel, MTN, Zamtel) or by card. USD amounts are approximate at K{ZMW_PER_USD} = $1 and shown for reference only — you are charged in ZMW.
          </p>
        </div>

        {/* Premium Section */}
        <div className="mt-20 pt-12 border-t border-neutral-200 dark:border-neutral-800">
          <div className="text-center mb-8 max-w-2xl mx-auto">
            <div className="mx-auto mb-4 h-12 w-12 rounded-md bg-black text-white dark:bg-white dark:text-black flex items-center justify-center">
              <Crown className="h-6 w-6" />
            </div>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight mb-3 text-balance">
              OR GO UNLIMITED - ZedBute Premium
            </h2>
            <p className="text-base sm:text-lg text-neutral-500 dark:text-neutral-400 px-2">
              One subscription unlocks full access to music.zedbute.com — our premium artist platform with analytics & unlimited uploads.
            </p>
          </div>

          {subscription && (
            <div className="max-w-2xl mx-auto mb-8" data-testid="premium-status-card">
              {subscription.status === "pending_approval" ? (
                <div className="p-4 rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-start gap-3">
                  <Clock className="h-5 w-5 text-black dark:text-white shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-black dark:text-white">
                      {subscription.plan === "yearly" ? "Yearly" : "Monthly"} Premium — pending approval
                    </p>
                    <p className="text-sm text-neutral-500 dark:text-neutral-400">
                      Your payment was received. Our team approves every account manually — you'll get access within 24 hours.
                    </p>
                  </div>
                </div>
              ) : subscription.status === "approved" ? (
                <div className="p-4 rounded-md bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white flex items-start gap-3">
                  <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold">
                      {subscription.plan === "yearly" ? "Yearly" : "Monthly"} Premium — active
                      {subscription.expires_at && ` until ${new Date(subscription.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`}
                    </p>
                    <a
                      href="https://music.zedbute.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="premium-open-music-link"
                      className="text-sm font-semibold underline underline-offset-4 hover:opacity-80 transition-opacity inline-flex items-center gap-1 mt-1"
                    >
                      Open music.zedbute.com <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-3xl mx-auto">
            {premiumPlans.map((plan) => (
              <Card
                key={plan.id}
                data-testid={`premium-${plan.id}-card`}
                className={`relative rounded-md transition-colors ${
                  plan.highlight
                    ? "bg-black text-white border-black dark:bg-white dark:text-black dark:border-white"
                    : "bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800"
                }`}
              >
                {plan.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-neutral-900 text-white border border-neutral-700 dark:bg-neutral-100 dark:text-black dark:border-neutral-300 px-3 py-1 rounded-md text-xs font-semibold">
                    Best Value
                  </div>
                )}
                <CardHeader className="text-center pt-8">
                  <CardTitle className="text-xl">{plan.name}</CardTitle>
                  <CardDescription className={plan.highlight ? "text-neutral-300 dark:text-neutral-600" : ""}>{plan.tagline}</CardDescription>
                  <div className="mt-3 space-y-1">
                    <div className="text-4xl font-bold tracking-tight" data-testid={`premium-${plan.id}-price`}>K{plan.price}</div>
                    <div className={`text-sm ${plan.highlight ? "text-neutral-300 dark:text-neutral-600" : "text-neutral-500 dark:text-neutral-400"}`}>{plan.period} | {usd(plan.price)}</div>
                  </div>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2.5 mb-6">
                    {premiumFeatures.map((feature) => (
                      <li key={feature} className="flex items-start gap-2">
                        <Check className={`h-4 w-4 shrink-0 mt-0.5 ${plan.highlight ? "text-white dark:text-black" : "text-black dark:text-white"}`} />
                        <span className="text-sm">{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <Button
                    className={`w-full rounded-md font-semibold ${
                      plan.highlight
                        ? "bg-white text-black hover:bg-neutral-200 dark:bg-black dark:text-white dark:hover:bg-neutral-800"
                        : "bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                    }`}
                    data-testid={`premium-${plan.id}-subscribe`}
                    onClick={() => subscribe(plan)}
                  >
                    Subscribe {plan.name}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="mt-10 max-w-2xl mx-auto space-y-3 text-center">
            <div className="p-4 rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                After you pay, our team manually reviews and approves your Premium account within 24 hours. Once approved, your access to music.zedbute.com is unlocked.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Pricing;
