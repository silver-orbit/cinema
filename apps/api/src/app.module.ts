import {
  createOrdersModule,
  OrderClaimsReader,
  OrderSeatClaimsReader,
  type OrderPayments,
} from '@/modules/orders';
import { ServiceUnavailableException, type RateLimitStore } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { RedisClient } from '@repo/backend/redis';
import type { Logger } from 'pino';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { checkRouteGroups } from '@/common/http';
import type { ConfigService } from '@/config';
import { createAuditLogsModule } from '@/modules/audit-logs';
import {
  createAuthModule,
  createCheckAccess,
  OtpService,
  RedisOtpStore,
  SignInMethodsReader,
  type AuthMailer,
  type AuthModuleOptions,
  type AuthOtp,
} from '@/modules/auth';
import {
  CinemasRepository,
  OrderVenuesReader,
  createCinemasModule,
  createLayoutModule,
  createRoomsModule,
  createSeatTypesModule,
  createSeatsModule,
  CatalogVenuesReader,
  PriceListReferencesReader,
  ScheduleRoomsReader,
} from '@/modules/cinemas';
import { createConcessionsModule, OrderProductsReader } from '@/modules/concessions';
import {
  CatalogFilmsReader,
  createMoviesModule,
  ScheduleVersionsReader,
  TmdbClient,
} from '@/modules/movies';
import { NotificationClient } from '@/modules/notification';
import { PaymentClient } from '@/modules/payment';
import { createPricingModule, SchedulePricingReader } from '@/modules/pricing';
import {
  createShowtimesModule,
  OnSaleScreeningsReader,
  PublicScreeningReader,
  ShowtimeUsageReader,
} from '@/modules/showtimes';
import {
  AccessScopesReader,
  AuditActorsReader,
  CinemaEmployeesReader,
  createUsersModule,
  type EmailChangeMailer,
  type EmailChangeOtp,
  UsersRepository,
} from '@/modules/users';

export type RouteGroupsDeps = {
  db: Db;
  accessTokens: AccessTokenService;
  otp: AuthOtp & EmailChangeOtp;
  mailer: AuthMailer & EmailChangeMailer;
  authOptions: Omit<AuthModuleOptions, 'otp' | 'mailer'>;
  tmdb: TmdbClient;
  payments?: OrderPayments;
};

const unavailablePayments: OrderPayments = {
  createLink: async () => {
    throw new ServiceUnavailableException();
  },
};

export function createRouteGroups({
  db,
  accessTokens,
  otp,
  mailer,
  authOptions,
  tmdb,
  payments = unavailablePayments,
}: RouteGroupsDeps) {
  // The readers need only the database, so creating them first avoids cycles between modules.
  const signInMethods = new SignInMethodsReader(db);
  const auditLogs = createAuditLogsModule(db, new AuditActorsReader(db));
  const auth = createAuthModule(db, new UsersRepository(db), accessTokens, {
    ...authOptions,
    otp,
    mailer,
  });
  const cinemas = new CinemasRepository(db);
  const showtimeUsage = new ShowtimeUsageReader(db);
  const cinemasModule = createCinemasModule(
    db,
    cinemas,
    showtimeUsage,
    new CinemaEmployeesReader(db),
    auditLogs.auditLogs,
  );
  const layouts = createLayoutModule(db, cinemas, auditLogs.auditLogs);
  const versions = new ScheduleVersionsReader();
  const rooms = createRoomsModule(db, cinemas, showtimeUsage, versions, auditLogs.auditLogs);
  const seatTypes = createSeatTypesModule(db, auditLogs.auditLogs);
  const concessions = createConcessionsModule(db, cinemas, auditLogs.auditLogs);
  const movies = createMoviesModule(db, showtimeUsage, auditLogs.auditLogs, {
    tmdb,
    rateLimitStore: authOptions.rateLimitStore,
  });
  const scheduleRooms = new ScheduleRoomsReader();
  const catalogVenues = new CatalogVenuesReader();
  const catalogFilms = new CatalogFilmsReader();
  const quotes = new SchedulePricingReader();
  const seats = createSeatsModule(
    db,
    new PublicScreeningReader(catalogVenues, catalogFilms),
    showtimeUsage,
    new OrderSeatClaimsReader(),
    quotes,
    auditLogs.auditLogs,
  );
  const showtimes = createShowtimesModule(
    db,
    {
      rooms: scheduleRooms,
      versions,
      pricing: quotes,
      labels: {
        venues: (db, ids) => catalogVenues.venues(db, ids),
        films: (db, ids) => catalogFilms.films(db, ids),
        layoutVersions: (db, ids) => scheduleRooms.layoutVersions(db, ids),
      },
      audit: auditLogs.auditLogs,
    },
    {
      venues: catalogVenues,
      films: catalogFilms,
    },
    new OrderClaimsReader(),
  );
  const pricing = createPricingModule(db, {
    references: new PriceListReferencesReader(),
    screenings: new OnSaleScreeningsReader(new ScheduleRoomsReader(), versions),
    audit: auditLogs.auditLogs,
  });
  const users = createUsersModule(db, {
    cinemas,
    signInMethods,
    sessions: auth.auth,
    passwords: auth.passwords,
    auditLogs: auditLogs.auditLogs,
    otp,
    mailer,
  });
  const orders = createOrdersModule(
    db,
    {
      screenings: showtimes.screenings,
      venues: new OrderVenuesReader(),
      products: new OrderProductsReader(),
      films: catalogFilms,
      versions,
      pricing: { quote: (trx, screening, seats) => quotes.quoteForOrder(trx, screening, seats) },
    },
    payments,
    authOptions.allowedOrigins,
    authOptions.rateLimitStore,
  );
  const routeGroups = [
    cinemasModule.routes,
    cinemasModule.catalogRoutes,
    ...rooms.routes,
    layouts.routes,
    layouts.versionRoutes,
    seats.catalogRoutes,
    seats.routes,
    seatTypes.routes,
    concessions.routes,
    concessions.cinemaRoutes,
    concessions.catalogRoutes,
    ...movies.routes,
    showtimes.routes,
    showtimes.cancelRoutes,
    showtimes.catalogPriceRoutes,
    showtimes.catalogRoutes,
    orders.routes,
    orders.createRoutes,
    orders.editRoutes,
    orders.paymentRoutes,
    pricing.routes,
    users.adminRoutes,
    users.meRoutes,
    auth.meRoutes,
    auth.routes,
    auditLogs.routes,
  ];
  checkRouteGroups(routeGroups);
  return routeGroups;
}

export function createAppModule(
  config: ConfigService,
  db: Db,
  redis: RedisClient,
  logger: Logger,
  rateLimitStore?: RateLimitStore,
) {
  const accessTokens = new AccessTokenService(config.auth.jwt);
  const otp = new OtpService(new RedisOtpStore(redis), config.auth.otp);
  const notification = new NotificationClient(config.notification, logger);
  const payments = new PaymentClient(config.payment);
  return {
    routeGroups: createRouteGroups({
      db,
      accessTokens,
      otp,
      mailer: notification,
      payments,
      authOptions: {
        allowedOrigins: config.app.corsOrigins,
        googleClientId: config.auth.google.clientId,
        rateLimitStore,
      },
      tmdb: new TmdbClient(config.tmdb),
    }),
    authenticate: createAuthenticate(accessTokens),
    checkAccess: createCheckAccess(db, new AccessScopesReader(db)),
  };
}
