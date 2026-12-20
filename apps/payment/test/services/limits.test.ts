import { GatewayError } from '@/services/payments.ports';
import { FakeGateway } from '../fakes/gateway';
import { ProviderOrderCodeCollisionException } from '@/payments.errors';
import { PaymentsService } from '@/services/payments.service';
import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { expect, it, vi } from 'vitest';

import { createFakePaymentsRepository } from '../fakes/payments.repository';

const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' }, 'payment');
const input = {
  orderId: randomUUID(),
  amount: 100,
  expiresAt: new Date(Date.now() + 600000).toISOString(),
};
function setup() {
  const repository = createFakePaymentsRepository();
  const gateway = new FakeGateway();
  const service = new PaymentsService(repository, gateway, logger);
  return { repository, gateway, service };
}
it('tries exactly five references on collisions without calling the provider', async () => {
  const { repository, gateway, service } = setup();
  const reserve = vi
    .spyOn(repository, 'createOrFindActive')
    .mockRejectedValue(new ProviderOrderCodeCollisionException());
  const create = vi.spyOn(gateway, 'createLink');
  await expect(service.createCheckout(input)).rejects.toThrow('Unable to allocate');
  expect(reserve).toHaveBeenCalledTimes(5);
  expect(create).not.toHaveBeenCalled();
});

it('recovers a lost attach only up to the existing depth boundary', async () => {
  const { repository, service } = setup();
  const read = vi.spyOn(repository, 'findById').mockImplementation(async (id) => ({
    ...repository.payments.find((row) => row.id === id)!,
    status: 'failed',
  }));
  const attach = vi.spyOn(repository, 'attachProviderLink').mockResolvedValue(null);
  vi.spyOn(repository, 'findActiveByOrderId').mockImplementation(async () => {
    for (const p of repository.payments) p.status = 'failed';
    return null;
  });
  await expect(service.createCheckout(input)).rejects.toThrow('Unable to settle');
  expect(attach).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(2);
});

it('looks up a duplicate with the original reference and persists the winner once', async () => {
  const { repository, gateway, service } = setup();
  const create = gateway.createLink.bind(gateway);
  vi.spyOn(gateway, 'createLink').mockImplementationOnce(async (fields) => {
    await create(fields);
    return create(fields);
  });
  const find = vi.spyOn(gateway, 'findLink');
  const attach = vi.spyOn(repository, 'attachProviderLink');
  expect(await service.createCheckout(input)).toMatchObject({ status: 'pending' });
  expect(find).toHaveBeenCalledExactlyOnceWith(repository.payments[0]?.providerOrderCode);
  expect(attach).toHaveBeenCalledOnce();
});

it('does not contact the provider for a legacy active row without a code', async () => {
  const { repository, gateway, service } = setup();
  await service.createCheckout(input);
  Object.assign(repository.payments[0]!, {
    providerOrderCode: null,
    providerRef: null,
    checkoutUrl: null,
  });
  const find = vi.spyOn(gateway, 'findLink');
  const create = vi.spyOn(gateway, 'createLink');
  await expect(service.createCheckout(input)).rejects.toThrow('missing provider order code');
  expect(find).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

it('does not start another attempt when a duplicate cannot be verified', async () => {
  const { repository, gateway, service } = setup();
  const create = vi
    .spyOn(gateway, 'createLink')
    .mockRejectedValue(new GatewayError('duplicate', 'duplicate'));
  const lookup = vi.spyOn(gateway, 'findLink');
  await expect(service.createCheckout(input)).rejects.toThrow('Payment provider unavailable');
  expect(create).toHaveBeenCalledOnce();
  expect(lookup).toHaveBeenCalledExactlyOnceWith(repository.payments[0]!.providerOrderCode);
  expect(repository.payments).toHaveLength(1);
  expect(repository.payments[0]).toMatchObject({ status: 'pending', providerRef: null });
});
