export class CloreAPIError extends Error {
  public readonly code: number | null;
  public readonly response: Record<string, unknown> | null;

  constructor(message: string, code: number | null = null, response: Record<string, unknown> | null = null) {
    super(message);
    this.name = 'CloreAPIError';
    this.code = code;
    this.response = response;
    Object.setPrototypeOf(this, CloreAPIError.prototype);
  }
}

export class DBError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 1, response);
    this.name = 'DBError';
    Object.setPrototypeOf(this, DBError.prototype);
  }
}

export class InvalidInputError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 2, response);
    this.name = 'InvalidInputError';
    Object.setPrototypeOf(this, InvalidInputError.prototype);
  }
}

export class AuthError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 3, response);
    this.name = 'AuthError';
    Object.setPrototypeOf(this, AuthError.prototype);
  }
}

export class InvalidEndpointError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 4, response);
    this.name = 'InvalidEndpointError';
    Object.setPrototypeOf(this, InvalidEndpointError.prototype);
  }
}

export class RateLimitError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 5, response);
    this.name = 'RateLimitError';
    Object.setPrototypeOf(this, RateLimitError.prototype);
  }
}

export class RetryableError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 5, response);
    this.name = 'RetryableError';
    Object.setPrototypeOf(this, RetryableError.prototype);
  }
}

export class FieldError extends CloreAPIError {
  constructor(message: string, response: Record<string, unknown> | null = null) {
    super(message, 6, response);
    this.name = 'FieldError';
    Object.setPrototypeOf(this, FieldError.prototype);
  }
}

const ERROR_MAP: Record<number, new (msg: string, res: Record<string, unknown> | null) => CloreAPIError> = {
  1: DBError,
  2: InvalidInputError,
  3: AuthError,
  4: InvalidEndpointError,
  5: RateLimitError,
  6: FieldError,
};

export function fromCode(code: number, message: string, response: Record<string, unknown> | null): CloreAPIError {
  const cls = ERROR_MAP[code];
  return cls ? new cls(message, response) : new CloreAPIError(message, code, response);
}