import { scopeToCinema, type AuthContext } from '@/common/auth';
import type { AttendanceService } from '../services/attendance.service';
import { toAttendancePageResponse, type ListAttendanceQuery } from './attendance.dto';

export class AdminAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  async list(showtimeId: string, query: ListAttendanceQuery, auth: AuthContext) {
    const cinemaId = scopeToCinema(auth) ?? null;
    return toAttendancePageResponse(await this.attendance.list(showtimeId, cinemaId, query));
  }
}
