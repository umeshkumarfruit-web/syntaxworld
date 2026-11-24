import { ApiError } from '../common/api-error';

/** Ek id, ek mobile: doosre mobile par login hone se purana session is reason se band hota hai */
export const SESSION_REPLACED_REASON = 'new_device_login';

export const SESSION_REPLACED = () =>
  ApiError.unauthenticated(
    'You were logged out because this account was logged in on another device.',
    'SESSION_REPLACED',
  );
