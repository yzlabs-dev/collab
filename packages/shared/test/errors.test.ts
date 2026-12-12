import { describe, expect, it } from 'vitest';
import { AppError, AppErrorShape, ErrorCode, statusForErrorCode } from '../src/errors';

describe('AppError', () => {
  it('maps codes to HTTP statuses', () => {
    expect(statusForErrorCode('not_found')).toBe(404);
    expect(statusForErrorCode('validation_failed')).toBe(422);
    expect(statusForErrorCode('version_conflict')).toBe(409);
    expect(statusForErrorCode('last_admin')).toBe(409);
    expect(statusForErrorCode('invite_invalid')).toBe(400);
  });

  it('serializes to the API error envelope', () => {
    const error = new AppError('validation_failed', 'Invalid input', { email: 'invalid' });
    const shape = error.toShape();

    expect(error.status).toBe(422);
    expect(AppErrorShape.parse(shape)).toEqual(shape);
    expect(JSON.parse(JSON.stringify(error))).toEqual(shape);
  });

  it('omits details when not provided', () => {
    const shape = new AppError('not_found').toShape();
    expect(shape).toEqual({ error: { code: 'not_found', message: 'Not found' } });
    expect('details' in shape.error).toBe(false);
  });

  it('uses a safe default message for internal errors', () => {
    expect(new AppError('internal').message).toBe('Internal server error');
  });

  it('accepts conflict reasons as codes', () => {
    expect(ErrorCode.parse('email_in_use')).toBe('email_in_use');
    expect(ErrorCode.parse('folder_not_empty')).toBe('folder_not_empty');
  });
});
