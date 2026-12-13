export type AuditActor = {
  id: string;
  email: string;
  fullName: string;
};

/** Who did the logged actions, owned by the users module. */
export interface AuditActors {
  /** Actors by user id; unknown ids are missing from the map. */
  byIds(userIds: string[]): Promise<Map<string, AuditActor>>;
}
