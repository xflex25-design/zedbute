import crypto from "node:crypto";
import { getNeonSql, isValidUuid } from "../neon";

export type NotificationType =
  | "release_status"
  | "payment_confirmation"
  | "once_submission"
  | "general";

export interface NotificationRecord {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: NotificationType;
  is_read: boolean;
  created_at: string;
  metadata?: Record<string, unknown>;
}

const inMemoryNotifications: NotificationRecord[] = [];

export async function sendNotification(params: {
  userId: string;
  title: string;
  message: string;
  type?: NotificationType;
  metadata?: Record<string, unknown>;
}): Promise<NotificationRecord> {
  const notifType: NotificationType = params.type || "general";
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  const record: NotificationRecord = {
    id,
    user_id: params.userId,
    title: params.title.trim(),
    message: params.message.trim(),
    type: notifType,
    is_read: false,
    created_at: now,
    metadata: params.metadata,
  };

  inMemoryNotifications.unshift(record);
  if (inMemoryNotifications.length > 500) {
    inMemoryNotifications.pop();
  }

  const sql = getNeonSql();
  if (sql && isValidUuid(record.user_id)) {
    try {
      await sql`
        INSERT INTO public.notifications (
          id,
          user_id,
          title,
          message,
          type,
          metadata,
          is_read,
          created_at
        ) VALUES (
          ${record.id}::uuid,
          ${record.user_id}::uuid,
          ${record.title},
          ${record.message},
          ${record.type},
          ${JSON.stringify(record.metadata || {})}::jsonb,
          FALSE,
          ${record.created_at}
        )
      `;
    } catch (err) {
      console.warn("[Notifications] Failed inserting notification to Neon:", err);
    }
  }

  return record;
}

export async function notifyReleaseStatusChange(params: {
  userId: string;
  releaseId?: string;
  releaseTitle: string;
  status: string;
  reason?: string;
  storeNames?: string[];
}): Promise<NotificationRecord> {
  const { userId, releaseId, releaseTitle, status, reason, storeNames } = params;
  const normalized = (status || "").toLowerCase();

  let title = `Release Status Updated: ${releaseTitle}`;
  let message = `The status of "${releaseTitle}" has changed to ${status}.`;

  switch (normalized) {
    case "approved":
      title = `Release Approved: ${releaseTitle}`;
      message = `Great news! "${releaseTitle}" has been approved by the distribution review team and is queued for global store delivery.`;
      break;
    case "rejected":
    case "failed":
      title = `Action Required: "${releaseTitle}" Needs Attention`;
      message = reason
        ? `Your release "${releaseTitle}" was rejected: ${reason}. Please update your metadata or audio in your dashboard.`
        : `Your release "${releaseTitle}" was rejected during ingestion. Please check metadata and quality requirements in your dashboard.`;
      break;
    case "live":
    case "distributed":
    case "delivered":
      title = `Live on Stores: ${releaseTitle}`;
      message = storeNames && storeNames.length > 0
        ? `"${releaseTitle}" is now live and streaming on ${storeNames.join(", ")} and 150+ stores worldwide!`
        : `"${releaseTitle}" is now live and streaming on Spotify, Apple Music, TikTok, Boomplay, and 150+ stores worldwide!`;
      break;
    case "under_review":
    case "in_review":
      title = `In Review: ${releaseTitle}`;
      message = `"${releaseTitle}" is currently undergoing audio fingerprinting and metadata review by our distribution team.`;
      break;
    case "processing":
    case "queued":
      title = `Processing: ${releaseTitle}`;
      message = `"${releaseTitle}" is being processed and packaged for DSP distribution.`;
      break;
  }

  return sendNotification({
    userId,
    title,
    message,
    type: "release_status",
    metadata: {
      releaseId,
      release_id: releaseId,
      release_title: releaseTitle,
      status: normalized,
      reason,
      storeNames,
    },
  });
}

