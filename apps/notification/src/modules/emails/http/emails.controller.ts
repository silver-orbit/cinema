import type { SendEmailBody } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { EmailsService } from '../services/emails.service';
import { toSendEmailDto, type SendEmailResponse } from './emails.dto';

export class EmailsController {
  constructor(private readonly emails: EmailsService) {}

  async send(body: SendEmailBody): Promise<SendEmailResponse> {
    const result = await this.emails.send(body);
    return SuccessResponse.of(toSendEmailDto(result));
  }
}
