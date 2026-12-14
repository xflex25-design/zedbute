export interface StatusChangeToastPayload {
  title: string;
  description: string;
  variant?: "default" | "destructive";
}

export function normalizeReleaseStatus(status?: string | null): string {
  return (status || "").trim().toLowerCase();
}

export function formatReleaseStatusLabel(status?: string | null): string {
  switch (normalizeReleaseStatus(status)) {
    case "live":
      return "Live";
    case "distributed":
      return "Distributed";
    case "delivered":
      return "Delivered";
    case "approved":
      return "Approved";
    case "under_review":
    case "in_review":
      return "In Review";
    case "processing":
      return "Processing";
    case "queued":
      return "Queued";
    case "unpaid":
      return "Unpaid";
    case "pending":
    case "pending_submission":
      return "Pending";
    case "rejected":
      return "Rejected";
    case "failed":
      return "Failed";
    case "taken_down":
      return "Taken Down";
    case "draft":
      return "Draft";
    default:
      return status ? status.replace(/_/g, " ") : "Unknown";
  }
}

export function buildStatusChangeToast(params: {
  title: string;
  previousStatus?: string | null;
  newStatus: string;
  reason?: string | null;
}): StatusChangeToastPayload {
  const normalizedNew = normalizeReleaseStatus(params.newStatus);
  const newLabel = formatReleaseStatusLabel(normalizedNew);
  const releaseTitle = params.title || "Untitled Release";

  if (["rejected", "failed", "taken_down"].includes(normalizedNew)) {
    return {
      variant: "destructive",
      title: `Action Required: ${releaseTitle}`,
      description: params.reason
        ? `"${releaseTitle}" status changed to ${newLabel}: ${params.reason}`
        : `"${releaseTitle}" status changed to ${newLabel}. Check details in your dashboard.`,
    };
  }

  if (normalizedNew === "approved") {
    return {
      variant: "default",
      title: "Release Approved",
      description: `"${releaseTitle}" has been approved and queued for store delivery.`,
    };
  }

  if (["live", "distributed", "delivered"].includes(normalizedNew)) {
    return {
      variant: "default",
      title: `Release ${newLabel}`,
      description: `"${releaseTitle}" is now ${newLabel.toLowerCase()} on streaming platforms.`,
    };
  }

  const prevNorm = normalizeReleaseStatus(params.previousStatus);
  const prevLabel = prevNorm ? formatReleaseStatusLabel(prevNorm) : "";

  return {
    variant: "default",
    title: "Release Status Updated",
    description:
      prevLabel && prevNorm !== normalizedNew
        ? `"${releaseTitle}" moved from ${prevLabel} to ${newLabel}.`
        : `"${releaseTitle}" is now ${newLabel}.`,
  };
}

export interface TrackedReleaseSnapshot {
  canonicalId: string;
  title: string;
  status: string;
  reason?: string | null;
}

export class ReleaseStatusTrackerState {
  initialized = false;
  notificationsInitialized = false;
  statuses = new Map<string, string>();
  toastedTransitions = new Set<string>();
  seenNotificationIds = new Set<string>();

  /**
   * Synchronizes a batch of release snapshots.
   * On first run, seeds state silently without emitting toasts.
   * On subsequent runs, returns toast payloads for any status transitions not yet toasted.
   */
  syncReleases(snapshots: TrackedReleaseSnapshot[]): StatusChangeToastPayload[] {
    const toasts: StatusChangeToastPayload[] = [];

    for (const item of snapshots) {
      const normalized = normalizeReleaseStatus(item.status);
      if (!normalized) continue;

      const prev = this.statuses.get(item.canonicalId);
      if (!this.initialized) {
        this.statuses.set(item.canonicalId, normalized);
        continue;
      }

      if (prev && prev !== normalized) {
        const transitionKey = `${item.canonicalId}:${normalized}`;
        if (!this.toastedTransitions.has(transitionKey)) {
          this.toastedTransitions.add(transitionKey);
          toasts.push(
            buildStatusChangeToast({
              title: item.title,
              previousStatus: prev,
              newStatus: normalized,
              reason: item.reason,
            })
          );
        }
      }

      this.statuses.set(item.canonicalId, normalized);
    }

    if (!this.initialized) {
      this.initialized = true;
    }

    return toasts;
  }

  /**
   * Evaluates a realtime update event for a single release row.
   */
  handleRealtimeReleaseUpdate(params: {
    canonicalId: string;
    title: string;
    newStatus?: string | null;
    oldStatus?: string | null;
    reason?: string | null;
  }): StatusChangeToastPayload | null {
    const nextNorm = normalizeReleaseStatus(params.newStatus);
    if (!nextNorm) return null;

    const prevNorm =
      normalizeReleaseStatus(params.oldStatus) || this.statuses.get(params.canonicalId) || "";

    this.statuses.set(params.canonicalId, nextNorm);

    if (!this.initialized) {
      return null;
    }

    if (prevNorm === nextNorm) {
      return null;
    }

    const transitionKey = `${params.canonicalId}:${nextNorm}`;
    if (this.toastedTransitions.has(transitionKey)) {
      return null;
    }

    this.toastedTransitions.add(transitionKey);
    return buildStatusChangeToast({
      title: params.title,
      previousStatus: prevNorm || undefined,
      newStatus: nextNorm,
      reason: params.reason,
    });
  }

  /**
   * Seeds existing notifications on initial load or evaluates newly arrived notifications.
   */
  syncNotifications(
    notifications: Array<{
      id: string;
      title?: string;
      message?: string;
      type?: string;
      metadata?: Record<string, unknown>;
    }>
  ): StatusChangeToastPayload[] {
    const toasts: StatusChangeToastPayload[] = [];
    const wasNotificationsInitialized = this.notificationsInitialized;

    for (const notif of notifications) {
      if (!notif?.id) continue;
      if (this.seenNotificationIds.has(notif.id)) continue;
      this.seenNotificationIds.add(notif.id);

      if (!wasNotificationsInitialized) continue;

      const isReleaseNotif =
        notif.type === "release_status" || notif.type === "once_submission";
      if (!isReleaseNotif) continue;

      const meta = (notif.metadata || {}) as Record<string, unknown>;
      const relId = String(meta.releaseId || meta.release_id || "");
      const status = normalizeReleaseStatus(
        typeof meta.status === "string" ? meta.status : ""
      );

      if (relId && status) {
        const transitionKey = `${relId}:${status}`;
        if (this.toastedTransitions.has(transitionKey)) {
          continue;
        }
        this.toastedTransitions.add(transitionKey);
        this.statuses.set(relId, status);
      }

      const lowerTitle = (notif.title || "").toLowerCase();
      const isDestructive =
        status === "rejected" ||
        status === "failed" ||
        status === "taken_down" ||
        lowerTitle.includes("rejected") ||
        lowerTitle.includes("action required");

      toasts.push({
        variant: isDestructive ? "destructive" : "default",
        title: notif.title || "Release Status Updated",
        description: notif.message || "Your release status changed in the background.",
      });
    }

    if (!this.notificationsInitialized) {
      this.notificationsInitialized = true;
    }

    return toasts;
  }
}