export async function notifyPaymentConfirmation(params: {
  userId: string;
  transactionId: string;
  paymentType: string;
  amountZmw: number;
  amountUsd?: number;
  releaseTitle?: string;
  plan?: string;
}): Promise<NotificationRecord> {
  const { userId, transactionId, paymentType, amountZmw, amountUsd, releaseTitle, plan } = params;
  const usdText = amountUsd ? ` (~$${amountUsd.toFixed(2)} USD)` : "";

  let title = `Payment Confirmed: K${amountZmw} Received`;
  let message = `Payment of K${amountZmw}${usdText} was successfully confirmed (Tx: ${transactionId}).`;

  if (paymentType === "release" || paymentType === "ep" || paymentType === "album" || paymentType === "single") {
    const item = releaseTitle ? `for "${releaseTitle}"` : "for your music release";
    title = `Payment Confirmed: ${releaseTitle || "Music Release"}`;
    message = `Payment of K${amountZmw}${usdText} ${item} was successfully confirmed (Tx: ${transactionId}). Your release is now submitted for distribution review.`;
  } else if (paymentType === "promotion") {
    title = `Promotion Payment Confirmed: K${amountZmw}`;
    message = `Payment of K${amountZmw}${usdText} for your release promotion was successfully confirmed (Tx: ${transactionId}). Your 7-day featured campaign has been activated.`;
  } else if (paymentType === "premium") {
    title = `Premium Subscription Confirmed: K${amountZmw}`;
    message = `Payment of K${amountZmw}${usdText} for your ${plan || "Premium"} plan was successfully confirmed (Tx: ${transactionId}). Premium distribution features are now being unlocked.`;
  }

  return sendNotification({
    userId,
    title,
    message,
    type: "payment_confirmation",
    metadata: {
      transactionId,
      transaction_id: transactionId,
      payment_type: paymentType,
      amount: amountZmw,
      amount_zmw: amountZmw,
      amount_usd: amountUsd,
      release_title: releaseTitle,
      plan,
    },
  });
}

export async function notifyOnceSubmission(params: {
  userId: string;
  releaseTitle: string;
  onceReleaseId: string;
}): Promise<NotificationRecord> {
  const { userId, releaseTitle, onceReleaseId } = params;

  return sendNotification({
    userId,
    title: `Submission Queued: ${releaseTitle}`,
    message: `"${releaseTitle}" has been submitted to the ZedBute distribution network (Submission ID: ${onceReleaseId}). We will notify you once review is complete.`,
    type: "once_submission",
    metadata: {
      once_release_id: onceReleaseId,
      release_title: releaseTitle,
    },
  });
}

export async function getUserNotifications(userId: string): Promise<NotificationRecord[]> {
  const sql = getNeonSql();
  if (sql && isValidUuid(userId)) {
    try {
      const rows = await sql`
        SELECT id, user_id, title, message, type, is_read, created_at, metadata
        FROM public.notifications
        WHERE user_id = ${userId}::uuid
        ORDER BY created_at DESC
        LIMIT 50
      `;
      if (rows.length > 0) {
        return rows as NotificationRecord[];
      }
    } catch (err) {
      console.warn("[Notifications] Failed reading notifications from Neon:", err);
    }
  }

  return inMemoryNotifications.filter((n) => n.user_id === userId);
}

export async function markNotificationRead(
  notificationId: string,
  userId: string
): Promise<boolean> {
  const match = inMemoryNotifications.find((n) => n.id === notificationId && n.user_id === userId);
  if (match) {
    match.is_read = true;
  }

  const sql = getNeonSql();
  if (sql && isValidUuid(notificationId) && isValidUuid(userId)) {
    try {
      await sql`
        UPDATE public.notifications
        SET is_read = TRUE
        WHERE id = ${notificationId}::uuid
          AND user_id = ${userId}::uuid
      `;
      return true;
    } catch (err) {
      console.warn("[Notifications] Failed updating notification read status:", err);
      return false;
    }
  }

  return true;
}

export async function markAllNotificationsRead(userId: string): Promise<boolean> {
  for (const n of inMemoryNotifications) {
    if (n.user_id === userId) {
      n.is_read = true;
    }
  }

  const sql = getNeonSql();
  if (sql && isValidUuid(userId)) {
    try {
      await sql`
        UPDATE public.notifications
        SET is_read = TRUE
        WHERE user_id = ${userId}::uuid
      `;
      return true;
    } catch (err) {
      console.warn("[Notifications] Failed marking all notifications as read:", err);
      return false;
    }
  }

  return true;
}
