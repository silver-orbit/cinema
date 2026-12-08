import { describe, expect, it } from 'vitest';
import { escapeHtml, renderEmailTemplate } from '@/mail';
import type { EmailTemplate } from '@/modules/emails/model/emails.model';

describe('renderEmailTemplate', () => {
  it.each<{ template: EmailTemplate; expectedSubject: string; expectedPhrase: string }>([
    {
      template: 'email-verification',
      expectedSubject: 'Verify your Cinema email address',
      expectedPhrase: 'activate your Cinema account',
    },
    {
      template: 'password-reset',
      expectedSubject: 'Reset your Cinema password',
      expectedPhrase: 'reset the password',
    },
    {
      template: 'email-change',
      expectedSubject: 'Confirm your new Cinema email address',
      expectedPhrase: 'confirm changing your Cinema account',
    },
  ])(
    'renders subject, HTML layout, and plain text for $template',
    ({ template, expectedSubject, expectedPhrase }) => {
      const rendered = renderEmailTemplate(
        template,
        { fullName: 'Nguyen Van A', code: '482910', expiresInMinutes: 10 },
        'user@cinema.local',
      );

      expect(rendered.subject).toBe(expectedSubject);
      expect(rendered.html).toContain('<!DOCTYPE html>');
      expect(rendered.html).toContain('Cinema');
      expect(rendered.html).toContain('Hi Nguyen Van A,');
      expect(rendered.html).toContain('482910');
      expect(rendered.html).toContain('10 minutes');
      expect(rendered.html).toContain(expectedPhrase);
      expect(rendered.html).toContain('Sent to user@cinema.local');

      expect(rendered.text).toContain('Hi Nguyen Van A,');
      expect(rendered.text).toContain('Verification code: 482910');
      expect(rendered.text).toContain('This code expires in 10 minutes.');
      expect(rendered.text).toContain(expectedPhrase);
      expect(rendered.text).toContain('Sent to user@cinema.local');
    },
  );

  it('uses singular minute wording when expiresInMinutes is 1', () => {
    const rendered = renderEmailTemplate('email-verification', {
      fullName: 'An',
      code: '123456',
      expiresInMinutes: 1,
    });

    expect(rendered.html).toContain('<strong>1 minute</strong>');
    expect(rendered.text).toContain('This code expires in 1 minute.');
  });

  it('escapes HTML tags and quotes in fullName, recipient email, and code', () => {
    const maliciousName = '<script>alert("xss")</script> & \'Admin\'';
    const maliciousRecipient = '"attacker"<svg/onload=alert(1)>@cinema.local';

    const rendered = renderEmailTemplate(
      'password-reset',
      { fullName: maliciousName, code: '<123456>', expiresInMinutes: 10 },
      maliciousRecipient,
    );

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<svg');
    expect(rendered.html).toContain(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;Admin&#39;',
    );
    expect(rendered.html).toContain('&lt;123456&gt;');
    expect(rendered.html).toContain('&quot;attacker&quot;&lt;svg/onload=alert(1)&gt;@cinema.local');
    // Plain text preserves readable characters without HTML entity encoding.
    expect(rendered.text).toContain(`Hi ${maliciousName},`);
  });

  it('escapes special HTML characters directly via escapeHtml', () => {
    expect(escapeHtml(`& < > " '`)).toBe('&amp; &lt; &gt; &quot; &#39;');
  });
});
