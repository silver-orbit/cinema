import type { RefundOrderMail, RefundOrderMailReader } from '@/modules/delivery';
import type { Knex } from 'knex';

type Row = {
  contactEmail: string;
  bookingCode: string;
  movieTitle: string;
  cinemaName: string;
  roomName: string;
  startAt: Date;
};

/** Implements the Delivery port over `orders` for refund status emails, regardless of order status. */
export class OrderMailReader implements RefundOrderMailReader {
  async forRefundMail(
    trx: Knex.Transaction,
    orderId: string,
  ): Promise<RefundOrderMail | undefined> {
    const row = await trx('orders')
      .where({ id: orderId })
      .first<Row | undefined>(
        'contact_email as contactEmail',
        'booking_code as bookingCode',
        'movie_title as movieTitle',
        'cinema_name as cinemaName',
        'room_name as roomName',
        'start_at as startAt',
      );
    if (!row) return;
    return {
      to: row.contactEmail,
      bookingCode: row.bookingCode,
      screening: {
        movieTitle: row.movieTitle,
        cinemaName: row.cinemaName,
        roomName: row.roomName,
        startsAt: row.startAt.toISOString(),
      },
    };
  }
}
