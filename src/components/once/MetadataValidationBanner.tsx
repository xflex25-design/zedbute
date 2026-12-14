import { AlertCircle, AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import type { ValidationReport } from "../../../server/once/types";

interface MetadataValidationBannerProps {
  report: ValidationReport | null;
  loading?: boolean;
  onJumpToField?: (field: string) => void;
}

const FRIENDLY_FIELD_MAP: Array<[RegExp, string]> = [
  [/\brelease\.primary_artist_name\b/gi, "Primary Artist"],
  [/\brelease\.primary_artists\b/gi, "Primary Artists"],
  [/\brelease\.title_version\b/gi, "Title Version"],
  [/\brelease\.title\b/gi, "Release Title"],
  [/\brelease\.cline_owner\b/gi, "C-Line Copyright Owner"],
  [/\brelease\.cline_year\b/gi, "C-Line Year"],
  [/\brelease\.pline_owner\b/gi, "P-Line Master Owner"],
  [/\brelease\.pline_year\b/gi, "P-Line Year"],
  [/\brelease\.contributors\b/gi, "Producer & Contributors"],
  [/\brelease\.cover_art_file_url\b/gi, "Cover Art"],
  [/\brelease\.distribution_store_ids\b/gi, "Distribution Stores"],
  [/\brelease\.release_date\b/gi, "Release Date"],
  [/\brelease\.original_release_date\b/gi, "Original Release Date"],
  [/\brelease\.audio_language\b/gi, "Audio Language"],
  [/\brelease\.genre\b/gi, "Genre"],
  [/\btracks\[\d+\]\.audio_file_url\b/gi, "Track Audio File"],
  [/\btracks\[\d+\]\.title\b/gi, "Track Title"],
  [/\btracks\[\d+\]\.writers\b/gi, "Songwriter Credits"],
  [/\btracks\[\d+\]\.isrc\b/gi, "ISRC Code"],
  [/\bONCE\b/g, "ZedBute"],
];

export function formatFriendlyValidationMessage(rawMessage?: string | null): string {
  let msg = (rawMessage || "").trim();
  if (!msg) return "Please review and complete this required field.";
  for (const [pattern, replacement] of FRIENDLY_FIELD_MAP) {
    msg = msg.replace(pattern, replacement);
  }
  return msg;
}

export function MetadataValidationBanner({
  report,
  loading,
  onJumpToField,
}: MetadataValidationBannerProps) {
  if (loading) {
    return (
      <div className="p-4 rounded-lg border border-border bg-muted/30 text-xs text-muted-foreground flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
        <span>Checking your release details before submission...</span>
      </div>
    );
  }

  if (!report) {
    return null;
  }

  const allValid = report.valid && report.errors.length === 0;

  return (
    <div
      className={`p-4 rounded-xl border text-xs space-y-3 ${
        allValid
          ? "border-foreground/30 bg-muted/40"
          : "border-destructive/40 bg-destructive/10"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-sm">
          {allValid ? (
            <>
              <CheckCircle2 className="h-4 w-4 text-foreground shrink-0" />
              <span className="text-foreground">
                Ready for Distribution — All Required Details Passed
              </span>
            </>
          ) : (
            <>
              <AlertCircle className="h-4 w-4 text-destructive shrink-0" />
              <span className="text-destructive">
                {report.errors.length} {report.errors.length === 1 ? "issue needs" : "issues need"} fixing before submission
              </span>
            </>
          )}
        </div>
      </div>

      {report.errors.length > 0 && (
        <ul className="space-y-1.5">
          {report.errors.map((err, idx) => (
            <li
              key={`${err.field}-${idx}`}
              className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-background/80 border border-destructive/20"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
                <p className="font-medium text-foreground">
                  {formatFriendlyValidationMessage(err.message)}
                </p>
              </div>
              {onJumpToField && (
                <button
                  type="button"
                  onClick={() => onJumpToField(err.field)}
                  className="text-[11px] font-semibold text-primary hover:underline shrink-0"
                >
                  Fix
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {report.warnings.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-semibold text-foreground flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" />
            Helpful suggestions ({report.warnings.length})
          </p>
          <ul className="space-y-1">
            {report.warnings.map((warn, idx) => (
              <li
                key={`${warn.field}-w-${idx}`}
                className="p-2 rounded-lg bg-muted/50 border border-border text-foreground"
              >
                {formatFriendlyValidationMessage(warn.message)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
