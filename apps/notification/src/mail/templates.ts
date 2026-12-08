import type { EmailTemplate, EmailTemplateDataMap } from '@/modules/emails/model/emails.model';

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

type TemplateCopy = {
  subject: string;
  heading: string;
  intro: string;
  ignoreNote: string;
};

const TEMPLATE_COPY: Record<EmailTemplate, TemplateCopy> = {
  'email-verification': {
    subject: 'Verify your Cinema email address',
    heading: 'Verify your email address',
    intro:
      'Use the verification code below to confirm your email address and activate your Cinema account.',
    ignoreNote: 'If you did not create a Cinema account, you can safely ignore this email.',
  },
  'password-reset': {
    subject: 'Reset your Cinema password',
    heading: 'Reset your password',
    intro: 'Use the verification code below to reset the password for your Cinema account.',
    ignoreNote:
      'If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.',
  },
  'email-change': {
    subject: 'Confirm your new Cinema email address',
    heading: 'Confirm your new email address',
    intro:
      'Use the verification code below to confirm changing your Cinema account to this email address.',
    ignoreNote: 'If you did not request an email change, please secure your account immediately.',
  },
};

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

export function renderEmailTemplate<T extends EmailTemplate>(
  template: T,
  data: EmailTemplateDataMap[T],
  recipient?: string,
): RenderedEmail {
  const copy = TEMPLATE_COPY[template];
  const expiresLabel = formatMinutes(data.expiresInMinutes);

  const textLines = [
    'Cinema',
    '',
    copy.heading,
    '',
    `Hi ${data.fullName},`,
    '',
    copy.intro,
    '',
    `Verification code: ${data.code}`,
    `This code expires in ${expiresLabel}. Do not share it with anyone.`,
    '',
    copy.ignoreNote,
    ...(recipient ? ['', `Sent to ${recipient}`] : []),
  ];

  const html = renderHtmlLayout({
    heading: copy.heading,
    fullName: data.fullName,
    intro: copy.intro,
    code: data.code,
    expiresLabel,
    ignoreNote: copy.ignoreNote,
    recipient,
  });

  return {
    subject: copy.subject,
    text: textLines.join('\n'),
    html,
  };
}

function formatMinutes(minutes: number): string {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function renderHtmlLayout(params: {
  heading: string;
  fullName: string;
  intro: string;
  code: string;
  expiresLabel: string;
  ignoreNote: string;
  recipient?: string;
}): string {
  const safeHeading = escapeHtml(params.heading);
  const safeName = escapeHtml(params.fullName);
  const safeIntro = escapeHtml(params.intro);
  const safeCode = escapeHtml(params.code);
  const safeExpires = escapeHtml(params.expiresLabel);
  const safeIgnore = escapeHtml(params.ignoreNote);
  const recipientLine = params.recipient
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Sent to ${escapeHtml(params.recipient)}</p>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    '<tr><td style="padding:28px;">',
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">${safeHeading}</h1>`,
    `<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Hi ${safeName},</p>`,
    `<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">${safeIntro}</p>`,
    '<div style="margin:0 0 20px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;">',
    `<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.25em;color:#111827;">${safeCode}</span>`,
    '</div>',
    `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:#374151;">This code expires in <strong>${safeExpires}</strong>. Do not share it with anyone.</p>`,
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${safeIgnore}</p>`,
    '</td></tr>',
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Cinema automated notification</p>',
    recipientLine,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}
