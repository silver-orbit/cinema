import { createTicketsModule } from '@/modules/tickets';
import { createDeliveryModule, type DeliveryMailer } from '@/modules/delivery';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import { createOrderExpirationJob } from '@/jobs/order-expiration.job';
import {
  createAiModule,
  RedisChatQuota,
  type ChatConversations,
  type ChatQuota,
  type ChatStreams,
} from '@/modules/ai';
import { createAuditLogsModule } from '@/modules/audit-logs';
import { createAuthModule, createAuthOtp, type AuthMailer, type AuthOtp } from '@/modules/auth';
import { createCinemasModule } from '@/modules/cinemas';
import { createConcessionsModule } from '@/modules/concessions';
import { createMoviesModule, TmdbClient } from '@/modules/movies';
import { AiClient, NotificationClient, PaymentClient } from '@/clients';
import {
  createOrdersModule,
  RedisBookingLookupSessions,
  type BookingLookupMailer,
  type BookingLookupSessions,
  type OrderPaymentHistory,
  type OrderPayments,
} from '@/modules/orders';
import { createPricingModule } from '@/modules/pricing';
import { createReconciliationsModule, type ReconciliationClient } from '@/modules/reconciliations';
import { createReportsModule } from '@/modules/reports';
import { createRefundsModule, type OrderTransferNotes } from '@/modules/refunds';
import { createShowtimesModule } from '@/modules/showtimes';
import { createUsersModule, type EmailChangeMailer } from '@/modules/users';
import type { RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { RedisClient } from '@repo/backend/redis';
import type { Logger } from 'pino';

export type ApiDependencies = {
  db: Db;
  accessTokens: AccessTokenService;
  otp: AuthOtp;
  mailer: AuthMailer & EmailChangeMailer & BookingLookupMailer;
  lookupSessions: BookingLookupSessions;
  http: { allowedOrigins: readonly string[]; rateLimitStore?: RateLimitStore };
  googleClientId?: string;
  tmdb: TmdbClient;
  payments: OrderPayments & OrderPaymentHistory & OrderTransferNotes & ReconciliationClient;
  chats: ChatStreams & ChatConversations;
  chatQuota: ChatQuota;
};

export function composeApi({
  db,
  accessTokens,
  otp,
  mailer,
  http,
  googleClientId,
  tmdb,
  payments,
  chats,
  chatQuota,
  lookupSessions,
}: ApiDependencies) {
  const auditLogs = createAuditLogsModule(db);
  const auth = createAuthModule(db, otp);
  const users = createUsersModule(db);
  const cinemas = createCinemasModule(db);
  const concessions = createConcessionsModule(db);
  const movies = createMoviesModule(db);
  const showtimes = createShowtimesModule(db);
  const pricing = createPricingModule(db);
  const orders = createOrdersModule(db);

  const auditModule = auditLogs.wire({ actors: users.actors });
  const audit = auditModule.writer;
  const authModule = auth.wire({
    users: users.accounts,
    scopes: users.scopes,
    accessTokens,
    mailer,
    googleClientId,
    ...http,
  });
  const usersModule = users.wire({
    cinemas: cinemas.assignments,
    signInMethods: auth.signInMethods,
    sessions: authModule.sessions,
    passwords: authModule.passwords,
    auditLogs: audit,
    otp,
    mailer,
  });
  const moviesModule = movies.wire({
    showtimeUsage: showtimes.usage,
    audit,
    tmdb,
    rateLimitStore: http.rateLimitStore,
  });
  const concessionsModule = concessions.wire({ cinemas: cinemas.offerings, audit });
  const catalog = { venues: cinemas.catalogVenues, films: movies.catalogFilms };
  const schedule = { rooms: cinemas.scheduleRooms, versions: movies.versions };
  const cinemasModule = cinemas.wire({
    showtimeUsage: showtimes.usage,
    employees: users.employees,
    versions: movies.versions,
    audit,
    screenings: showtimes.publicScreenings(catalog),
    claims: orders.seatClaims,
    pricing: pricing.seatCoverage,
    concessions: concessionsModule.catalog,
  });
  const showtimesModule = showtimes.wire({
    schedule: {
      ...schedule,
      pricing: pricing.schedule,
      labels: { ...catalog, layoutVersions: cinemas.layoutVersions },
      audit,
    },
    catalog,
    bookings: orders.bookings,
    seats: cinemasModule.seats,
  });
  const pricingModule = pricing.wire({
    references: cinemas.priceReferences,
    screenings: showtimes.onSaleScreenings(schedule),
    audit,
  });
  const delivery = createDeliveryModule(db);
  const refunds = createRefundsModule(db, delivery.requests);
  const tickets = createTicketsModule(db, orders.ticketHolders);
  const ticketsModule = tickets.wire({
    screenings: showtimes.screenings,
    staff: users.staffNames,
    rateLimitStore: http.rateLimitStore,
  });
  const ordersModule = orders.wire({
    tickets: tickets.issuance,
    delivery: delivery.requests,
    refunds: refunds.latePayments,
    orderRefunds: refunds.orderRefunds,
    staff: users.staffNames,
    catalog: {
      screenings: showtimes.screenings,
      venues: cinemas.orderVenues,
      products: concessions.products,
      films: movies.catalogFilms,
      versions: movies.versions,
      pricing: pricing.orderPricing,
    },
    ...http,
    payments,
    paymentHistory: payments,
    screenings: showtimes.expiration,
    lookup: {
      // Auth's OTP store under its own purpose, apart from account codes.
      otp: {
        ttlMinutes: otp.ttlMinutes,
        issue: (subject, bookingCode) =>
          otp.issueCode({ subject, purpose: 'booking_lookup', target: bookingCode }),
        holdCooldown: (subject) => otp.holdCooldown({ subject, purpose: 'booking_lookup' }),
        verify: (subject, code) =>
          // One answer for wrong, expired and discarded codes: no hint that the email has orders.
          otp.verifyCode({ subject, purpose: 'booking_lookup', code, uniformErrors: true }),
      },
      mailer,
      sessions: lookupSessions,
    },
  });
  const refundsModule = refunds.wire({
    orders: ordersModule.cancellations,
    access: ordersModule.access,
    refundedOrders: orders.refundedOrders,
    staff: users.staffNames,
    transferNotes: payments,
    audit,
    ...http,
  });
  const reconciliationsModule = createReconciliationsModule(db).wire({
    client: payments,
    orders: orders.reconciledOrders,
    staff: users.staffNames,
    audit,
  });
  const aiModule = createAiModule({ chats, conversations: chats, quota: chatQuota });
  const reportsModule = createReportsModule(db);
  const routeGroups = [
    cinemasModule,
    concessionsModule,
    moviesModule,
    showtimesModule,
    ordersModule,
    refundsModule,
    reconciliationsModule,
    ticketsModule,
    pricingModule,
    reportsModule,
    usersModule,
    authModule,
    auditModule,
    aiModule,
  ].flatMap((module) => module.routes);
  checkRouteGroups(routeGroups);
  return {
    routeGroups,
    catalogMovies: moviesModule.catalogMovies,
    authenticate: createAuthenticate(accessTokens),
    checkAccess: authModule.checkAccess,
    expiration: ordersModule.expiration,
    ticketDelivery: (client: DeliveryMailer) =>
      delivery.wire({
        tickets: ordersModule.ticketReader,
        refundOrders: orders.refundMailOrders,
        refunds: refunds.mailState,
        mailer: client,
      }).ticketDelivery,
  };
}

export function createAppModule(
  config: ConfigService,
  db: Db,
  redis: RedisClient,
  logger: Logger,
  rateLimitStore?: RateLimitStore,
) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  const otp = createAuthOtp(redis, config.auth.otp);
  const notification = new NotificationClient(config.notification, logger);
  const payments = new PaymentClient(config.payment);
  const { expiration, ticketDelivery, ...http } = composeApi({
    db,
    accessTokens,
    otp,
    mailer: notification,
    payments,
    chats: new AiClient(config.ai),
    chatQuota: new RedisChatQuota(redis, config.ai.dailyLimits),
    lookupSessions: new RedisBookingLookupSessions(redis),
    http: {
      allowedOrigins: config.app.corsOrigins,
      rateLimitStore,
    },
    googleClientId: config.auth.google.clientId,
    tmdb: new TmdbClient(config.tmdb),
  });
  const worker = ticketDelivery(notification);
  return {
    ...http,
    rateLimitStore,
    jobs: [
      createOrderExpirationJob(expiration, config.app.expiration, logger),
      { name: 'deliver-tickets', intervalMs: 2000, run: () => worker.runBatch() },
    ],
  };
}
