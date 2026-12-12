export interface EmailMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}

export interface SentEmail {
  providerMessageId: string;
}

/** Every provider only needs this; the factory is the single swap point. */
export interface EmailProvider {
  send(message: EmailMessage): Promise<SentEmail>;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface InviteEmailJob {
  type: 'invite';
  emailLogId: string;
  inviteId: string;
  to: string;
  token: string;
  invitedByName: string;
  expiresAt: number;
}

/** Consumed from T062; the registry has no renderer for it yet. */
export interface CriticalDigestEmailJob {
  type: 'critical_digest';
  emailLogId: string;
  userId: string;
  to: string;
  notificationIds: string[];
}

export type EmailJob = InviteEmailJob | CriticalDigestEmailJob;

export type InviteEmailJobInput = Omit<InviteEmailJob, 'emailLogId'>;
export type CriticalDigestEmailJobInput = Omit<CriticalDigestEmailJob, 'emailLogId'>;
export type EmailJobInput = InviteEmailJobInput | CriticalDigestEmailJobInput;
