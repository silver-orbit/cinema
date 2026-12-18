export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const SUCCESS_STATUSES = [200, 201, 202, 204] as const;
export type SuccessStatus = (typeof SUCCESS_STATUSES)[number];

/** Error statuses the OpenAPI spec has a description for. */
export const DOCUMENTED_ERROR_STATUSES = [
  400, 401, 403, 404, 409, 413, 422, 429, 500, 502, 503, 504,
] as const;
export type DocumentedErrorStatus = (typeof DOCUMENTED_ERROR_STATUSES)[number];

/** 400, 413, 429 and 500 are added automatically; 401 and 403 too when `access` implies them. */
export type RouteErrorStatus = Exclude<DocumentedErrorStatus, 400 | 413 | 429 | 500>;
