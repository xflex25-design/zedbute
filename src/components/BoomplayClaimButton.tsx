import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

const BOOMPLAY_CLAIM_URL = "https://www.boomplay.com/artists/claim";

export function BoomplayClaimButton() {
  return (
    <div className="space-y-2 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-4">
      <Button
        asChild
        className="w-full"
      >
        <a
          href={BOOMPLAY_CLAIM_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Claim Your Artist Profile on Boomplay
          <ExternalLink className="h-4 w-4" />
        </a>
      </Button>
      <p className="text-sm text-muted-foreground">
        You&apos;ll complete your artist claim directly on Boomplay. We don&apos;t submit this on your behalf. You can only claim if you already have your songs on streaming platforms.
      </p>
    </div>
  );
}
